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

const DEMO_FINANCIAL_RECORDS = [
  {
    demoKey: "demo-req98-paid-wallet",
    studentId: "64-12345",
    requestReference: "DEMO-REQ-WALLET-PAID",
    amount: 800,
    settlementOption: "wallet",
    transactionReference: "DEMO-TXN-WALLET-001",
    occurredAt: new Date("2026-09-05T10:00:00.000Z"),
    status: "paid",
  },
  {
    demoKey: "demo-req98-paid-gateway",
    studentId: "64-12346",
    requestReference: "DEMO-REQ-GATEWAY-PAID",
    amount: 2400,
    settlementOption: "gateway",
    transactionReference: "DEMO-TXN-GATEWAY-001",
    occurredAt: new Date("2026-09-20T10:00:00.000Z"),
    status: "paid",
  },
  {
    demoKey: "demo-req98-deferred",
    studentId: "64-12347",
    requestReference: "DEMO-REQ-DEFERRED",
    amount: 1600,
    settlementOption: "deferred",
    deferredChargeReference: "DEMO-CHG-DEFERRED-001",
    occurredAt: new Date("2026-10-01T10:00:00.000Z"),
    status: "deferred",
    installmentLabel: "Next university installment",
  },
  {
    demoKey: "demo-req98-failed-gateway",
    studentId: "64-12349",
    requestReference: "DEMO-REQ-GATEWAY-FAILED",
    amount: 1000,
    settlementOption: "gateway",
    transactionReference: "DEMO-TXN-GATEWAY-FAILED",
    occurredAt: new Date("2026-10-08T10:00:00.000Z"),
    status: "failed",
  },
  {
    demoKey: "demo-req98-refunded",
    studentId: "64-12351",
    requestReference: "DEMO-REQ-REFUNDED",
    amount: 800,
    settlementOption: "wallet",
    transactionReference: "DEMO-TXN-REFUNDED-001",
    occurredAt: new Date("2026-10-12T10:00:00.000Z"),
    status: "refunded",
    reversalNote: "Demo record only. The wallet balance was not changed.",
  },
];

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

const confirm = (user, requestId, body) =>
  requestJson(
    user,
    "POST",
    `/api/advising/my/extra-hours-requests/${requestId}/installment-confirmation`,
    body
  );

