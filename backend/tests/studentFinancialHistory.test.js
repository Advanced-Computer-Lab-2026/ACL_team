import { after, afterEach, before, beforeEach, test } from "node:test";
import assert from "node:assert/strict";
import { once } from "node:events";
import express from "express";
import mongoose from "mongoose";
import { MongoMemoryServer } from "mongodb-memory-server";

import ExtraHoursFinancialRecord from "../models/ExtraHoursFinancialRecord.js";
import User from "../models/User.js";
import WalletTransaction from "../models/WalletTransaction.js";
import myFinancialHistoryRoutes from "../routes/myExtraHoursFinancialHistoryRoutes.js";

let memoryServer;
let sequence = 0;
let savedDevEmail;
let savedNodeEnv;

before(async () => {
  memoryServer = await MongoMemoryServer.create();
  await mongoose.connect(memoryServer.getUri());
});

after(async () => {
  await mongoose.disconnect();
  await memoryServer.stop();
});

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

  app.use("/api/me/extra-hours/financial-records", myFinancialHistoryRoutes);
  return app;
}

async function requestHistory(user, search = "") {
  const server = buildApp(user).listen(0, "127.0.0.1");
  await once(server, "listening");
  const { port } = server.address();

  try {
    const response = await fetch(
      `http://127.0.0.1:${port}/api/me/extra-hours/financial-records${search}`
    );
    const body = await response.json();
    return {
      status: response.status,
      cacheControl: response.headers.get("cache-control"),
      body,
    };
  } finally {
    await new Promise((resolve, reject) => {
      server.close((error) => (error ? reject(error) : resolve()));
    });
  }
}

async function createUser({ role, studentType, studentId, walletBalance }) {
  sequence += 1;
  const email =
    role === "student"
      ? `student-${sequence}@student.guc.edu.eg`
      : `${role}-${sequence}@guc.edu.eg`;
  const fields = {
    fullName: "Test User",
    email,
    password: "test-password",
    role,
  };

  if (role === "student") {
    fields.studentType = studentType;
    fields.studentId = studentId ?? `80-${String(sequence).padStart(5, "0")}`;
    fields.fullName = `Student ${fields.studentId}`;
  }

  if (walletBalance !== undefined) {
    fields.walletBalance = walletBalance;
  }

  return User.create(fields);
}

async function createRecord(student, fields) {
  return ExtraHoursFinancialRecord.create({
    student: student._id,
    requestReference: fields.requestReference,
    amount: fields.amount,
    settlementOption: fields.settlementOption,
    transactionReference: fields.transactionReference,
    deferredChargeReference: fields.deferredChargeReference,
    occurredAt: fields.occurredAt,
    status: fields.status,
    origin: fields.origin ?? "payment",
  });
}

function storedSnapshot(documents) {
  return documents.map((document) => JSON.stringify(document)).sort();
}

test("an unauthenticated caller is rejected", async () => {
  const response = await requestHistory(undefined);

  assert.equal(response.status, 401);
  assert.equal(response.body.error.code, "UNAUTHENTICATED");
  assert.equal(response.cacheControl, "no-store");
});

test("a normal student is forbidden", async () => {
  const student = await createUser({ role: "student", studentType: "normal" });
  const response = await requestHistory(student);

  assert.equal(response.status, 403);
  assert.equal(response.body.error.code, "FORBIDDEN");
});

test("an advisor is forbidden", async () => {
  const advisor = await createUser({ role: "advisor" });
  const response = await requestHistory(advisor);

  assert.equal(response.status, 403);
  assert.equal(response.body.error.code, "FORBIDDEN");
});

test("a coordinator is forbidden", async () => {
  const coordinator = await createUser({ role: "coordinator" });
  const response = await requestHistory(coordinator);

  assert.equal(response.status, 403);
  assert.equal(response.body.error.code, "FORBIDDEN");
});

test("an administrator is forbidden", async () => {
  const administrator = await createUser({ role: "administrator" });
  const response = await requestHistory(administrator);

  assert.equal(response.status, 403);
  assert.equal(response.body.error.code, "FORBIDDEN");
});

test("an advising student with no records gets an empty list", async () => {
  const student = await createUser({
    role: "student",
    studentType: "advising",
    studentId: "64-12348",
  });
  const response = await requestHistory(student);

  assert.equal(response.status, 200);
  assert.deepEqual(response.body, { records: [] });
});

