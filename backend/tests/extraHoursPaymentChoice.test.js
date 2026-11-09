import { after, afterEach, before, beforeEach, test } from "node:test";
import assert from "node:assert/strict";
import { once } from "node:events";
import express from "express";
import mongoose from "mongoose";
import { MongoMemoryServer } from "mongodb-memory-server";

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
  if (savedDevEmail === undefined) {
    delete process.env.DEV_USER_EMAIL;
  } else {
    process.env.DEV_USER_EMAIL = savedDevEmail;
  }

  if (savedNodeEnv === undefined) {
    delete process.env.NODE_ENV;
  } else {
    process.env.NODE_ENV = savedNodeEnv;
  }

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

async function patchSettlement(user, requestId, body) {
  const server = buildApp(user).listen(0, "127.0.0.1");
  await once(server, "listening");
  const { port } = server.address();

  try {
    const response = await fetch(
      `http://127.0.0.1:${port}/api/advising/my/extra-hours-requests/${requestId}/settlement`,
      {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      }
    );
    const text = await response.text();
    return {
      status: response.status,
      body: text ? JSON.parse(text) : {},
    };
  } finally {
    await new Promise((resolve, reject) => {
      server.close((error) => (error ? reject(error) : resolve()));
    });
  }
}

async function createUser({ role, studentType, walletBalance = 500 }) {
  sequence += 1;
  const fields = {
    fullName: `${role} ${sequence}`,
    email: `${role}-${sequence}@guc.edu.eg`,
    password: "test-password",
    role,
    active: true,
  };

  if (role === "student") {
    fields.studentType = studentType;
    fields.studentId = `80-${String(sequence).padStart(5, "0")}`;
    fields.walletBalance = walletBalance;
  }

  return User.create(fields);
}

function lineItem() {
  return {
    courseCode: "CSEN701",
    courseName: "Advanced Algorithms",
    hours: 2,
    repeated: false,
    pricePerHour: 800,
    subtotal: 1600,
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
    decidedAt: new Date("2026-11-01T10:00:00.000Z"),
    settlementStatus: "awaitingPaymentChoice",
    ...overrides,
  });
}

async function createSchedule(student) {
  return StudentSchedule.create({
    student: student._id,
    term: new mongoose.Types.ObjectId(),
    studentType: "advising",
    status: "Awaiting Payment Choice",
    courses: [],
    slots: [],
  });
}

async function createDemoRecord(student) {
  return ExtraHoursFinancialRecord.create({
    student: student._id,
    requestReference: "DEMO-REQ-WALLET-PAID",
    amount: 800,
    settlementOption: "wallet",
    transactionReference: "DEMO-TXN-WALLET-001",
    occurredAt: new Date("2026-09-05T10:00:00.000Z"),
    status: "paid",
    origin: "demo",
    demoKey: "demo-req98-paid-wallet",
    reversalNote: "Demo record only. The wallet balance was not changed.",
  });
}

async function financeSnapshot() {
  const [users, transactions, records, schedules, requests] = await Promise.all([
    User.find().select("walletBalance").lean(),
    WalletTransaction.find().lean(),
    ExtraHoursFinancialRecord.find().lean(),
    StudentSchedule.find().select("status student courses slots").lean(),
    ExtraHoursRequest.find().select("totalCost settlementOption settlementStatus decision").lean(),
  ]);

  return {
    balances: users.map((user) => user.walletBalance),
    transactionCount: transactions.length,
    records: records.map((record) => ({
      demoKey: record.demoKey,
      origin: record.origin,
      amount: record.amount,
      status: record.status,
    })),
    schedules: schedules.map((schedule) => ({
      status: schedule.status,
      student: String(schedule.student),
      courses: schedule.courses.length,
      slots: schedule.slots.length,
    })),
    requests: requests.map((request) => ({
      totalCost: request.totalCost,
      settlementOption: request.settlementOption ?? null,
      settlementStatus: request.settlementStatus,
      decision: request.decision,
    })),
  };
}

test("an advising student can choose pay now on their own approved request", async () => {
  const advisor = await createUser({ role: "advisor" });
  const student = await createUser({ role: "student", studentType: "advising", walletBalance: 2500 });
  const request = await createRequest(student, advisor);
  await createSchedule(student);
  await createDemoRecord(student);
  await WalletTransaction.create({
    student: student._id,
    type: "credit",
    amount: 2500,
    description: "Opening balance",
    balanceAfter: 2500,
  });
  const before = await financeSnapshot();

  const response = await patchSettlement(student, request._id, { option: "payNow" });

  assert.equal(response.status, 200);
  assert.equal(response.body.request.settlementOption, "payNow");
  assert.equal(response.body.request.settlementStatus, "choiceConfirmed");
  assert.equal(response.body.request.totalCost, 1600);
  assert.match(response.body.message, /Payment or installment processing is still pending/);

  const stored = await ExtraHoursRequest.findById(request._id).lean();
  assert.equal(stored.settlementOption, "payNow");
  assert.equal(stored.settlementStatus, "choiceConfirmed");
  assert.equal(stored.totalCost, 1600);
  assert.equal(stored.decision, "approved");

  const after = await financeSnapshot();
  assert.deepEqual(after.balances, before.balances);
  assert.equal(after.transactionCount, before.transactionCount);
  assert.deepEqual(after.records, before.records);
  assert.deepEqual(after.schedules, before.schedules);
});

