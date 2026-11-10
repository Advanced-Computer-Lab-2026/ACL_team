import { after, afterEach, before, beforeEach, describe, test } from "node:test";
import assert from "node:assert/strict";
import { once } from "node:events";
import express from "express";
import mongoose from "mongoose";
import { MongoMemoryServer } from "mongodb-memory-server";

import AcademicTerm from "../models/AcademicTerm.js";
import Course from "../models/Course.js";
import ExtraHoursFinancialRecord from "../models/ExtraHoursFinancialRecord.js";
import ExtraHoursRequest from "../models/ExtraHoursRequest.js";
import StudentSchedule from "../models/StudentSchedule.js";
import User from "../models/User.js";
import WalletTransaction from "../models/WalletTransaction.js";
import advisingRoutes from "../routes/advisingRoutes.js";

let memoryServer;
let sequence = 0;

before(async () => {
  memoryServer = await MongoMemoryServer.create();
  await mongoose.connect(memoryServer.getUri());
});

after(async () => {
  await mongoose.disconnect();
  await memoryServer.stop();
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

const link = (user, requestId, body) =>
  requestJson(user, "POST", `/api/advising/my/extra-hours-requests/${requestId}/schedule-link`, body);

const preview = (user, requestId, query = "") =>
  requestJson(
    user,
    "GET",
    `/api/advising/my/extra-hours-requests/${requestId}/payment-preview${query}`
  );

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

function lineItem(hours = 2) {
  return {
    courseCode: "CSEN 701",
    courseName: "Advanced Algorithms",
    hours,
    repeated: false,
    pricePerHour: 800,
    subtotal: hours * 800,
  };
}

async function createRequest(student, advisor, overrides = {}) {
  return ExtraHoursRequest.create({
    student: student._id,
    advisor: advisor._id,
    items: [lineItem()],
    requestedHours: 2,
    totalCost: 1600,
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
    StudentSchedule.find().lean(),
    Course.find().select("code creditHours").lean(),
    User.find().select("walletBalance").lean(),
    WalletTransaction.find().lean(),
    ExtraHoursFinancialRecord.find().lean(),
    ExtraHoursRequest.find().select("schedule term totalCost settlementStatus settlementOption").lean(),
  ]);
  return { schedules, courses, users, transactions, records, requests };
}

describe("schedule link and payment preview", { concurrency: false }, () => {
  test("an advising student can link a draft and then change the link", async () => {
    const advisor = await createUser({ role: "advisor" });
    const student = await createUser({ role: "student" });
    const winter = await createTerm("Winter");
    const spring = await createTerm("Spring");
    const draft = await createSchedule(student, winter);
    const reopened = await createSchedule(student, spring, { status: "Reopened" });
    const request = await createRequest(student, advisor);
    const before = await snapshot();

    const first = await link(student, request._id, { scheduleId: String(draft._id) });
    assert.equal(first.status, 200);
    assert.equal(first.body.schedule.id, String(draft._id));
    assert.equal(first.body.schedule.termId, String(winter._id));
    assert.equal(first.body.schedule.termLabel, "Winter 2026/2027");
    assert.equal(first.body.schedule.status, "Draft");

    const second = await link(student, request._id, { scheduleId: String(reopened._id) });
    assert.equal(second.status, 200);
    assert.equal(second.body.schedule.id, String(reopened._id));
    assert.equal(second.body.schedule.termLabel, "Spring 2026/2027");

    const stored = await ExtraHoursRequest.findById(request._id).lean();
    assert.equal(String(stored.schedule), String(reopened._id));
    assert.equal(String(stored.term), String(spring._id));
    assert.equal(stored.totalCost, 1600);
    assert.equal(stored.settlementStatus, "choiceConfirmed");

    const after = await snapshot();
    assert.deepEqual(after.schedules, before.schedules);
    assert.deepEqual(after.courses, before.courses);
    assert.deepEqual(after.users, before.users);
    assert.deepEqual(after.transactions, before.transactions);
    assert.deepEqual(after.records, before.records);
  });

  test("another student, the wrong role, and a signed-out caller are rejected", async () => {
    const advisor = await createUser({ role: "advisor" });
    const coordinator = await createUser({ role: "coordinator" });
    const owner = await createUser({ role: "student" });
    const other = await createUser({ role: "student" });
    const normal = await createUser({ role: "student", studentType: "normal" });
    const inactive = await createUser({ role: "student", active: false });
    const term = await createTerm("Winter");
    const schedule = await createSchedule(owner, term);
    const request = await createRequest(owner, advisor);

    const otherResponse = await link(other, request._id, { scheduleId: String(schedule._id) });
    const normalResponse = await link(normal, request._id, { scheduleId: String(schedule._id) });
    const advisorResponse = await link(advisor, request._id, { scheduleId: String(schedule._id) });
    const coordinatorResponse = await link(coordinator, request._id, { scheduleId: String(schedule._id) });
    const inactiveResponse = await link(inactive, request._id, { scheduleId: String(schedule._id) });
    const signedOut = await link(undefined, request._id, { scheduleId: String(schedule._id) });

    assert.equal(otherResponse.status, 404);
    assert.equal(otherResponse.body.error.code, "REQUEST_NOT_FOUND");
    assert.equal(normalResponse.status, 403);
    assert.equal(advisorResponse.status, 403);
    assert.equal(coordinatorResponse.status, 403);
    assert.equal(inactiveResponse.status, 403);
    assert.equal(signedOut.status, 401);

    const stored = await ExtraHoursRequest.findById(request._id).lean();
    assert.equal(stored.schedule, undefined);
    assert.equal(stored.term, undefined);
  });

  test("missing, foreign, non-advising, processed, and locked schedules are rejected", async () => {
    const advisor = await createUser({ role: "advisor" });
    const student = await createUser({ role: "student" });
    const other = await createUser({ role: "student" });
    const term = await createTerm("Winter");
    const second = await createTerm("Spring");
    const third = await createTerm("Summer");
    const foreign = await createSchedule(other, term);
    const normalSchedule = await createSchedule(student, term, { studentType: "normal" });
    const processed = await createSchedule(student, second, { status: "Processed" });
    const ready = await createSchedule(student, third, { status: "Ready for Student Review" });
    const request = await createRequest(student, advisor);
    const before = await snapshot();

    const missing = await link(student, request._id, { scheduleId: String(new mongoose.Types.ObjectId()) });
    const invalid = await link(student, request._id, { scheduleId: "not-an-id" });
    const foreignResponse = await link(student, request._id, { scheduleId: String(foreign._id) });
    const normalResponse = await link(student, request._id, { scheduleId: String(normalSchedule._id) });
    const processedResponse = await link(student, request._id, { scheduleId: String(processed._id) });
    const readyResponse = await link(student, request._id, { scheduleId: String(ready._id) });

    assert.equal(missing.status, 404);
    assert.equal(missing.body.error.code, "SCHEDULE_NOT_FOUND");
    assert.equal(invalid.status, 400);
    assert.equal(invalid.body.error.code, "INVALID_SCHEDULE_ID");
    assert.equal(foreignResponse.status, 404);
    assert.equal(foreignResponse.body.error.code, "SCHEDULE_NOT_FOUND");
    assert.equal(normalResponse.status, 409);
    assert.equal(normalResponse.body.error.code, "SCHEDULE_INELIGIBLE");
    assert.equal(processedResponse.status, 409);
    assert.equal(processedResponse.body.error.code, "SCHEDULE_PROCESSED");
    assert.equal(readyResponse.status, 409);
    assert.equal(readyResponse.body.error.code, "SCHEDULE_NOT_EDITABLE");

    const after = await snapshot();
    assert.deepEqual(after.schedules, before.schedules);
    assert.equal(after.requests[0].schedule, undefined);
  });

  test("pending, rejected, next-installment, paid, and gateway-started requests cannot be linked", async () => {
    const advisor = await createUser({ role: "advisor" });
    const student = await createUser({ role: "student" });
    const term = await createTerm("Winter");
    const schedule = await createSchedule(student, term);
    const pending = await createRequest(student, advisor, {
      decision: "pending",
      settlementOption: undefined,
      settlementStatus: "notAvailable",
    });
    const rejected = await createRequest(student, advisor, {
      decision: "rejected",
      settlementOption: undefined,
      settlementStatus: "notAvailable",
    });
    const installment = await createRequest(student, advisor, { settlementOption: "nextInstallment" });
    const paid = await createRequest(student, advisor, { settlementStatus: "paid" });
    const started = await createRequest(student, advisor, { settlementStatus: "gatewayPending" });

    const pendingResponse = await link(student, pending._id, { scheduleId: String(schedule._id) });
    const rejectedResponse = await link(student, rejected._id, { scheduleId: String(schedule._id) });
    const installmentResponse = await link(student, installment._id, { scheduleId: String(schedule._id) });
    const paidResponse = await link(student, paid._id, { scheduleId: String(schedule._id) });
    const startedResponse = await link(student, started._id, { scheduleId: String(schedule._id) });

    assert.equal(pendingResponse.status, 409);
    assert.equal(pendingResponse.body.error.code, "REQUEST_NOT_APPROVED");
    assert.equal(rejectedResponse.status, 409);
    assert.equal(rejectedResponse.body.error.code, "REQUEST_NOT_APPROVED");
    assert.equal(installmentResponse.status, 409);
    assert.equal(installmentResponse.body.error.code, "PAY_NOW_REQUIRED");
    assert.equal(paidResponse.status, 409);
    assert.equal(paidResponse.body.error.code, "LINK_NOT_AVAILABLE");
    assert.equal(startedResponse.status, 409);
    assert.equal(startedResponse.body.error.code, "LINK_NOT_AVAILABLE");

    const stored = await ExtraHoursRequest.find().lean();
    assert.equal(stored.every((item) => item.schedule == null), true);
  });

  test("a client amount is ignored and a stale paid status cannot receive a link", async () => {
    const advisor = await createUser({ role: "advisor" });
    const student = await createUser({ role: "student" });
    const term = await createTerm("Winter");
    const schedule = await createSchedule(student, term);
    const request = await createRequest(student, advisor);

    const amountResponse = await link(student, request._id, {
      scheduleId: String(schedule._id),
      amount: 1,
    });
    assert.equal(amountResponse.status, 400);
    assert.equal(amountResponse.body.error.code, "AMOUNT_NOT_ACCEPTED");

    await ExtraHoursRequest.updateOne({ _id: request._id }, { $set: { settlementStatus: "paid" } });
    const stale = await link(student, request._id, { scheduleId: String(schedule._id) });
    assert.equal(stale.status, 409);
    assert.equal(stale.body.error.code, "LINK_NOT_AVAILABLE");

    const stored = await ExtraHoursRequest.findById(request._id).lean();
    assert.equal(stored.totalCost, 1600);
    assert.equal(stored.settlementStatus, "paid");
    assert.equal(stored.schedule, undefined);
  });

  test("a link and a status change cannot both leave an ineligible request linked", async () => {
    const advisor = await createUser({ role: "advisor" });
    const student = await createUser({ role: "student" });
    const term = await createTerm("Winter");
    const schedule = await createSchedule(student, term);
    const request = await createRequest(student, advisor);

    const [linkResponse] = await Promise.all([
      link(student, request._id, { scheduleId: String(schedule._id) }),
      ExtraHoursRequest.updateOne(
        { _id: request._id, settlementStatus: "choiceConfirmed" },
        { $set: { settlementStatus: "paid" } }
      ),
    ]);

    const stored = await ExtraHoursRequest.findById(request._id).lean();
    if (linkResponse.status === 200) {
      assert.equal(String(stored.schedule), String(schedule._id));
      assert.equal(String(stored.term), String(term._id));
    } else {
      assert.equal(linkResponse.status, 409);
      assert.equal(stored.schedule, undefined);
      assert.equal(stored.term, undefined);
    }
    const scheduleAfter = await StudentSchedule.findById(schedule._id).lean();
    assert.equal(scheduleAfter.status, "Draft");
    assert.equal(scheduleAfter.courses.length, 0);
  });

  test("the preview uses the stored amount and the full-course allowance check", async () => {
    const advisor = await createUser({ role: "advisor" });
    const student = await createUser({ role: "student", walletBalance: 2500 });
    const term = await createTerm("Winter");
    const placed = await Course.create({ code: "CSEN 501", name: "Databases", creditHours: 28 });
    const algorithms = await Course.create({
      code: "CSEN 701",
      name: "Advanced Algorithms",
      creditHours: 6,
    });
    const otherTerm = await createTerm("Spring");
    const processed = await createSchedule(student, otherTerm, { status: "Processed" });
    const schedule = await createSchedule(student, term, { courses: [placed._id] });
    const request = await createRequest(student, advisor, {
      schedule: schedule._id,
      term: term._id,
    });
    await ExtraHoursFinancialRecord.create({
      student: student._id,
      requestReference: "DEMO-REQ-WALLET-PAID",
      amount: 800,
      settlementOption: "wallet",
      transactionReference: "DEMO-TXN-WALLET-001",
      occurredAt: new Date("2026-09-05T10:00:00.000Z"),
      status: "paid",
      origin: "demo",
      demoKey: "demo-preview-isolation",
    });
    const before = await snapshot();

    const response = await preview(student, request._id, "?amount=1");

    assert.equal(response.status, 200);
    assert.equal(response.body.amount, 1600);
    assert.equal(response.body.items[0].subtotal, 1600);
    assert.equal(response.body.walletBalance, 2500);
    assert.equal(response.body.linkedSchedule.id, String(schedule._id));
    assert.equal(response.body.linkedSchedule.termLabel, "Winter 2026/2027");
    assert.deepEqual(
      response.body.linkableSchedules.map((item) => item.id),
      [String(schedule._id)]
    );
    assert.equal(response.body.linkableSchedules.some((item) => item.id === String(processed._id)), false);
    assert.equal(response.body.activation.eligible, false);
    assert.equal(response.body.activation.code, "ALLOWANCE_EXCEEDED");
    assert.equal(response.body.activation.allowedHours, 32);
    assert.equal(response.body.activation.selectedHours, 28);
    assert.equal(response.body.activation.projectedHours, 34);
    assert.equal(response.body.activation.extraHours, 2);
    assert.equal(response.body.activation.extraCap, 3);
    assert.equal(response.body.activation.missingCourses[0].courseCode, "CSEN 701");
    assert.equal(response.body.activation.missingCourses[0].creditHours, 6);
    assert.equal(algorithms.creditHours, 6);

    const after = await snapshot();
    assert.deepEqual(after.schedules, before.schedules);
    assert.deepEqual(after.courses, before.courses);
    assert.deepEqual(after.users, before.users);
    assert.deepEqual(after.transactions, before.transactions);
    assert.deepEqual(after.records, before.records);
  });

  test("an unlinked request previews the choices without selecting one", async () => {
    const advisor = await createUser({ role: "advisor" });
    const student = await createUser({ role: "student", walletBalance: 400 });
    const winter = await createTerm("Winter");
    const spring = await createTerm("Spring");
    const draft = await createSchedule(student, winter);
    await createSchedule(student, spring, { status: "Reopened" });
    const request = await createRequest(student, advisor);

    const response = await preview(student, request._id);

    assert.equal(response.status, 200);
    assert.equal(response.body.linkedSchedule, null);
    assert.equal(response.body.activation.code, "NOT_LINKED");
    assert.equal(response.body.activation.eligible, false);
    assert.equal(response.body.activation.allowedHours, null);
    assert.equal(response.body.linkableSchedules.length, 2);
    assert.equal(response.body.walletBalance, 400);
    assert.equal(response.body.linkableSchedules.some((item) => item.id === String(draft._id)), true);

    const stored = await ExtraHoursRequest.findById(request._id).lean();
    assert.equal(stored.schedule, undefined);
    assert.equal(stored.term, undefined);
  });
});