test("an advising student sees only their own records, newest first", async () => {
  const ahmed = await createUser({
    role: "student",
    studentType: "advising",
    studentId: "64-12345",
  });
  ahmed.fullName = "Ahmed Ali";
  await ahmed.save();
  const mariam = await createUser({
    role: "student",
    studentType: "advising",
    studentId: "64-12346",
  });
  mariam.fullName = "Mariam Hassan";
  await mariam.save();

  await createRecord(ahmed, {
    requestReference: "DEMO-REQ-WALLET-PAID",
    amount: 800,
    settlementOption: "wallet",
    transactionReference: "DEMO-TXN-WALLET-001",
    occurredAt: new Date("2026-09-05T10:00:00.000Z"),
    status: "paid",
    origin: "demo",
  });
  await createRecord(ahmed, {
    requestReference: "DEMO-REQ-GATEWAY-FAILED",
    amount: 1000,
    settlementOption: "gateway",
    transactionReference: "DEMO-TXN-GATEWAY-FAILED",
    occurredAt: new Date("2026-10-08T10:00:00.000Z"),
    status: "failed",
    origin: "demo",
  });
  await createRecord(mariam, {
    requestReference: "DEMO-REQ-GATEWAY-PAID",
    amount: 2400,
    settlementOption: "gateway",
    transactionReference: "DEMO-TXN-GATEWAY-001",
    occurredAt: new Date("2026-09-20T10:00:00.000Z"),
    status: "paid",
    origin: "demo",
  });

  const ahmedResponse = await requestHistory(ahmed);
  const mariamResponse = await requestHistory(
    mariam,
    `?studentId=${ahmed.studentId}`
  );

  assert.equal(ahmedResponse.status, 200);
  assert.deepEqual(
    ahmedResponse.body.records.map((record) => record.requestReference),
    ["DEMO-REQ-GATEWAY-FAILED", "DEMO-REQ-WALLET-PAID"]
  );
  assert.deepEqual(
    ahmedResponse.body.records.map((record) => record.origin),
    ["demo", "demo"]
  );
  assert.equal(ahmedResponse.body.records[0].student.studentId, "64-12345");
  assert.equal(ahmedResponse.body.records[0].settlementOption, "gateway");
  assert.equal(ahmedResponse.body.records[0].status, "failed");
  assert.equal(ahmedResponse.body.records[0].reference, "DEMO-TXN-GATEWAY-FAILED");
  assert.equal(ahmedResponse.body.records[1].settlementOption, "wallet");
  assert.equal(ahmedResponse.body.records[1].status, "paid");
  assert.equal(ahmedResponse.body.records[1].amount, 800);

  assert.equal(mariamResponse.status, 200);
  assert.equal(mariamResponse.body.records.length, 1);
  assert.equal(
    mariamResponse.body.records[0].requestReference,
    "DEMO-REQ-GATEWAY-PAID"
  );
  assert.equal(mariamResponse.body.records[0].student.studentId, "64-12346");
  assert.equal(mariamResponse.body.records[0].origin, "demo");
  assert.equal(mariamResponse.body.records[0].amount, 2400);
});

test("a search query does not narrow the student's own history", async () => {
  const student = await createUser({
    role: "student",
    studentType: "advising",
    studentId: "64-12345",
  });

  await createRecord(student, {
    requestReference: "DEMO-REQ-WALLET-PAID",
    amount: 800,
    settlementOption: "wallet",
    transactionReference: "DEMO-TXN-WALLET-001",
    occurredAt: new Date("2026-09-05T10:00:00.000Z"),
    status: "paid",
    origin: "demo",
  });
  await createRecord(student, {
    requestReference: "DEMO-REQ-GATEWAY-FAILED",
    amount: 1000,
    settlementOption: "gateway",
    transactionReference: "DEMO-TXN-GATEWAY-FAILED",
    occurredAt: new Date("2026-10-08T10:00:00.000Z"),
    status: "failed",
    origin: "demo",
  });

  const response = await requestHistory(
    student,
    "?q=DEMO-REQ-WALLET-PAID"
  );

  assert.equal(response.status, 200);
  assert.deepEqual(
    response.body.records.map((record) => record.requestReference),
    ["DEMO-REQ-GATEWAY-FAILED", "DEMO-REQ-WALLET-PAID"]
  );
});

test("GET does not change wallet balances, transactions, or records", async () => {
  const student = await createUser({
    role: "student",
    studentType: "advising",
    studentId: "64-12345",
    walletBalance: 1600,
  });

  await createRecord(student, {
    requestReference: "DEMO-REQ-WALLET-PAID",
    amount: 800,
    settlementOption: "wallet",
    transactionReference: "DEMO-TXN-WALLET-001",
    occurredAt: new Date("2026-09-05T10:00:00.000Z"),
    status: "paid",
    origin: "demo",
  });
  await WalletTransaction.create({
    student: student._id,
    type: "credit",
    amount: 1600,
    description: "Opening balance",
    balanceAfter: 1600,
  });

  const beforeRecords = storedSnapshot(
    await ExtraHoursFinancialRecord.find().lean()
  );
  const beforeBalance = (await User.findById(student._id)).walletBalance;
  const beforeTransactions = storedSnapshot(
    await WalletTransaction.find().lean()
  );

  const response = await requestHistory(student);

  assert.equal(response.status, 200);
  assert.equal(response.body.records[0].origin, "demo");
  assert.deepEqual(
    storedSnapshot(await ExtraHoursFinancialRecord.find().lean()),
    beforeRecords
  );
  assert.equal((await User.findById(student._id)).walletBalance, beforeBalance);
  assert.deepEqual(
    storedSnapshot(await WalletTransaction.find().lean()),
    beforeTransactions
  );
});