test("an advising student can choose the next installment on their own approved request", async () => {
  const advisor = await createUser({ role: "advisor" });
  const student = await createUser({ role: "student", studentType: "advising" });
  const request = await createRequest(student, advisor);
  await createSchedule(student);
  const before = await financeSnapshot();

  const response = await patchSettlement(student, request._id, { option: "nextInstallment" });

  assert.equal(response.status, 200);
  assert.equal(response.body.request.settlementOption, "nextInstallment");
  assert.equal(response.body.request.settlementStatus, "choiceConfirmed");

  const stored = await ExtraHoursRequest.findById(request._id).lean();
  assert.equal(stored.settlementOption, "nextInstallment");
  assert.equal(stored.settlementStatus, "choiceConfirmed");

  const after = await financeSnapshot();
  assert.deepEqual(after.balances, before.balances);
  assert.equal(after.transactionCount, before.transactionCount);
  assert.deepEqual(after.records, before.records);
  assert.deepEqual(after.schedules, before.schedules);
});

test("a second choice does not overwrite the first", async () => {
  const advisor = await createUser({ role: "advisor" });
  const student = await createUser({ role: "student", studentType: "advising" });
  const request = await createRequest(student, advisor);

  const first = await patchSettlement(student, request._id, { option: "payNow" });
  const second = await patchSettlement(student, request._id, { option: "nextInstallment" });
  const sameAgain = await patchSettlement(student, request._id, { option: "payNow" });

  assert.equal(first.status, 200);
  assert.equal(second.status, 409);
  assert.equal(second.body.error.code, "CHOICE_ALREADY_CONFIRMED");
  assert.equal(sameAgain.status, 409);

  const stored = await ExtraHoursRequest.findById(request._id).lean();
  assert.equal(stored.settlementOption, "payNow");
  assert.equal(stored.settlementStatus, "choiceConfirmed");
  assert.equal(stored.totalCost, 1600);
});

test("concurrent choices cannot both succeed", async () => {
  const advisor = await createUser({ role: "advisor" });
  const student = await createUser({ role: "student", studentType: "advising" });
  const request = await createRequest(student, advisor);

  const [payNow, installment] = await Promise.all([
    patchSettlement(student, request._id, { option: "payNow" }),
    patchSettlement(student, request._id, { option: "nextInstallment" }),
  ]);

  const statuses = [payNow.status, installment.status].sort();
  assert.deepEqual(statuses, [200, 409]);

  const stored = await ExtraHoursRequest.findById(request._id).lean();
  assert.equal(stored.settlementStatus, "choiceConfirmed");
  assert.ok(stored.settlementOption === "payNow" || stored.settlementOption === "nextInstallment");
  assert.equal(await ExtraHoursRequest.countDocuments({ _id: request._id }), 1);
  assert.equal(await WalletTransaction.countDocuments(), 0);
  assert.equal(await ExtraHoursFinancialRecord.countDocuments(), 0);
});

test("another advising student cannot choose for this request", async () => {
  const advisor = await createUser({ role: "advisor" });
  const owner = await createUser({ role: "student", studentType: "advising" });
  const other = await createUser({ role: "student", studentType: "advising" });
  const request = await createRequest(owner, advisor);

  const response = await patchSettlement(other, request._id, { option: "payNow" });

  assert.equal(response.status, 404);
  assert.equal(response.body.error.code, "REQUEST_NOT_FOUND");

  const stored = await ExtraHoursRequest.findById(request._id).lean();
  assert.equal(stored.settlementStatus, "awaitingPaymentChoice");
  assert.equal(stored.settlementOption, undefined);
});

test("normal students, advisors, coordinators, and signed-out callers are rejected", async () => {
  const advisor = await createUser({ role: "advisor" });
  const coordinator = await createUser({ role: "coordinator" });
  const normal = await createUser({ role: "student", studentType: "normal" });
  const owner = await createUser({ role: "student", studentType: "advising" });
  const request = await createRequest(owner, advisor);

  const normalResponse = await patchSettlement(normal, request._id, { option: "payNow" });
  const advisorResponse = await patchSettlement(advisor, request._id, { option: "payNow" });
  const coordinatorResponse = await patchSettlement(coordinator, request._id, { option: "payNow" });
  const signedOut = await patchSettlement(undefined, request._id, { option: "payNow" });

  assert.equal(normalResponse.status, 403);
  assert.equal(advisorResponse.status, 403);
  assert.equal(coordinatorResponse.status, 403);
  assert.equal(signedOut.status, 401);

  const stored = await ExtraHoursRequest.findById(request._id).lean();
  assert.equal(stored.settlementStatus, "awaitingPaymentChoice");
  assert.equal(stored.settlementOption, undefined);
});

