import { after, afterEach, before, test } from "node:test";
import assert from "node:assert/strict";
import { once } from "node:events";
import express from "express";
import mongoose from "mongoose";
import { MongoMemoryServer } from "mongodb-memory-server";

import ExtraHoursFinancialRecord from "../models/ExtraHoursFinancialRecord.js";
import User from "../models/User.js";
import WalletTransaction from "../models/WalletTransaction.js";
import financialRecordRoutes from "../routes/extraHoursFinancialRecordRoutes.js";
import {
  DEMO_FINANCIAL_RECORDS,
  seedDemoFinancialRecords,
} from "../seedFinancialRecords.js";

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

afterEach(async () => {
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

  app.use("/api/extra-hours/financial-records", financialRecordRoutes);
  return app;
}

async function requestRecords(user, search = "") {
  const server = buildApp(user).listen(0, "127.0.0.1");
  await once(server, "listening");
  const { port } = server.address();

  try {
    const response = await fetch(
      `http://127.0.0.1:${port}/api/extra-hours/financial-records${search}`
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

function searchQuery(value) {
  return `?q=${encodeURIComponent(value)}`;
}

async function seedSharedDemoRecords() {
  const studentIds = [
    ...new Set(DEMO_FINANCIAL_RECORDS.map((record) => record.studentId)),
  ];

  for (const studentId of studentIds) {
    await createUser({
      role: "student",
      studentType: "advising",
      studentId,
      walletBalance: 500,
    });
  }

  await seedDemoFinancialRecords();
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
  return documents
    .map((document) => JSON.stringify(document))
    .sort();
}

test("an unauthenticated caller is rejected", async () => {
  const response = await requestRecords(undefined);

  assert.equal(response.status, 401);
  assert.equal(response.body.error.code, "UNAUTHENTICATED");
  assert.equal(response.cacheControl, "no-store");
});

test("a normal student is forbidden", async () => {
  const student = await createUser({ role: "student", studentType: "normal" });
  const response = await requestRecords(student);

  assert.equal(response.status, 403);
  assert.equal(response.body.error.code, "FORBIDDEN");
});

test("an advising student is forbidden", async () => {
  const student = await createUser({
    role: "student",
    studentType: "advising",
  });
  const response = await requestRecords(student);

  assert.equal(response.status, 403);
  assert.equal(response.body.error.code, "FORBIDDEN");
});

test("an advisor is forbidden", async () => {
  const advisor = await createUser({ role: "advisor" });
  const response = await requestRecords(advisor);

  assert.equal(response.status, 403);
  assert.equal(response.body.error.code, "FORBIDDEN");
});

test("a coordinator receives an empty list when no records exist", async () => {
  const coordinator = await createUser({ role: "coordinator" });
  const response = await requestRecords(coordinator);

  assert.equal(response.status, 200);
  assert.deepEqual(response.body, { records: [] });
});

test("a coordinator sees every record, newest date first", async () => {
  const coordinator = await createUser({ role: "coordinator" });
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
  await createRecord(mariam, {
    requestReference: "DEMO-REQ-DEFERRED",
    amount: 1600,
    settlementOption: "deferred",
    deferredChargeReference: "DEMO-CHG-DEFERRED-001",
    occurredAt: new Date("2026-10-01T10:00:00.000Z"),
    status: "deferred",
    origin: "demo",
  });

  const response = await requestRecords(coordinator);

  assert.equal(response.status, 200);
  assert.equal(response.body.records.length, 2);
  assert.deepEqual(
    response.body.records.map((record) => record.requestReference),
    ["DEMO-REQ-DEFERRED", "DEMO-REQ-WALLET-PAID"]
  );

  const deferred = response.body.records[0];
  assert.equal(deferred.student.fullName, "Mariam Hassan");
  assert.equal(deferred.student.studentId, "64-12346");
  assert.equal(deferred.amount, 1600);
  assert.equal(deferred.settlementOption, "deferred");
  assert.equal(deferred.reference, "DEMO-CHG-DEFERRED-001");
  assert.equal(deferred.referenceKind, "deferredCharge");
  assert.equal(deferred.transactionReference, null);
  assert.equal(deferred.date, "2026-10-01T10:00:00.000Z");
  assert.equal(deferred.status, "deferred");
  assert.equal(deferred.origin, "demo");

  const paid = response.body.records[1];
  assert.equal(paid.student.fullName, "Ahmed Ali");
  assert.equal(paid.student.studentId, "64-12345");
  assert.equal(paid.amount, 800);
  assert.equal(paid.settlementOption, "wallet");
  assert.equal(paid.reference, "DEMO-TXN-WALLET-001");
  assert.equal(paid.referenceKind, "transaction");
  assert.equal(paid.deferredChargeReference, null);
  assert.equal(paid.status, "paid");
});

test("an administrator sees the same list", async () => {
  const administrator = await createUser({ role: "administrator" });
  const student = await createUser({
    role: "student",
    studentType: "advising",
    studentId: "64-12345",
  });

  await createRecord(student, {
    requestReference: "DEMO-REQ-GATEWAY-PAID",
    amount: 2400,
    settlementOption: "gateway",
    transactionReference: "DEMO-TXN-GATEWAY-001",
    occurredAt: new Date("2026-09-20T10:00:00.000Z"),
    status: "paid",
    origin: "demo",
  });

  const response = await requestRecords(administrator);

  assert.equal(response.status, 200);
  assert.equal(response.body.records.length, 1);
  assert.equal(response.body.records[0].requestReference, "DEMO-REQ-GATEWAY-PAID");
  assert.equal(response.body.records[0].reference, "DEMO-TXN-GATEWAY-001");
  assert.equal(response.body.records[0].status, "paid");
});

test("GET does not create, update, or delete records or wallet data", async () => {
  const coordinator = await createUser({ role: "coordinator" });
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

  const response = await requestRecords(coordinator);

  assert.equal(response.status, 200);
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

test("the demo seed inserts the five sample records once", async () => {
  const studentIds = [
    ...new Set(DEMO_FINANCIAL_RECORDS.map((record) => record.studentId)),
  ];

  for (const studentId of studentIds) {
    await createUser({
      role: "student",
      studentType: "advising",
      studentId,
      walletBalance: 500,
    });
  }

  const untouched = await createUser({
    role: "student",
    studentType: "advising",
    studentId: "64-99999",
    walletBalance: 1600,
  });
  await WalletTransaction.create({
    student: untouched._id,
    type: "credit",
    amount: 1600,
    description: "Must stay",
    balanceAfter: 1600,
  });
  await createRecord(untouched, {
    requestReference: "PAY-REAL-001",
    amount: 800,
    settlementOption: "wallet",
    transactionReference: "TXN-REAL-001",
    occurredAt: new Date("2026-10-06T10:00:00.000Z"),
    status: "paid",
    origin: "payment",
  });

  const balancesBefore = new Map(
    (await User.find().select("studentId walletBalance").lean()).map((user) => [
      user.studentId,
      user.walletBalance,
    ])
  );

  const first = await seedDemoFinancialRecords();
  const second = await seedDemoFinancialRecords();

  assert.deepEqual(first, { total: 5, inserted: 5, existing: 0 });
  assert.deepEqual(second, { total: 5, inserted: 0, existing: 5 });
  assert.equal(await ExtraHoursFinancialRecord.countDocuments(), 6);
  assert.equal(await ExtraHoursFinancialRecord.countDocuments({ origin: "demo" }), 5);
  assert.equal(
    await ExtraHoursFinancialRecord.countDocuments({
      requestReference: "PAY-REAL-001",
    }),
    1
  );
  assert.equal(await WalletTransaction.countDocuments(), 1);
  assert.equal(await User.countDocuments(), studentIds.length + 1);

  const balancesAfter = await User.find().select("studentId walletBalance").lean();
  for (const user of balancesAfter) {
    assert.equal(balancesBefore.has(user.studentId), true);
    assert.equal(user.walletBalance, balancesBefore.get(user.studentId));
  }

  const coordinator = await createUser({ role: "coordinator" });
  const response = await requestRecords(coordinator);
  const demoRows = response.body.records.filter((record) => record.origin === "demo");

  assert.deepEqual(
    demoRows.map((record) => record.requestReference),
    [
      "DEMO-REQ-REFUNDED",
      "DEMO-REQ-GATEWAY-FAILED",
      "DEMO-REQ-DEFERRED",
      "DEMO-REQ-GATEWAY-PAID",
      "DEMO-REQ-WALLET-PAID",
    ]
  );
  assert.deepEqual(
    demoRows.map((record) => record.status),
    ["refunded", "failed", "deferred", "paid", "paid"]
  );
  assert.deepEqual(
    demoRows.map((record) => record.settlementOption),
    ["wallet", "gateway", "deferred", "gateway", "wallet"]
  );
  assert.deepEqual(
    demoRows.map((record) => record.student.studentId),
    ["64-12351", "64-12349", "64-12347", "64-12346", "64-12345"]
  );
});

test("the demo seed does nothing when an advising student is missing", async () => {
  await createUser({
    role: "student",
    studentType: "advising",
    studentId: "64-12345",
  });

  await assert.rejects(
    () => seedDemoFinancialRecords(),
    /64-12346/
  );
  assert.equal(await ExtraHoursFinancialRecord.countDocuments(), 0);
  assert.equal(await WalletTransaction.countDocuments(), 0);
});

const DEMO_NEWEST_FIRST = [
  "DEMO-REQ-REFUNDED",
  "DEMO-REQ-GATEWAY-FAILED",
  "DEMO-REQ-DEFERRED",
  "DEMO-REQ-GATEWAY-PAID",
  "DEMO-REQ-WALLET-PAID",
];

test("a missing search returns every demo record, newest first", async () => {
  const coordinator = await createUser({ role: "coordinator" });
  await seedSharedDemoRecords();

  const response = await requestRecords(coordinator);

  assert.equal(response.status, 200);
  assert.deepEqual(
    response.body.records.map((record) => record.requestReference),
    DEMO_NEWEST_FIRST
  );
  assert.deepEqual(
    response.body.records.map((record) => record.origin),
    ["demo", "demo", "demo", "demo", "demo"]
  );
});

test("an empty search returns every record", async () => {
  const coordinator = await createUser({ role: "coordinator" });
  await seedSharedDemoRecords();

  const response = await requestRecords(coordinator, "?q=");

  assert.equal(response.status, 200);
  assert.deepEqual(
    response.body.records.map((record) => record.requestReference),
    DEMO_NEWEST_FIRST
  );
});

test("a whitespace-only search returns every record", async () => {
  const coordinator = await createUser({ role: "coordinator" });
  await seedSharedDemoRecords();

  const response = await requestRecords(coordinator, searchQuery("   "));

  assert.equal(response.status, 200);
  assert.deepEqual(
    response.body.records.map((record) => record.requestReference),
    DEMO_NEWEST_FIRST
  );
});

test("a coordinator can search by student ID", async () => {
  const coordinator = await createUser({ role: "coordinator" });
  await seedSharedDemoRecords();

  const response = await requestRecords(coordinator, searchQuery("64-12345"));

  assert.equal(response.status, 200);
  assert.equal(response.body.records.length, 1);
  assert.equal(response.body.records[0].requestReference, "DEMO-REQ-WALLET-PAID");
  assert.equal(response.body.records[0].student.studentId, "64-12345");
  assert.equal(response.body.records[0].origin, "demo");
});

test("a coordinator can search by request reference", async () => {
  const coordinator = await createUser({ role: "coordinator" });
  await seedSharedDemoRecords();

  const response = await requestRecords(
    coordinator,
    searchQuery("DEMO-REQ-DEFERRED")
  );

  assert.equal(response.status, 200);
  assert.equal(response.body.records.length, 1);
  assert.equal(response.body.records[0].requestReference, "DEMO-REQ-DEFERRED");
  assert.equal(response.body.records[0].reference, "DEMO-CHG-DEFERRED-001");
  assert.equal(response.body.records[0].origin, "demo");
});

test("a coordinator can search by transaction reference", async () => {
  const coordinator = await createUser({ role: "coordinator" });
  await seedSharedDemoRecords();

  const response = await requestRecords(
    coordinator,
    searchQuery("DEMO-TXN-GATEWAY-001")
  );

  assert.equal(response.status, 200);
  assert.equal(response.body.records.length, 1);
  assert.equal(
    response.body.records[0].requestReference,
    "DEMO-REQ-GATEWAY-PAID"
  );
  assert.equal(response.body.records[0].reference, "DEMO-TXN-GATEWAY-001");
  assert.equal(response.body.records[0].origin, "demo");
});

test("a coordinator can search by deferred-charge reference", async () => {
  const coordinator = await createUser({ role: "coordinator" });
  await seedSharedDemoRecords();

  const response = await requestRecords(
    coordinator,
    searchQuery("DEMO-CHG-DEFERRED-001")
  );

  assert.equal(response.status, 200);
  assert.equal(response.body.records.length, 1);
  assert.equal(response.body.records[0].requestReference, "DEMO-REQ-DEFERRED");
  assert.equal(response.body.records[0].deferredChargeReference, "DEMO-CHG-DEFERRED-001");
  assert.equal(response.body.records[0].origin, "demo");
});

test("a partial student ID matches every record that contains it", async () => {
  const coordinator = await createUser({ role: "coordinator" });
  await seedSharedDemoRecords();

  const prefix = await requestRecords(coordinator, searchQuery("64-1234"));
  const suffix = await requestRecords(coordinator, searchQuery("12351"));

  assert.equal(prefix.status, 200);
  assert.deepEqual(
    prefix.body.records.map((record) => record.student.studentId),
    ["64-12349", "64-12347", "64-12346", "64-12345"]
  );

  assert.equal(suffix.status, 200);
  assert.equal(suffix.body.records.length, 1);
  assert.equal(suffix.body.records[0].student.studentId, "64-12351");
  assert.equal(suffix.body.records[0].requestReference, "DEMO-REQ-REFUNDED");
});

test("a partial reference matches the records that contain it, newest first", async () => {
  const coordinator = await createUser({ role: "coordinator" });
  await seedSharedDemoRecords();

  const response = await requestRecords(coordinator, searchQuery("GATEWAY"));

  assert.equal(response.status, 200);
  assert.deepEqual(
    response.body.records.map((record) => record.requestReference),
    ["DEMO-REQ-GATEWAY-FAILED", "DEMO-REQ-GATEWAY-PAID"]
  );
});

test("search is case-insensitive and ignores surrounding spaces", async () => {
  const coordinator = await createUser({ role: "coordinator" });
  await seedSharedDemoRecords();

  const response = await requestRecords(
    coordinator,
    searchQuery("  demo-txn-refunded-001  ")
  );

  assert.equal(response.status, 200);
  assert.equal(response.body.records.length, 1);
  assert.equal(response.body.records[0].requestReference, "DEMO-REQ-REFUNDED");
  assert.equal(response.body.records[0].origin, "demo");
});

test("special characters in the search are matched literally", async () => {
  const coordinator = await createUser({ role: "coordinator" });
  await seedSharedDemoRecords();

  const dotted = await requestRecords(coordinator, searchQuery("64-1234."));
  const wildcard = await requestRecords(coordinator, searchQuery(".*"));

  assert.equal(dotted.status, 200);
  assert.deepEqual(dotted.body.records, []);
  assert.equal(wildcard.status, 200);
  assert.deepEqual(wildcard.body.records, []);
});

test("an unknown search returns an empty list", async () => {
  const coordinator = await createUser({ role: "coordinator" });
  await seedSharedDemoRecords();

  const response = await requestRecords(
    coordinator,
    searchQuery("NO-SUCH-RECORD")
  );

  assert.equal(response.status, 200);
  assert.deepEqual(response.body, { records: [] });
});

test("a search that matches every demo record stays newest first", async () => {
  const coordinator = await createUser({ role: "coordinator" });
  await seedSharedDemoRecords();

  const response = await requestRecords(coordinator, searchQuery("DEMO-"));

  assert.equal(response.status, 200);
  assert.deepEqual(
    response.body.records.map((record) => record.requestReference),
    DEMO_NEWEST_FIRST
  );
});

test("an administrator can search the same records", async () => {
  const administrator = await createUser({ role: "administrator" });
  await seedSharedDemoRecords();

  const response = await requestRecords(
    administrator,
    searchQuery("64-12346")
  );

  assert.equal(response.status, 200);
  assert.equal(response.body.records.length, 1);
  assert.equal(
    response.body.records[0].requestReference,
    "DEMO-REQ-GATEWAY-PAID"
  );
  assert.equal(response.body.records[0].student.studentId, "64-12346");
  assert.equal(response.body.records[0].origin, "demo");
});

test("a student cannot search financial records", async () => {
  const student = await createUser({ role: "student", studentType: "normal" });
  const advising = await createUser({
    role: "student",
    studentType: "advising",
  });

  const normalResponse = await requestRecords(student, searchQuery("64-12345"));
  const advisingResponse = await requestRecords(
    advising,
    searchQuery("DEMO-REQ-WALLET-PAID")
  );

  assert.equal(normalResponse.status, 403);
  assert.equal(normalResponse.body.error.code, "FORBIDDEN");
  assert.equal(advisingResponse.status, 403);
  assert.equal(advisingResponse.body.error.code, "FORBIDDEN");
});

test("an advisor cannot search financial records", async () => {
  const advisor = await createUser({ role: "advisor" });
  const response = await requestRecords(advisor, searchQuery("64-12345"));

  assert.equal(response.status, 403);
  assert.equal(response.body.error.code, "FORBIDDEN");
});

test("searching does not modify financial records or wallets", async () => {
  const coordinator = await createUser({ role: "coordinator" });
  await seedSharedDemoRecords();
  const student = await User.findOne({ studentId: "64-12345" });
  await WalletTransaction.create({
    student: student._id,
    type: "credit",
    amount: 500,
    description: "Opening balance",
    balanceAfter: 500,
  });

  const beforeRecords = storedSnapshot(
    await ExtraHoursFinancialRecord.find().lean()
  );
  const beforeBalances = storedSnapshot(
    await User.find().select("studentId walletBalance").lean()
  );
  const beforeTransactions = storedSnapshot(
    await WalletTransaction.find().lean()
  );

  const response = await requestRecords(
    coordinator,
    searchQuery("DEMO-TXN-WALLET-001")
  );

  assert.equal(response.status, 200);
  assert.equal(response.body.records.length, 1);
  assert.equal(response.body.records[0].origin, "demo");
  assert.deepEqual(
    storedSnapshot(await ExtraHoursFinancialRecord.find().lean()),
    beforeRecords
  );
  assert.deepEqual(
    storedSnapshot(await User.find().select("studentId walletBalance").lean()),
    beforeBalances
  );
  assert.deepEqual(
    storedSnapshot(await WalletTransaction.find().lean()),
    beforeTransactions
  );
});

test("a deferred record cannot be stored with a transaction reference", async () => {
  const student = await createUser({
    role: "student",
    studentType: "advising",
    studentId: "64-12345",
  });

  await assert.rejects(() =>
    ExtraHoursFinancialRecord.create({
      student: student._id,
      requestReference: "DEMO-REQ-DEFERRED",
      amount: 1600,
      settlementOption: "deferred",
      transactionReference: "DEMO-TXN-SHOULD-NOT-EXIST",
      occurredAt: new Date("2026-10-01T10:00:00.000Z"),
      status: "deferred",
      origin: "demo",
      demoKey: "demo-req98-invalid",
    })
  );
});
