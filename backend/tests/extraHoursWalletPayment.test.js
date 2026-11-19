import { after, afterEach, before, beforeEach, describe, test } from "node:test";
import assert from "node:assert/strict";
import { once } from "node:events";
import express from "express";
import mongoose from "mongoose";
import { MongoMemoryReplSet } from "mongodb-memory-server";

import AcademicTerm from "../models/AcademicTerm.js";
import Course from "../models/Course.js";
import ExtraHoursFinancialRecord from "../models/ExtraHoursFinancialRecord.js";
import ExtraHoursRequest from "../models/ExtraHoursRequest.js";
import Notification from "../models/Notification.js";
import StudentSchedule from "../models/StudentSchedule.js";
import User from "../models/User.js";
import WalletTransaction from "../models/WalletTransaction.js";
import advisingRoutes from "../routes/advisingRoutes.js";

let replSet;
let sequence = 0;

before(async () => {
  replSet = await MongoMemoryReplSet.create({ replSet: { count: 1 } });
  await mongoose.connect(replSet.getUri());
  await Promise.all([
    ExtraHoursRequest.createIndexes(),
    ExtraHoursFinancialRecord.createIndexes(),
    WalletTransaction.createIndexes(),
    StudentSchedule.createIndexes(),
  ]);
});

after(async () => {
  await mongoose.disconnect();
  await replSet?.stop();
});

let savedDevEmail;
let savedNodeEnv;

beforeEach(() => {
  savedDevEmail = process.env.DEV_USER_EMAIL;
  savedNodeEnv = process.env.NODE_ENV;
  delete process.env.DEV_USER_EMAIL;
  process.env.NODE_ENV = "test";
});

afterEach(async () => {
  if (savedDevEmail === undefined) delete process.env.DEV_USER_EMAIL;
  else process.env.DEV_USER_EMAIL = savedDevEmail;

  if (savedNodeEnv === undefined) delete process.env.NODE_ENV;
  else process.env.NODE_ENV = savedNodeEnv;

  for (const collection of Object.values(mongoose.connection.collections)) {
    await collection.deleteMany({});
  }
});

function buildApp(user) {
  const app = express();
  app.use(express.json());
  if (user !== undefined) {
    app.use((req, _res, next) => {
      req.user = user;
      next();
    });
  }
  app.use("/api/advising", advisingRoutes);
  return app;
}

async function requestJson(user, method, path, body) {
  const server = buildApp(user).listen(0, "127.0.0.1");
  await once(server, "listening");
  const { port } = server.address();

  try {
    const response = await fetch(`http://127.0.0.1:${port}${path}`, {
      method,
      headers: body ? { "Content-Type": "application/json" } : undefined,
      body: body ? JSON.stringify(body) : undefined,
    });
    const text = await response.text();
    return { status: response.status, body: text ? JSON.parse(text) : {} };
  } finally {
    await new Promise((resolve, reject) => {
      server.close((error) => (error ? reject(error) : resolve()));
    });
  }
}

const pay = (user, requestId, body = { method: "wallet" }) =>
  requestJson(user, "POST", `/api/advising/my/extra-hours-requests/${requestId}/payments`, body);

async function createUser({ role, studentType = "advising", walletBalance = 2500, active = true }) {
  sequence += 1;
  const fields = {
    fullName: `${role} ${sequence}`,
    email: `${role}-${sequence}@guc.edu.eg`,
    password: "test-password",
    role,
    active,
  };
  if (role === "student") {
    fields.studentType = studentType;
    fields.studentId = `91-${String(sequence).padStart(5, "0")}`;
    fields.walletBalance = walletBalance;
  }
  return User.create(fields);
}

async function createTerm(season, academicYear = "2026/2027") {
  return AcademicTerm.create({
    academicYear,
    season,
    termStart: new Date("2026-09-01"),
    termEnd: new Date("2027-01-15"),
    teachingStart: new Date("2026-10-01"),
    teachingEnd: new Date("2027-01-01"),
    advisingDeadline: new Date("2026-09-20"),
    swapDeadline: new Date("2026-09-25"),
  });
}

async function createCourse(code, creditHours) {
  return Course.create({ code, name: code, creditHours });
}