test("pending, rejected, and already paid requests are rejected", async () => {
  const advisor = await createUser({ role: "advisor" });
  const student = await createUser({ role: "student", studentType: "advising" });
  const pending = await createRequest(student, advisor, {
    decision: "pending",
    settlementStatus: "notAvailable",
    decidedAt: undefined,
  });
  const rejected = await createRequest(student, advisor, {
    decision: "rejected",
    settlementStatus: "notAvailable",
  });
  const paid = await createRequest(student, advisor, {
    settlementStatus: "paid",
    settlementOption: "payNow",
  });

  const pendingResponse = await patchSettlement(student, pending._id, { option: "payNow" });
  const rejectedResponse = await patchSettlement(student, rejected._id, { option: "nextInstallment" });
  const paidResponse = await patchSettlement(student, paid._id, { option: "nextInstallment" });

  assert.equal(pendingResponse.status, 409);
  assert.equal(pendingResponse.body.error.code, "CHOICE_NOT_AVAILABLE");
  assert.equal(rejectedResponse.status, 409);
  assert.equal(rejectedResponse.body.error.code, "CHOICE_NOT_AVAILABLE");
  assert.equal(paidResponse.status, 409);
  assert.equal(paidResponse.body.error.code, "CHOICE_ALREADY_CONFIRMED");

  const storedPaid = await ExtraHoursRequest.findById(paid._id).lean();
  assert.equal(storedPaid.settlementStatus, "paid");
  assert.equal(storedPaid.settlementOption, "payNow");
  assert.equal(storedPaid.totalCost, 1600);
});

test("an invalid option is rejected", async () => {
  const advisor = await createUser({ role: "advisor" });
  const student = await createUser({ role: "student", studentType: "advising" });
  const request = await createRequest(student, advisor);

  const response = await patchSettlement(student, request._id, { option: "wallet" });

  assert.equal(response.status, 400);
  assert.equal(response.body.error.code, "INVALID_SETTLEMENT_OPTION");

  const stored = await ExtraHoursRequest.findById(request._id).lean();
  assert.equal(stored.settlementStatus, "awaitingPaymentChoice");
  assert.equal(stored.settlementOption, undefined);
});

test("a client-supplied amount cannot change the approved total", async () => {
  const advisor = await createUser({ role: "advisor" });
  const student = await createUser({ role: "student", studentType: "advising" });
  const request = await createRequest(student, advisor);

  const response = await patchSettlement(student, request._id, {
    option: "payNow",
    amount: 1,
  });

  assert.equal(response.status, 400);
  assert.equal(response.body.error.code, "AMOUNT_NOT_ACCEPTED");

  const stored = await ExtraHoursRequest.findById(request._id).lean();
  assert.equal(stored.totalCost, 1600);
  assert.equal(stored.items[0].subtotal, 1600);
  assert.equal(stored.settlementStatus, "awaitingPaymentChoice");
  assert.equal(stored.settlementOption, undefined);
});

test("an itemized cost that does not match the approved total is rejected", async () => {
  const advisor = await createUser({ role: "advisor" });
  const student = await createUser({ role: "student", studentType: "advising" });
  const request = await createRequest(student, advisor, { totalCost: 999 });

  const response = await patchSettlement(student, request._id, { option: "payNow" });

  assert.equal(response.status, 409);
  assert.equal(response.body.error.code, "COST_MISMATCH");

  const stored = await ExtraHoursRequest.findById(request._id).lean();
  assert.equal(stored.totalCost, 999);
  assert.equal(stored.settlementStatus, "awaitingPaymentChoice");
  assert.equal(stored.settlementOption, undefined);
});

test("a demo financial record cannot be used as an approved request", async () => {
  const student = await createUser({ role: "student", studentType: "advising", walletBalance: 900 });
  const demo = await createDemoRecord(student);
  const before = await financeSnapshot();

  const byRecordId = await patchSettlement(student, demo._id, { option: "payNow" });
  const byReference = await patchSettlement(student, demo.requestReference, { option: "nextInstallment" });

  assert.equal(byRecordId.status, 404);
  assert.equal(byRecordId.body.error.code, "REQUEST_NOT_FOUND");
  assert.equal(byReference.status, 400);
  assert.equal(byReference.body.error.code, "INVALID_REQUEST_ID");
  assert.equal(await ExtraHoursRequest.countDocuments(), 0);

  const after = await financeSnapshot();
  assert.deepEqual(after.balances, before.balances);
  assert.deepEqual(after.records, before.records);
  assert.equal(after.transactionCount, 0);
});
