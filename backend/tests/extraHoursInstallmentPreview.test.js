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

const link = (user, requestId, body) =>
  requestJson(user, "POST", `/api/advising/my/extra-hours-requests/${requestId}/schedule-link`, body);

const installmentPreview = (user, requestId, query = "") =>
  requestJson(
    user,
    "GET",
    `/api/advising/my/extra-hours-requests/${requestId}/installment-preview${query}`
  );

const paymentPreview = (user, requestId) =>
  requestJson(user, "GET", `/api/advising/my/extra-hours-requests/${requestId}/payment-preview`);

const pay = (user, requestId, body) =>
  requestJson(user, "POST", `/api/advising/my/extra-hours-requests/${requestId}/payments`, body);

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

function lineItem(hours = 2, pricePerHour = 800) {
  return {
    courseCode: "CSEN 701",
    courseName: "Advanced Algorithms",
    hours,
    repeated: false,
    pricePerHour,
    subtotal: hours * pricePerHour,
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

async function snapshot() {
  const [schedules, courses, users, transactions, records, requests] = await Promise.all([
    StudentSchedule.find().select("student term status courses slots").lean(),
    Course.find().select("code creditHours").lean(),
    User.find().select("walletBalance studentId").lean(),
    WalletTransaction.find().lean(),
    ExtraHoursFinancialRecord.find()
      .select(
        "demoKey requestReference amount settlementOption transactionReference deferredChargeReference installmentLabel status origin reversalNote occurredAt"
      )
      .lean(),
    ExtraHoursRequest.find()
      .select("schedule term totalCost settlementStatus settlementOption paymentMethod paidAt activation gatewayAttempt")
      .lean(),
  ]);
  return { schedules, courses, users, transactions, records, requests };
}

describe("next-installment schedule link and preview", { concurrency: false }, () => {
  test("an advising student can link a draft and the preview reports eligibility without writing", async () => {
    const advisor = await createUser({ role: "advisor" });
    const student = await createUser({ role: "student", walletBalance: 2500 });
    const winter = await createTerm("Winter");
    const spring = await createTerm("Spring");
    const draft = await createSchedule(student, winter);
    const reopened = await createSchedule(student, spring, { status: "Reopened" });
    await Course.create({ code: "CSEN 701", name: "Advanced Algorithms", creditHours: 2 });
    const request = await createRequest(student, advisor);
    await insertDemoRecords();
    const before = await snapshot();

    const linked = await link(student, request._id, { scheduleId: String(draft._id) });
    assert.equal(linked.status, 200);
    assert.equal(linked.body.schedule.id, String(draft._id));
    assert.equal(linked.body.schedule.termLabel, "Winter 2026/2027");
    assert.equal(linked.body.schedule.status, "Draft");

    const changed = await link(student, request._id, { scheduleId: String(reopened._id) });
    assert.equal(changed.status, 200);
    assert.equal(changed.body.schedule.id, String(reopened._id));

    const preview = await installmentPreview(student, request._id, "?amount=1");
    assert.equal(preview.status, 200);
    assert.equal(preview.body.amount, 1600);
    assert.equal(preview.body.walletBalance, 2500);
    assert.equal(preview.body.installmentLabel, "Next university installment");
    assert.equal(preview.body.linkedSchedule.id, String(reopened._id));
    assert.equal(preview.body.linkedSchedule.status, "Reopened");
    assert.equal(preview.body.linkedSchedule.termLabel, "Spring 2026/2027");
    assert.equal(preview.body.eligibility.eligible, true);
    assert.equal(preview.body.eligibility.code, null);
    assert.equal(preview.body.eligibility.extraHours, 2);
    assert.equal(preview.body.eligibility.allowedHours, 32);
    assert.equal(preview.body.eligibility.projectedHours, 2);
    assert.equal(preview.body.eligibility.missingCourses[0].courseCode, "CSEN 701");
    assert.equal(preview.body.eligibility.missingCourses[0].creditHours, 2);
    assert.deepEqual(
      preview.body.linkableSchedules.map((item) => item.id).sort(),
      [String(draft._id), String(reopened._id)].sort()
    );

    const stored = await ExtraHoursRequest.findById(request._id).lean();
    assert.equal(String(stored.schedule), String(reopened._id));
    assert.equal(String(stored.term), String(spring._id));
    assert.equal(stored.settlementOption, "nextInstallment");
    assert.equal(stored.settlementStatus, "choiceConfirmed");
    assert.equal(stored.totalCost, 1600);
    assert.equal(stored.paymentMethod, undefined);
    assert.equal(stored.paidAt, undefined);
    assert.equal(stored.activation, undefined);

    const scheduleAfter = await StudentSchedule.findById(reopened._id).lean();
    assert.equal(scheduleAfter.courses.length, 0);

    const after = await snapshot();
    assert.deepEqual(after.schedules, before.schedules);
    assert.deepEqual(after.courses, before.courses);
    assert.deepEqual(after.users, before.users);
    assert.deepEqual(after.transactions, before.transactions);
    assert.deepEqual(after.records, before.records);
    assert.equal(after.records.length, DEMO_FINANCIAL_RECORDS.length);
    assert.deepEqual(
      after.records.map((record) => record.demoKey).sort(),
      DEMO_FINANCIAL_RECORDS.map((record) => record.demoKey).sort()
    );
  });

  test("an unlinked request previews the installment without selecting a draft", async () => {
    const advisor = await createUser({ role: "advisor" });
    const student = await createUser({ role: "student", walletBalance: 400 });
    const term = await createTerm("Winter");
    const draft = await createSchedule(student, term);
    const processed = await createSchedule(student, await createTerm("Spring"), { status: "Processed" });
    const request = await createRequest(student, advisor);

    const preview = await installmentPreview(student, request._id);

    assert.equal(preview.status, 200);
    assert.equal(preview.body.amount, 1600);
    assert.equal(preview.body.walletBalance, 400);
    assert.equal(preview.body.installmentLabel, "Next university installment");
    assert.equal(preview.body.linkedSchedule, null);
    assert.equal(preview.body.eligibility.eligible, false);
    assert.equal(preview.body.eligibility.code, "NOT_LINKED");
    assert.equal(preview.body.linkableSchedules.length, 1);
    assert.equal(preview.body.linkableSchedules[0].id, String(draft._id));
    assert.equal(
      preview.body.linkableSchedules.some((item) => item.id === String(processed._id)),
      false
    );

    const stored = await ExtraHoursRequest.findById(request._id).lean();
    assert.equal(stored.schedule, undefined);
    assert.equal(stored.term, undefined);
    assert.equal(await ExtraHoursFinancialRecord.countDocuments(), 0);
    assert.equal(await WalletTransaction.countDocuments(), 0);
  });

  test("a course that does not fit is reported and left off the draft", async () => {
    const advisor = await createUser({ role: "advisor" });
    const student = await createUser({ role: "student" });
    const term = await createTerm("Winter");
    const placed = await Course.create({ code: "CSEN 501", name: "Databases", creditHours: 28 });
    await Course.create({ code: "CSEN 701", name: "Advanced Algorithms", creditHours: 6 });
    const schedule = await createSchedule(student, term, { courses: [placed._id] });
    const request = await createRequest(student, advisor, {
      schedule: schedule._id,
      term: term._id,
    });
    const before = await snapshot();

    const preview = await installmentPreview(student, request._id);

    assert.equal(preview.status, 200);
    assert.equal(preview.body.amount, 1600);
    assert.equal(preview.body.linkedSchedule.id, String(schedule._id));
    assert.equal(preview.body.eligibility.eligible, false);
    assert.equal(preview.body.eligibility.code, "ALLOWANCE_EXCEEDED");
    assert.equal(preview.body.eligibility.allowedHours, 32);
    assert.equal(preview.body.eligibility.selectedHours, 28);
    assert.equal(preview.body.eligibility.projectedHours, 34);
    assert.equal(preview.body.eligibility.missingCourses[0].creditHours, 6);

    const after = await snapshot();
    assert.deepEqual(after.schedules, before.schedules);
    assert.deepEqual(after.records, before.records);
    assert.deepEqual(after.transactions, before.transactions);
    assert.deepEqual(after.users, before.users);
  });

  test("pay-now payment and preview stay closed for a next-installment request", async () => {
    const advisor = await createUser({ role: "advisor" });
    const student = await createUser({ role: "student", walletBalance: 5000 });
    const term = await createTerm("Winter");
    const schedule = await createSchedule(student, term);
    const request = await createRequest(student, advisor, {
      schedule: schedule._id,
      term: term._id,
    });
    await insertDemoRecords();
    const before = await snapshot();

    const walletPay = await pay(student, request._id, { method: "wallet" });
    const paymentView = await paymentPreview(student, request._id);

    assert.equal(walletPay.status, 409);
    assert.equal(walletPay.body.error.code, "PAY_NOW_REQUIRED");
    assert.equal(paymentView.status, 409);
    assert.equal(paymentView.body.error.code, "PAY_NOW_REQUIRED");

    const stored = await ExtraHoursRequest.findById(request._id).lean();
    assert.equal(stored.settlementStatus, "choiceConfirmed");
    assert.equal(stored.paymentMethod, undefined);
    assert.equal(stored.activation, undefined);

    const after = await snapshot();
    assert.deepEqual(after.users, before.users);
    assert.deepEqual(after.transactions, before.transactions);
    assert.deepEqual(after.records, before.records);
    assert.deepEqual(after.schedules, before.schedules);
  });

  test("the wrong request, caller, schedule, and amount are rejected", async () => {
    const advisor = await createUser({ role: "advisor" });
    const coordinator = await createUser({ role: "coordinator" });
    const student = await createUser({ role: "student" });
    const other = await createUser({ role: "student" });
    const normal = await createUser({ role: "student", studentType: "normal" });
    const inactive = await createUser({ role: "student", active: false });
    const term = await createTerm("Winter");
    const second = await createTerm("Spring");
    const foreign = await createSchedule(other, term);
    const processed = await createSchedule(student, second, { status: "Processed" });
    const draft = await createSchedule(student, term);
    const request = await createRequest(student, advisor);
    const payNow = await createRequest(student, advisor, { settlementOption: "payNow" });
    const pending = await createRequest(student, advisor, {
      decision: "pending",
      settlementOption: undefined,
      settlementStatus: "notAvailable",
    });
    const waiting = await createRequest(student, advisor, {
      settlementOption: undefined,
      settlementStatus: "awaitingPaymentChoice",
    });
    const paid = await createRequest(student, advisor, { settlementStatus: "paid" });
    const mismatched = await createRequest(student, advisor, { totalCost: 1 });

    const otherLink = await link(other, request._id, { scheduleId: String(draft._id) });
    const normalLink = await link(normal, request._id, { scheduleId: String(draft._id) });
    const inactiveLink = await link(inactive, request._id, { scheduleId: String(draft._id) });
    const advisorLink = await link(advisor, request._id, { scheduleId: String(draft._id) });
    const signedOutLink = await link(undefined, request._id, { scheduleId: String(draft._id) });
    const foreignLink = await link(student, request._id, { scheduleId: String(foreign._id) });
    const processedLink = await link(student, request._id, { scheduleId: String(processed._id) });
    const amountLink = await link(student, request._id, { scheduleId: String(draft._id), amount: 1 });
    const pendingLink = await link(student, pending._id, { scheduleId: String(draft._id) });
    const waitingLink = await link(student, waiting._id, { scheduleId: String(draft._id) });
    const paidLink = await link(student, paid._id, { scheduleId: String(draft._id) });

    assert.equal(otherLink.status, 404);
    assert.equal(otherLink.body.error.code, "REQUEST_NOT_FOUND");
    assert.equal(normalLink.status, 403);
    assert.equal(inactiveLink.status, 403);
    assert.equal(advisorLink.status, 403);
    assert.equal(signedOutLink.status, 401);
    assert.equal(foreignLink.status, 404);
    assert.equal(foreignLink.body.error.code, "SCHEDULE_NOT_FOUND");
    assert.equal(processedLink.status, 409);
    assert.equal(processedLink.body.error.code, "SCHEDULE_PROCESSED");
    assert.equal(amountLink.status, 400);
    assert.equal(amountLink.body.error.code, "AMOUNT_NOT_ACCEPTED");
    assert.equal(pendingLink.status, 409);
    assert.equal(pendingLink.body.error.code, "REQUEST_NOT_APPROVED");
    assert.equal(waitingLink.status, 409);
    assert.equal(waitingLink.body.error.code, "LINK_NOT_AVAILABLE");
    assert.equal(paidLink.status, 409);
    assert.equal(paidLink.body.error.code, "LINK_NOT_AVAILABLE");

    const otherPreview = await installmentPreview(other, request._id);
    const coordinatorPreview = await installmentPreview(coordinator, request._id);
    const signedOutPreview = await installmentPreview(undefined, request._id);
    const payNowPreview = await installmentPreview(student, payNow._id);
    const pendingPreview = await installmentPreview(student, pending._id);
    const paidPreview = await installmentPreview(student, paid._id);
    const mismatchPreview = await installmentPreview(student, mismatched._id);

    assert.equal(otherPreview.status, 404);
    assert.equal(coordinatorPreview.status, 403);
    assert.equal(signedOutPreview.status, 401);
    assert.equal(payNowPreview.status, 409);
    assert.equal(payNowPreview.body.error.code, "INSTALLMENT_CHOICE_REQUIRED");
    assert.equal(pendingPreview.status, 409);
    assert.equal(pendingPreview.body.error.code, "REQUEST_NOT_APPROVED");
    assert.equal(paidPreview.status, 409);
    assert.equal(paidPreview.body.error.code, "INSTALLMENT_CHOICE_REQUIRED");
    assert.equal(mismatchPreview.status, 409);
    assert.equal(mismatchPreview.body.error.code, "COST_MISMATCH");

    const stored = await ExtraHoursRequest.find().select("schedule term settlementStatus").lean();
    assert.equal(stored.every((item) => item.schedule == null), true);
    assert.equal(await ExtraHoursFinancialRecord.countDocuments(), 0);
    assert.equal(await WalletTransaction.countDocuments(), 0);
  });

  test("the preview counts a confirmed deferred activation and ignores a saved choice", async () => {
    const advisor = await createUser({ role: "advisor" });
    const student = await createUser({ role: "student", walletBalance: 2500 });
    const term = await createTerm("Winter");
    await Course.create({ code: "CSEN 701", name: "Advanced Algorithms", creditHours: 2 });
    const schedule = await createSchedule(student, term);
    await createRequest(student, advisor, {
      settlementStatus: "deferredToNextInstallment",
      requestedHours: 1,
      totalCost: 800,
      items: [lineItem(1)],
      schedule: schedule._id,
      term: term._id,
      activation: {
        schedule: schedule._id,
        extraHoursApplied: 1,
        appliedAt: new Date("2026-11-01T00:00:00.000Z"),
        addedCourses: [],
        alreadyPresent: [],
      },
    });
    await createRequest(student, advisor, {
      schedule: schedule._id,
      term: term._id,
    });
    const previewRequest = await createRequest(student, advisor, {
      schedule: schedule._id,
      term: term._id,
    });

    const preview = await installmentPreview(student, previewRequest._id);

    assert.equal(preview.status, 200);
    assert.equal(preview.body.eligibility.priorExtraHours, 1);
    assert.equal(preview.body.eligibility.extraHours, 2);
    assert.equal(preview.body.eligibility.eligible, true);
    assert.equal(await ExtraHoursFinancialRecord.countDocuments(), 0);
    assert.equal(await WalletTransaction.countDocuments(), 0);
    assert.equal((await User.findById(student._id).lean()).walletBalance, 2500);
    const statuses = await ExtraHoursRequest.find().select("settlementStatus").lean();
    assert.equal(statuses.filter((item) => item.settlementStatus === "deferredToNextInstallment").length, 1);
    assert.equal(statuses.filter((item) => item.settlementStatus === "choiceConfirmed").length, 2);
  });
});