async function createSchedule(student, term, overrides = {}) {
  return StudentSchedule.create({
    student: student._id,
    term: term._id,
    studentType: "advising",
    status: "Draft",
    courses: [],
    slots: [],
    ...overrides,
  });
}

function lineItem(courseCode, hours = 2) {
  return {
    courseCode,
    courseName: courseCode,
    hours,
    repeated: false,
    pricePerHour: 800,
    subtotal: hours * 800,
  };
}

async function createRequest(student, advisor, overrides = {}) {
  const hours = overrides.requestedHours ?? 2;
  return ExtraHoursRequest.create({
    student: student._id,
    advisor: advisor._id,
    items: [lineItem("CSEN 701", hours)],
    requestedHours: hours,
    totalCost: hours * 800,
    decision: "approved",
    decisionNote: "Approved for testing.",
    settlementOption: "payNow",
    settlementStatus: "choiceConfirmed",
    eligibility: {
      probation: false,
      graduatingWithinOneYear: false,
      standardAllowance: 30,
      maxExtraHours: 3,
    },
    ...overrides,
  });
}

async function snapshot() {
  const [schedules, courses, users, transactions, records, requests] = await Promise.all([
    StudentSchedule.find().select("student term status courses slots studentType").lean(),
    Course.find().select("code creditHours").lean(),
    User.find().select("walletBalance").lean(),
    WalletTransaction.find().lean(),
    ExtraHoursFinancialRecord.find().lean(),
    ExtraHoursRequest.find().select("schedule term totalCost settlementStatus settlementOption paymentMethod paidAt activation").lean(),
  ]);
  return { schedules, courses, users, transactions, records, requests };
}