async function createUser({
  role,
  studentType = "advising",
  walletBalance = 2500,
  active = true,
  studentId,
}) {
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
    fields.studentId = studentId ?? `92-${String(sequence).padStart(5, "0")}`;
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

function lineItem(code = "CSEN 701", hours = 2, pricePerHour = 800) {
  return {
    courseCode: code,
    courseName: "Advanced Algorithms",
    hours,
    repeated: false,
    pricePerHour,
    subtotal: hours * pricePerHour,
  };
}

async function createRequest(student, advisor, overrides = {}) {
  const items = overrides.items ?? [lineItem()];
  return ExtraHoursRequest.create({
    student: student._id,
    advisor: advisor._id,
    items,
    requestedHours: 2,
    totalCost: 1600,
    decision: "approved",
    decisionNote: "Approved for testing.",
    settlementOption: "nextInstallment",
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

async function insertDemoRecords() {
  for (const fixture of DEMO_FINANCIAL_RECORDS) {
    const student = await createUser({
      role: "student",
      studentId: fixture.studentId,
      walletBalance: 2500,
    });
    const record = {
      student: student._id,
      requestReference: fixture.requestReference,
      amount: fixture.amount,
      settlementOption: fixture.settlementOption,
      occurredAt: fixture.occurredAt,
      status: fixture.status,
      origin: "demo",
      demoKey: fixture.demoKey,
    };
    if (fixture.transactionReference) record.transactionReference = fixture.transactionReference;
    if (fixture.deferredChargeReference) record.deferredChargeReference = fixture.deferredChargeReference;
    if (fixture.installmentLabel) record.installmentLabel = fixture.installmentLabel;
    if (fixture.reversalNote) record.reversalNote = fixture.reversalNote;
    await ExtraHoursFinancialRecord.create(record);
  }
}

function demoView(records) {
  return records
    .filter((record) => record.origin === "demo")
    .map((record) => ({
      demoKey: record.demoKey,
      requestReference: record.requestReference,
      amount: record.amount,
      settlementOption: record.settlementOption,
      transactionReference: record.transactionReference ?? null,
      deferredChargeReference: record.deferredChargeReference ?? null,
      installmentLabel: record.installmentLabel ?? null,
      status: record.status,
      reversalNote: record.reversalNote ?? null,
      occurredAt: new Date(record.occurredAt).toISOString(),
    }))
    .sort((left, right) => left.demoKey.localeCompare(right.demoKey));
}

describe("next-installment confirmation", { concurrency: false }, () => {
  test("confirmation stores one deferred charge and applies the missing course", async () => {
    const advisor = await createUser({ role: "advisor" });
    const student = await createUser({ role: "student", walletBalance: 2500 });
    const term = await createTerm("Winter");
    const course = await Course.create({ code: "CSEN 701", name: "Advanced Algorithms", creditHours: 2 });
    const schedule = await createSchedule(student, term, { slots: [new mongoose.Types.ObjectId()] });
    const request = await createRequest(student, advisor, {
      schedule: schedule._id,
      term: term._id,
    });
    await insertDemoRecords();
    const demosBefore = demoView(await ExtraHoursFinancialRecord.find().lean());

    const response = await confirm(student, request._id, {});

    assert.equal(response.status, 200);
    assert.equal(response.body.walletBalance, 2500);
    assert.equal(response.body.checkoutUrl, undefined);
    assert.equal(response.body.request.settlementStatus, "deferredToNextInstallment");
    // Req 117: the student is told the amount was added to the next installment
    assert.equal(await Notification.countDocuments({ recipient: student._id, type: "extraHoursDeferred" }), 1);
    assert.equal(response.body.request.settlementOption, "nextInstallment");
    assert.equal(response.body.request.paymentMethod, null);
    assert.equal(response.body.request.paidAt, null);
    assert.equal(response.body.request.totalCost, 1600);
    assert.equal(response.body.request.activation.extraHoursApplied, 2);
    assert.equal(response.body.request.activation.addedCourses[0].courseCode, "CSEN 701");
    assert.equal(response.body.request.activation.addedCourses[0].creditHours, 2);
    assert.equal(response.body.request.deferredConfirmation.amount, 1600);
    assert.equal(
      response.body.request.deferredConfirmation.installmentLabel,
      "Next university installment"
    );
    assert.equal(
      response.body.request.deferredConfirmation.deferredChargeReference,
      response.body.financialRecord.deferredChargeReference
    );
    assert.equal(response.body.financialRecord.origin, "payment");
    assert.equal(response.body.financialRecord.settlementOption, "deferred");
    assert.equal(response.body.financialRecord.status, "deferred");
    assert.equal(response.body.financialRecord.amount, 1600);
    assert.equal(response.body.financialRecord.installmentLabel, "Next university installment");
    assert.equal(response.body.financialRecord.requestReference, String(request._id));
    assert.equal(response.body.financialRecord.transactionReference, undefined);
    assert.equal(response.body.financialRecord.deferredChargeReference.startsWith("CHG-"), true);
    assert.notEqual(response.body.financialRecord.deferredChargeReference, "DEMO-CHG-DEFERRED-001");

    const stored = await ExtraHoursRequest.findById(request._id).lean();
    assert.equal(stored.settlementStatus, "deferredToNextInstallment");
    assert.equal(stored.paymentMethod, undefined);
    assert.equal(stored.paidAt, undefined);
    assert.equal(stored.gatewayAttempt, undefined);
    assert.equal(stored.deferredConfirmation.amount, 1600);
    assert.equal(stored.activation.extraHoursApplied, 2);

    const storedSchedule = await StudentSchedule.findById(schedule._id).lean();
    assert.equal(storedSchedule.status, "Draft");
    assert.deepEqual(storedSchedule.courses.map(String), [String(course._id)]);
    assert.equal(storedSchedule.slots.length, 1);
    assert.equal((await Course.findById(course._id).lean()).creditHours, 2);
    assert.equal((await User.findById(student._id).lean()).walletBalance, 2500);
    assert.equal(await WalletTransaction.countDocuments(), 0);

    const records = await ExtraHoursFinancialRecord.find().lean();
    const payment = records.find((record) => record.origin === "payment");
    assert.equal(records.filter((record) => record.origin === "payment").length, 1);
    assert.equal(payment.status, "deferred");
    assert.equal(payment.demoKey, undefined);
    assert.deepEqual(demoView(records), demosBefore);

    const list = await requestJson(student, "GET", "/api/advising/my/extra-hours-requests");
    assert.equal(list.body.requests[0].deferredConfirmation.deferredChargeReference, payment.deferredChargeReference);
    assert.equal(list.body.requests[0].settlementStatus, "deferredToNextInstallment");

    await assert.rejects(
      () => ExtraHoursFinancialRecord.create({
        student: student._id,
        requestReference: String(request._id),
        amount: 1600,
        settlementOption: "deferred",
        deferredChargeReference: "CHG-SECOND",
        installmentLabel: "Next university installment",
        occurredAt: new Date(),
        status: "deferred",
        origin: "payment",
      }),
      (error) => error.code === 11000
    );

    const again = await confirm(student, request._id);
    assert.equal(again.status, 409);
    assert.equal(again.body.error.code, "ALREADY_CONFIRMED");
    assert.equal(await ExtraHoursFinancialRecord.countDocuments({ origin: "payment" }), 1);
    assert.equal((await StudentSchedule.findById(schedule._id).lean()).courses.length, 1);
  });

  test("a course already on the draft is kept once and the charge stays unpaid", async () => {
    const advisor = await createUser({ role: "advisor" });
    const student = await createUser({ role: "student", walletBalance: 900 });
    const term = await createTerm("Winter");
    const course = await Course.create({ code: "CSEN 701", name: "Advanced Algorithms", creditHours: 2 });
    const schedule = await createSchedule(student, term, { courses: [course._id], status: "Reopened" });
    const request = await createRequest(student, advisor, {
      schedule: schedule._id,
      term: term._id,
    });

    const response = await confirm(student, request._id);

    assert.equal(response.status, 200);
    assert.equal(response.body.request.activation.addedCourses.length, 0);
    assert.equal(response.body.request.activation.alreadyPresent[0].courseCode, "CSEN 701");
    assert.equal(response.body.financialRecord.status, "deferred");
    assert.equal(response.body.request.paidAt, null);
    const storedSchedule = await StudentSchedule.findById(schedule._id).lean();
    assert.equal(storedSchedule.status, "Reopened");
    assert.deepEqual(storedSchedule.courses.map(String), [String(course._id)]);
    assert.equal(await WalletTransaction.countDocuments(), 0);
    assert.equal((await User.findById(student._id).lean()).walletBalance, 900);
  });

  test("two concurrent confirmations create one charge and add the course once", async () => {
    const advisor = await createUser({ role: "advisor" });
    const student = await createUser({ role: "student", walletBalance: 2500 });
    const term = await createTerm("Winter");
    const course = await Course.create({ code: "CSEN 701", name: "Advanced Algorithms", creditHours: 2 });
    const schedule = await createSchedule(student, term);
    const request = await createRequest(student, advisor, {
      schedule: schedule._id,
      term: term._id,
    });

    const [left, right] = await Promise.all([
      confirm(student, request._id),
      confirm(student, request._id),
    ]);
    const results = [left, right];
    assert.equal(results.filter((result) => result.status === 200).length, 1);
    assert.equal(results.filter((result) => result.status === 409).length, 1);
    assert.equal(results.find((result) => result.status === 409).body.error.code, "ALREADY_CONFIRMED");

    assert.equal(await ExtraHoursFinancialRecord.countDocuments({ origin: "payment", status: "deferred" }), 1);
    assert.equal(await ExtraHoursFinancialRecord.countDocuments({ status: "paid" }), 0);
    assert.equal(await WalletTransaction.countDocuments(), 0);
    assert.equal((await User.findById(student._id).lean()).walletBalance, 2500);
    const stored = await ExtraHoursRequest.findById(request._id).lean();
    assert.equal(stored.settlementStatus, "deferredToNextInstallment");
    assert.equal(stored.paymentMethod, undefined);
    const storedSchedule = await StudentSchedule.findById(schedule._id).lean();
    assert.deepEqual(storedSchedule.courses.map(String), [String(course._id)]);
    assert.equal(await ExtraHoursRequest.countDocuments({ settlementStatus: "installmentClaimed" }), 0);
  });

  test("a duplicate deferred row rolls the confirmation back", async () => {
    const advisor = await createUser({ role: "advisor" });
    const student = await createUser({ role: "student", walletBalance: 2500 });
    const term = await createTerm("Winter");
    const course = await Course.create({ code: "CSEN 701", name: "Advanced Algorithms", creditHours: 2 });
    const schedule = await createSchedule(student, term);
    const request = await createRequest(student, advisor, {
      schedule: schedule._id,
      term: term._id,
    });
    await ExtraHoursFinancialRecord.create({
      student: student._id,
      requestReference: String(request._id),
      amount: 1600,
      settlementOption: "deferred",
      deferredChargeReference: "CHG-PLANTED",
      installmentLabel: "Next university installment",
      occurredAt: new Date("2026-10-01T00:00:00.000Z"),
      status: "deferred",
      origin: "payment",
    });
    await insertDemoRecords();
    const demosBefore = demoView(await ExtraHoursFinancialRecord.find().lean());

    const response = await confirm(student, request._id);

    assert.equal(response.status, 409);
    assert.equal(response.body.error.code, "ALREADY_CONFIRMED");
    const stored = await ExtraHoursRequest.findById(request._id).lean();
    assert.equal(stored.settlementStatus, "choiceConfirmed");
    assert.equal(stored.activation, undefined);
    assert.equal(stored.deferredConfirmation, undefined);
    assert.equal(stored.paymentMethod, undefined);
    assert.deepEqual((await StudentSchedule.findById(schedule._id).lean()).courses, []);
    assert.equal((await Course.findById(course._id).lean()).creditHours, 2);
    assert.equal((await User.findById(student._id).lean()).walletBalance, 2500);
    assert.equal(await WalletTransaction.countDocuments(), 0);
    assert.equal(await ExtraHoursFinancialRecord.countDocuments({ origin: "payment" }), 1);
    assert.equal(
      (await ExtraHoursFinancialRecord.findOne({ origin: "payment" }).lean()).deferredChargeReference,
      "CHG-PLANTED"
    );
    assert.deepEqual(demoView(await ExtraHoursFinancialRecord.find().lean()), demosBefore);
    assert.equal(await ExtraHoursRequest.countDocuments({ settlementStatus: "installmentClaimed" }), 0);
  });

  test("an unfit schedule, a cost mismatch, and a client amount leave every store unchanged", async () => {
    const advisor = await createUser({ role: "advisor" });
    const student = await createUser({ role: "student", walletBalance: 2500 });
    const term = await createTerm("Winter");
    const placed = await Course.create({ code: "CSEN 501", name: "Databases", creditHours: 28 });
    const added = await Course.create({ code: "CSEN 701", name: "Advanced Algorithms", creditHours: 6 });
    const unfitSchedule = await createSchedule(student, term, { courses: [placed._id] });
    const fitSchedule = await createSchedule(student, await createTerm("Spring"));
    const unfit = await createRequest(student, advisor, {
      schedule: unfitSchedule._id,
      term: term._id,
    });
    const mismatched = await createRequest(student, advisor, {
      schedule: fitSchedule._id,
      term: fitSchedule.term,
      totalCost: 1,
    });
    const payable = await createRequest(student, advisor, {
      schedule: fitSchedule._id,
      term: fitSchedule.term,
      items: [lineItem("CSEN 702", 2)],
    });
    await Course.create({ code: "CSEN 702", name: "Networks", creditHours: 2 });
    await insertDemoRecords();
    const demosBefore = demoView(await ExtraHoursFinancialRecord.find().lean());

    const unfitResponse = await confirm(student, unfit._id);
    const mismatchResponse = await confirm(student, mismatched._id);
    const amountResponse = await confirm(student, payable._id, { amount: 1 });
    const cardResponse = await confirm(student, payable._id, { cvv: "123", method: "gateway" });

    assert.equal(unfitResponse.status, 409);
    assert.equal(unfitResponse.body.error.code, "ALLOWANCE_EXCEEDED");
    assert.equal(mismatchResponse.status, 409);
    assert.equal(mismatchResponse.body.error.code, "COST_MISMATCH");
    assert.equal(amountResponse.status, 400);
    assert.equal(amountResponse.body.error.code, "AMOUNT_NOT_ACCEPTED");
    assert.equal(cardResponse.status, 400);
    assert.equal(cardResponse.body.error.code, "PAYMENT_DETAILS_NOT_ACCEPTED");

    assert.equal((await ExtraHoursRequest.findById(unfit._id).lean()).settlementStatus, "choiceConfirmed");
    assert.equal((await ExtraHoursRequest.findById(payable._id).lean()).settlementStatus, "choiceConfirmed");
    assert.equal((await ExtraHoursRequest.findById(payable._id).lean()).activation, undefined);
    assert.deepEqual((await StudentSchedule.findById(unfitSchedule._id).lean()).courses.map(String), [String(placed._id)]);
    assert.deepEqual((await StudentSchedule.findById(fitSchedule._id).lean()).courses, []);
    assert.equal((await Course.findById(added._id).lean()).creditHours, 6);
    assert.equal((await User.findById(student._id).lean()).walletBalance, 2500);
    assert.equal(await WalletTransaction.countDocuments(), 0);
    assert.equal(await ExtraHoursFinancialRecord.countDocuments({ origin: "payment" }), 0);
    assert.deepEqual(demoView(await ExtraHoursFinancialRecord.find().lean()), demosBefore);
  });

  test("the wrong caller, request, and schedule are rejected", async () => {
    const advisor = await createUser({ role: "advisor" });
    const coordinator = await createUser({ role: "coordinator" });
    const student = await createUser({ role: "student", walletBalance: 2500 });
    const other = await createUser({ role: "student" });
    const normal = await createUser({ role: "student", studentType: "normal" });
    const inactive = await createUser({ role: "student", active: false });
    const term = await createTerm("Winter");
    const course = await Course.create({ code: "CSEN 701", name: "Advanced Algorithms", creditHours: 2 });
    const draft = await createSchedule(student, term);
    const processed = await createSchedule(student, await createTerm("Spring"), { status: "Processed" });
    const foreign = await createSchedule(other, term);
    const ready = await createRequest(student, advisor, { schedule: draft._id, term: term._id });
    const pending = await createRequest(student, advisor, {
      decision: "pending",
      settlementOption: undefined,
      settlementStatus: "notAvailable",
      schedule: draft._id,
      term: term._id,
    });
    const payNow = await createRequest(student, advisor, {
      settlementOption: "payNow",
      schedule: draft._id,
      term: term._id,
    });
    const unlinked = await createRequest(student, advisor);
    const processedRequest = await createRequest(student, advisor, {
      schedule: processed._id,
      term: processed.term,
    });
    const foreignRequest = await createRequest(student, advisor, {
      schedule: foreign._id,
      term: foreign.term,
    });

    const otherResponse = await confirm(other, ready._id);
    const normalResponse = await confirm(normal, ready._id);
    const inactiveResponse = await confirm(inactive, ready._id);
    const advisorResponse = await confirm(advisor, ready._id);
    const coordinatorResponse = await confirm(coordinator, ready._id);
    const signedOut = await confirm(undefined, ready._id);
    const pendingResponse = await confirm(student, pending._id);
    const payNowResponse = await confirm(student, payNow._id);
    const unlinkedResponse = await confirm(student, unlinked._id);
    const processedResponse = await confirm(student, processedRequest._id);
    const foreignResponse = await confirm(student, foreignRequest._id);

    assert.equal(otherResponse.status, 404);
    assert.equal(otherResponse.body.error.code, "REQUEST_NOT_FOUND");
    assert.equal(normalResponse.status, 403);
    assert.equal(inactiveResponse.status, 403);
    assert.equal(advisorResponse.status, 403);
    assert.equal(coordinatorResponse.status, 403);
    assert.equal(signedOut.status, 401);
    assert.equal(pendingResponse.status, 409);
    assert.equal(pendingResponse.body.error.code, "REQUEST_NOT_APPROVED");
    assert.equal(payNowResponse.status, 409);
    assert.equal(payNowResponse.body.error.code, "INSTALLMENT_CHOICE_REQUIRED");
    assert.equal(unlinkedResponse.status, 409);
    assert.equal(unlinkedResponse.body.error.code, "NOT_LINKED");
    assert.equal(processedResponse.status, 409);
    assert.equal(processedResponse.body.error.code, "SCHEDULE_PROCESSED");
    assert.equal(foreignResponse.status, 409);
    assert.equal(foreignResponse.body.error.code, "WRONG_OWNER");

    const owned = await confirm(student, ready._id);
    assert.equal(owned.status, 200);
    assert.deepEqual((await StudentSchedule.findById(draft._id).lean()).courses.map(String), [String(course._id)]);
    assert.deepEqual((await StudentSchedule.findById(processed._id).lean()).courses, []);
    assert.deepEqual((await StudentSchedule.findById(foreign._id).lean()).courses, []);
    assert.equal((await ExtraHoursRequest.findById(payNow._id).lean()).settlementStatus, "choiceConfirmed");
    assert.equal((await ExtraHoursRequest.findById(payNow._id).lean()).activation, undefined);
    assert.equal(await WalletTransaction.countDocuments(), 0);
    assert.equal((await User.findById(student._id).lean()).walletBalance, 2500);
  });
});