describe("wallet payment and activation", { concurrency: false }, () => {
  test("a wallet payment debits the balance, records the charge, and adds the course", async () => {
    const advisor = await createUser({ role: "advisor" });
    const student = await createUser({ role: "student", walletBalance: 2500 });
    const term = await createTerm("Winter");
    const course = await createCourse("CSEN 701", 6);
    const slotId = new mongoose.Types.ObjectId();
    const schedule = await createSchedule(student, term, { slots: [slotId] });
    const request = await createRequest(student, advisor, {
      schedule: schedule._id,
      term: term._id,
    });

    const response = await pay(student, request._id);

    assert.equal(response.status, 200);
    // Req 117: the student is told the payment was received
    assert.equal(await Notification.countDocuments({ recipient: student._id, type: "extraHoursPaid" }), 1);
    assert.equal(response.body.walletBalance, 900);
    assert.equal(response.body.request.settlementStatus, "paid");
    assert.equal(response.body.request.paymentMethod, "wallet");
    assert.equal(response.body.request.activation.extraHoursApplied, 2);
    assert.equal(String(response.body.request.activation.schedule), String(schedule._id));
    assert.equal(response.body.request.activation.addedCourses.length, 1);
    assert.equal(response.body.request.activation.addedCourses[0].courseCode, "CSEN 701");
    assert.equal(response.body.request.activation.addedCourses[0].creditHours, 6);
    assert.equal(response.body.debit.amount, 1600);
    assert.equal(response.body.debit.balanceAfter, 900);
    assert.equal(response.body.debit.relatedId, String(request._id));
    assert.equal(response.body.financialRecord.origin, "payment");
    assert.equal(response.body.financialRecord.settlementOption, "wallet");
    assert.equal(response.body.financialRecord.status, "paid");
    assert.equal(response.body.financialRecord.amount, 1600);
    assert.equal(response.body.financialRecord.requestReference, String(request._id));
    assert.equal(response.body.financialRecord.transactionReference, response.body.debit.id);

    const storedUser = await User.findById(student._id).lean();
    assert.equal(storedUser.walletBalance, 900);
    assert.equal(await WalletTransaction.countDocuments(), 1);
    assert.equal(await ExtraHoursFinancialRecord.countDocuments({ origin: "payment", status: "paid" }), 1);

    const storedSchedule = await StudentSchedule.findById(schedule._id).lean();
    assert.equal(storedSchedule.status, "Draft");
    assert.equal(storedSchedule.processedAt ?? null, null);
    assert.deepEqual(storedSchedule.slots.map(String), [String(slotId)]);
    assert.deepEqual(storedSchedule.courses.map(String), [String(course._id)]);
    assert.equal((await Course.findById(course._id).lean()).creditHours, 6);

    const list = await requestJson(student, "GET", "/api/advising/my/extra-hours-requests");
    assert.equal(list.status, 200);
    assert.equal(list.body.requests[0].settlementStatus, "paid");
    assert.equal(list.body.requests[0].activation.addedCourses[0].courseCode, "CSEN 701");

    const preview = await requestJson(
      student,
      "GET",
      `/api/advising/my/extra-hours-requests/${request._id}/payment-preview`
    );
    assert.equal(preview.status, 200);
    assert.equal(preview.body.walletBalance, 900);
    assert.equal(preview.body.amount, 1600);
    assert.equal(preview.body.applied.addedCourses[0].courseCode, "CSEN 701");

    await assert.rejects(
      () => ExtraHoursFinancialRecord.create({
        student: student._id,
        requestReference: String(request._id),
        amount: 1600,
        settlementOption: "wallet",
        transactionReference: "TXN-SECOND",
        occurredAt: new Date(),
        status: "paid",
        origin: "payment",
      }),
      (error) => error.code === 11000
    );
    await assert.rejects(
      () => WalletTransaction.create({
        student: student._id,
        type: "debit",
        amount: 1600,
        description: "Extra-hours payment from wallet",
        balanceAfter: 0,
        relatedType: "extraHoursRequest",
        relatedId: request._id,
      }),
      (error) => error.code === 11000
    );
  });

  test("a balance equal to the approved amount is accepted", async () => {
    const advisor = await createUser({ role: "advisor" });
    const student = await createUser({ role: "student", walletBalance: 1600 });
    const term = await createTerm("Winter");
    await createCourse("CSEN 701", 6);
    const schedule = await createSchedule(student, term);
    const request = await createRequest(student, advisor, { schedule: schedule._id, term: term._id });

    const response = await pay(student, request._id);

    assert.equal(response.status, 200);
    assert.equal(response.body.walletBalance, 0);
    assert.equal(response.body.debit.balanceAfter, 0);
    assert.equal((await User.findById(student._id).lean()).walletBalance, 0);
  });

  test("an insufficient balance writes nothing", async () => {
    const advisor = await createUser({ role: "advisor" });
    const student = await createUser({ role: "student", walletBalance: 1599 });
    const term = await createTerm("Winter");
    await createCourse("CSEN 701", 6);
    const schedule = await createSchedule(student, term);
    const request = await createRequest(student, advisor, { schedule: schedule._id, term: term._id });
    const before = await snapshot();

    const response = await pay(student, request._id);

    assert.equal(response.status, 409);
    assert.equal(response.body.error.code, "INSUFFICIENT_BALANCE");
    assert.deepEqual(await snapshot(), before);
  });

  test("a course already on the schedule is not added again", async () => {
    const advisor = await createUser({ role: "advisor" });
    const student = await createUser({ role: "student" });
    const term = await createTerm("Winter");
    const course = await createCourse("CSEN 701", 2);
    const schedule = await createSchedule(student, term, { courses: [course._id] });
    const request = await createRequest(student, advisor, { schedule: schedule._id, term: term._id });

    const response = await pay(student, request._id);

    assert.equal(response.status, 200);
    assert.equal(response.body.request.activation.addedCourses.length, 0);
    assert.equal(response.body.request.activation.alreadyPresent[0].courseCode, "CSEN 701");
    const stored = await StudentSchedule.findById(schedule._id).lean();
    assert.deepEqual(stored.courses.map(String), [String(course._id)]);
    assert.equal((await Course.findById(course._id).lean()).creditHours, 2);
  });

  test("a missing schedule and a stale schedule are rejected", async () => {
    const advisor = await createUser({ role: "advisor" });
    const student = await createUser({ role: "student" });
    const winter = await createTerm("Winter");
    const spring = await createTerm("Spring");
    await createCourse("CSEN 701", 6);
    const missing = await createRequest(student, advisor, {
      schedule: new mongoose.Types.ObjectId(),
      term: winter._id,
    });
    const schedule = await createSchedule(student, winter);
    const stale = await createRequest(student, advisor, { schedule: schedule._id, term: winter._id });
    await StudentSchedule.updateOne({ _id: schedule._id }, { $set: { term: spring._id } });
    const before = await snapshot();

    const missingResponse = await pay(student, missing._id);
    const staleResponse = await pay(student, stale._id);

    assert.equal(missingResponse.status, 409);
    assert.equal(missingResponse.body.error.code, "NO_SCHEDULE");
    assert.equal(staleResponse.status, 409);
    assert.equal(staleResponse.body.error.code, "TERM_MISMATCH");
    assert.deepEqual(await snapshot(), before);
  });

  test("a processed or locked schedule is rejected", async () => {
    const advisor = await createUser({ role: "advisor" });
    const student = await createUser({ role: "student" });
    const winter = await createTerm("Winter");
    const spring = await createTerm("Spring");
    await createCourse("CSEN 701", 6);
    const processed = await createSchedule(student, winter, { status: "Processed" });
    const locked = await createSchedule(student, spring, { status: "Ready for Student Review" });
    const processedRequest = await createRequest(student, advisor, {
      schedule: processed._id,
      term: winter._id,
    });
    const lockedRequest = await createRequest(student, advisor, {
      schedule: locked._id,
      term: spring._id,
      items: [lineItem("CSEN 701")],
    });
    const before = await snapshot();

    const processedResponse = await pay(student, processedRequest._id);
    const lockedResponse = await pay(student, lockedRequest._id);

    assert.equal(processedResponse.status, 409);
    assert.equal(processedResponse.body.error.code, "SCHEDULE_PROCESSED");
    assert.equal(lockedResponse.status, 409);
    assert.equal(lockedResponse.body.error.code, "SCHEDULE_NOT_EDITABLE");
    assert.deepEqual(await snapshot(), before);
  });

  test("the wrong student, role, or settlement option cannot pay", async () => {
    const advisor = await createUser({ role: "advisor" });
    const coordinator = await createUser({ role: "coordinator" });
    const student = await createUser({ role: "student" });
    const other = await createUser({ role: "student" });
    const normal = await createUser({ role: "student", studentType: "normal" });
    const inactive = await createUser({ role: "student", active: false });
    const term = await createTerm("Winter");
    await createCourse("CSEN 701", 6);
    const schedule = await createSchedule(student, term);
    const request = await createRequest(student, advisor, { schedule: schedule._id, term: term._id });
    const installment = await createRequest(student, advisor, {
      settlementOption: "nextInstallment",
      schedule: schedule._id,
      term: term._id,
    });
    const pending = await createRequest(student, advisor, {
      decision: "pending",
      settlementOption: undefined,
      settlementStatus: "notAvailable",
      schedule: schedule._id,
      term: term._id,
    });
    const before = await snapshot();

    const responses = await Promise.all([
      pay(other, request._id),
      pay(normal, request._id),
      pay(advisor, request._id),
      pay(coordinator, request._id),
      pay(inactive, request._id),
      pay(undefined, request._id),
      pay(student, installment._id),
      pay(student, pending._id),
    ]);

    assert.equal(responses[0].status, 404);
    assert.equal(responses[0].body.error.code, "REQUEST_NOT_FOUND");
    assert.equal(responses[1].status, 403);
    assert.equal(responses[2].status, 403);
    assert.equal(responses[3].status, 403);
    assert.equal(responses[4].status, 403);
    assert.equal(responses[5].status, 401);
    assert.equal(responses[6].status, 409);
    assert.equal(responses[6].body.error.code, "PAY_NOW_REQUIRED");
    assert.equal(responses[7].status, 409);
    assert.equal(responses[7].body.error.code, "REQUEST_NOT_APPROVED");
    assert.deepEqual(await snapshot(), before);
  });

  test("a mismatched total and a client amount are rejected", async () => {
    const advisor = await createUser({ role: "advisor" });
    const student = await createUser({ role: "student" });
    const term = await createTerm("Winter");
    await createCourse("CSEN 701", 6);
    const schedule = await createSchedule(student, term);
    const request = await createRequest(student, advisor, {
      schedule: schedule._id,
      term: term._id,
      totalCost: 1,
    });
    const before = await snapshot();

    const mismatch = await pay(student, request._id);
    const amount = await pay(student, request._id, { method: "wallet", amount: 1 });
    const gateway = await pay(student, request._id, { method: "gateway" });

    assert.equal(mismatch.status, 409);
    assert.equal(mismatch.body.error.code, "COST_MISMATCH");
    assert.equal(amount.status, 400);
    assert.equal(amount.body.error.code, "AMOUNT_NOT_ACCEPTED");
    assert.equal(gateway.status, 503);
    assert.equal(gateway.body.error.code, "GATEWAY_NOT_CONFIGURED");
    assert.deepEqual(await snapshot(), before);
  });

  test("a second payment and two simultaneous payments cannot both charge", async () => {
    const advisor = await createUser({ role: "advisor" });
    const student = await createUser({ role: "student", walletBalance: 5000 });
    const term = await createTerm("Winter");
    await createCourse("CSEN 701", 6);
    const schedule = await createSchedule(student, term);
    const request = await createRequest(student, advisor, { schedule: schedule._id, term: term._id });

    const [first, second] = await Promise.all([pay(student, request._id), pay(student, request._id)]);
    const statuses = [first.status, second.status].sort();
    assert.deepEqual(statuses, [200, 409]);
    assert.equal([first, second].find((result) => result.status === 409).body.error.code, "ALREADY_PAID");

    const again = await pay(student, request._id);
    assert.equal(again.status, 409);
    assert.equal(again.body.error.code, "ALREADY_PAID");
    assert.equal(await WalletTransaction.countDocuments(), 1);
    assert.equal(await ExtraHoursFinancialRecord.countDocuments({ origin: "payment" }), 1);
    assert.equal((await User.findById(student._id).lean()).walletBalance, 3400);
    assert.equal((await ExtraHoursRequest.findById(request._id).lean()).settlementStatus, "paid");
  });

  test("two concurrent requests cannot push one schedule past its extra-hour cap", async () => {
    const advisor = await createUser({ role: "advisor" });
    const student = await createUser({ role: "student", walletBalance: 10000 });
    const term = await createTerm("Winter");
    const placed = await createCourse("CSEN 501", 28);
    const added = await createCourse("CSEN 702", 4);
    const schedule = await createSchedule(student, term, { courses: [placed._id] });
    const first = await createRequest(student, advisor, {
      items: [lineItem("CSEN 501")],
      schedule: schedule._id,
      term: term._id,
    });
    const second = await createRequest(student, advisor, {
      items: [lineItem("CSEN 702")],
      schedule: schedule._id,
      term: term._id,
    });

    const [left, right] = await Promise.all([pay(student, first._id), pay(student, second._id)]);
    const results = [left, right];
    assert.equal(results.filter((result) => result.status === 200).length, 1);
    assert.equal(results.filter((result) => result.status === 409).length, 1);
    assert.equal(results.find((result) => result.status === 409).body.error.code, "EXTRA_ALLOWANCE_EXCEEDED");

    const storedRequests = await ExtraHoursRequest.find().lean();
    const paid = storedRequests.filter((request) => request.settlementStatus === "paid");
    const waiting = storedRequests.filter((request) => request.settlementStatus === "choiceConfirmed");
    assert.equal(paid.length, 1);
    assert.equal(waiting.length, 1);
    assert.equal(waiting[0].paymentMethod ?? null, null);
    assert.equal(waiting[0].activation ?? null, null);

    const storedSchedule = await StudentSchedule.findById(schedule._id).lean();
    assert.equal(storedSchedule.status, "Draft");
    const courseIds = storedSchedule.courses.map(String);
    assert.equal(courseIds.filter((id) => id === String(placed._id)).length, 1);
    if (String(paid[0]._id) === String(first._id)) {
      assert.equal(courseIds.includes(String(added._id)), false);
    } else {
      assert.equal(courseIds.filter((id) => id === String(added._id)).length, 1);
    }
    assert.equal((await Course.findById(placed._id).lean()).creditHours, 28);
    assert.equal((await Course.findById(added._id).lean()).creditHours, 4);
    assert.equal(await WalletTransaction.countDocuments(), 1);
    assert.equal(await ExtraHoursFinancialRecord.countDocuments({ origin: "payment" }), 1);
    assert.equal((await User.findById(student._id).lean()).walletBalance, 8400);
  });

  test("a forced failure rolls the debit, record, and activation back", async () => {
    const advisor = await createUser({ role: "advisor" });
    const student = await createUser({ role: "student", walletBalance: 2500 });
    const term = await createTerm("Winter");
    const course = await createCourse("CSEN 701", 6);
    const schedule = await createSchedule(student, term);
    const request = await createRequest(student, advisor, { schedule: schedule._id, term: term._id });
    await ExtraHoursFinancialRecord.create({
      student: student._id,
      requestReference: String(request._id),
      amount: 1600,
      settlementOption: "wallet",
      transactionReference: "TXN-PLANTED",
      occurredAt: new Date("2026-10-01T00:00:00.000Z"),
      status: "paid",
      origin: "payment",
    });
    const before = await snapshot();

    const response = await pay(student, request._id);

    assert.equal(response.status, 409);
    assert.equal(response.body.error.code, "ALREADY_PAID");
    assert.deepEqual(await snapshot(), before);
    assert.equal((await Course.findById(course._id).lean()).creditHours, 6);
    assert.deepEqual((await StudentSchedule.findById(schedule._id).lean()).courses, []);
  });

  test("a demo financial record is not payment proof and is left unchanged", async () => {
    const advisor = await createUser({ role: "advisor" });
    const student = await createUser({ role: "student", walletBalance: 2500 });
    const term = await createTerm("Winter");
    await createCourse("CSEN 701", 6);
    const schedule = await createSchedule(student, term);
    const request = await createRequest(student, advisor, { schedule: schedule._id, term: term._id });
    const demo = await ExtraHoursFinancialRecord.create({
      student: student._id,
      requestReference: "DEMO-REQ-WALLET-PAID",
      amount: 1600,
      settlementOption: "wallet",
      transactionReference: "DEMO-TXN-WALLET-001",
      occurredAt: new Date("2026-09-01T00:00:00.000Z"),
      status: "paid",
      origin: "demo",
      demoKey: "demo-wallet-paid",
    });

    const response = await pay(student, request._id);

    assert.equal(response.status, 200);
    const records = await ExtraHoursFinancialRecord.find().sort({ origin: 1 }).lean();
    assert.equal(records.length, 2);
    const storedDemo = records.find((record) => record.origin === "demo");
    const payment = records.find((record) => record.origin === "payment");
    assert.equal(String(storedDemo._id), String(demo._id));
    assert.equal(storedDemo.requestReference, "DEMO-REQ-WALLET-PAID");
    assert.equal(storedDemo.demoKey, "demo-wallet-paid");
    assert.equal(storedDemo.status, "paid");
    assert.equal(payment.requestReference, String(request._id));
    assert.equal(payment.demoKey ?? null, null);
    assert.notEqual(payment.requestReference, storedDemo.requestReference);
  });

  test("saving a settlement choice and linking a schedule still do not pay", async () => {
    const advisor = await createUser({ role: "advisor" });
    const student = await createUser({ role: "student", walletBalance: 2500 });
    const term = await createTerm("Winter");
    const schedule = await createSchedule(student, term);
    const request = await createRequest(student, advisor, {
      settlementOption: undefined,
      settlementStatus: "awaitingPaymentChoice",
    });

    const choice = await requestJson(
      student,
      "PATCH",
      `/api/advising/my/extra-hours-requests/${request._id}/settlement`,
      { option: "payNow" }
    );
    const link = await requestJson(
      student,
      "POST",
      `/api/advising/my/extra-hours-requests/${request._id}/schedule-link`,
      { scheduleId: String(schedule._id) }
    );

    assert.equal(choice.status, 200);
    assert.equal(choice.body.request.settlementStatus, "choiceConfirmed");
    assert.equal(link.status, 200);
    assert.equal(link.body.schedule.id, String(schedule._id));
    const stored = await ExtraHoursRequest.findById(request._id).lean();
    assert.equal(stored.settlementStatus, "choiceConfirmed");
    assert.equal(stored.paymentMethod ?? null, null);
    assert.equal(stored.activation ?? null, null);
    assert.equal((await User.findById(student._id).lean()).walletBalance, 2500);
    assert.equal(await WalletTransaction.countDocuments(), 0);
    assert.equal(await ExtraHoursFinancialRecord.countDocuments(), 0);
    assert.deepEqual((await StudentSchedule.findById(schedule._id).lean()).courses, []);
  });
});
