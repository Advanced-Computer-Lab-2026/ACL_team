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

async function requestRecord(user, id, search = "") {
  const server = buildApp(user).listen(0, "127.0.0.1");
  await once(server, "listening");
  const { port } = server.address();

  try {
    const response = await fetch(
      `http://127.0.0.1:${port}/api/extra-hours/financial-records/${id}${search}`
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

function filterQuery(params) {
  const search = new URLSearchParams();

  for (const [key, value] of Object.entries(params)) {
    if (Array.isArray(value)) {
      for (const item of value) {
        search.append(key, item);
      }
    } else if (value !== undefined) {
      search.append(key, String(value));
    }
  }

  const text = search.toString();
  return text ? `?${text}` : "";
}

async function seedDatedRecords() {
  const ahmed = await createUser({
    role: "student",
    studentType: "advising",
    studentId: "64-12345",
    walletBalance: 900,
  });
  ahmed.fullName = "Ahmed Ali";
  await ahmed.save();
  const mariam = await createUser({
    role: "student",
    studentType: "advising",
    studentId: "64-12346",
    walletBalance: 400,
  });

  await createRecord(ahmed, {
    requestReference: "EDGE-BEFORE",
    amount: 100,
    settlementOption: "wallet",
    transactionReference: "TXN-BEFORE",
    occurredAt: new Date("2026-09-30T23:59:59.999Z"),
    status: "cancelled",
    origin: "payment",
  });
  await createRecord(ahmed, {
    requestReference: "EDGE-START",
    amount: 200,
    settlementOption: "gateway",
    transactionReference: "TXN-START",
    occurredAt: new Date("2026-10-01T00:00:00.000Z"),
    status: "paid",
    origin: "demo",
  });
  await createRecord(mariam, {
    requestReference: "EDGE-END",
    amount: 300,
    settlementOption: "deferred",
    deferredChargeReference: "CHG-END",
    occurredAt: new Date("2026-10-01T23:59:59.999Z"),
    status: "failed",
    origin: "payment",
  });
  await createRecord(ahmed, {
    requestReference: "EDGE-NEXT",
    amount: 400,
    settlementOption: "wallet",
    transactionReference: "TXN-NEXT",
    occurredAt: new Date("2026-10-02T00:00:00.000Z"),
    status: "refunded",
    origin: "payment",
  });
  await createRecord(ahmed, {
    requestReference: "EDGE-LATER",
    amount: 500,
    settlementOption: "deferred",
    deferredChargeReference: "CHG-LATER",
    occurredAt: new Date("2026-10-03T15:00:00.000Z"),
    status: "deferred",
    origin: "payment",
  });

  return { ahmed, mariam };
}

test("from includes the start of that UTC day and excludes the day before", async () => {
  const coordinator = await createUser({ role: "coordinator" });
  await seedDatedRecords();

  const response = await requestRecords(
    coordinator,
    filterQuery({ from: "2026-10-01" })
  );

  assert.equal(response.status, 200);
  assert.deepEqual(
    response.body.records.map((record) => record.requestReference),
    ["EDGE-LATER", "EDGE-NEXT", "EDGE-END", "EDGE-START"]
  );
});

test("to includes the entire UTC day and excludes the next day", async () => {
  const coordinator = await createUser({ role: "coordinator" });
  await seedDatedRecords();

  const response = await requestRecords(
    coordinator,
    filterQuery({ to: "2026-10-01" })
  );

  assert.equal(response.status, 200);
  assert.deepEqual(
    response.body.records.map((record) => record.requestReference),
    ["EDGE-END", "EDGE-START", "EDGE-BEFORE"]
  );
});

test("the same from and to date returns that calendar day only", async () => {
  const coordinator = await createUser({ role: "coordinator" });
  await seedDatedRecords();

  const response = await requestRecords(
    coordinator,
    filterQuery({ from: "2026-10-01", to: "2026-10-01" })
  );

  assert.equal(response.status, 200);
  assert.deepEqual(
    response.body.records.map((record) => record.requestReference),
    ["EDGE-END", "EDGE-START"]
  );
  assert.equal(response.body.records[1].origin, "demo");
});

test("an open-ended to date keeps every record on or before that day", async () => {
  const coordinator = await createUser({ role: "coordinator" });
  await seedDatedRecords();

  const response = await requestRecords(
    coordinator,
    filterQuery({ to: "2026-09-30" })
  );

  assert.equal(response.status, 200);
  assert.deepEqual(
    response.body.records.map((record) => record.requestReference),
    ["EDGE-BEFORE"]
  );
});

test("whitespace around a date is ignored and a blank date is omitted", async () => {
  const coordinator = await createUser({ role: "coordinator" });
  await seedDatedRecords();

  const response = await requestRecords(
    coordinator,
    filterQuery({ from: " 2026-10-02 ", to: " " })
  );

  assert.equal(response.status, 200);
  assert.deepEqual(
    response.body.records.map((record) => record.requestReference),
    ["EDGE-LATER", "EDGE-NEXT"]
  );
});

test("a leap day is accepted and an impossible day is rejected", async () => {
  const coordinator = await createUser({ role: "coordinator" });
  await seedDatedRecords();

  const leap = await requestRecords(
    coordinator,
    filterQuery({ from: "2024-02-29", to: "2024-02-29" })
  );
  assert.equal(leap.status, 200);
  assert.deepEqual(leap.body.records, []);

  const impossible = await requestRecords(
    coordinator,
    filterQuery({ from: "2026-02-29" })
  );
  assert.equal(impossible.status, 400);
  assert.equal(impossible.body.error.code, "VALIDATION_ERROR");
  assert.equal(impossible.body.records, undefined);
});

test("invalid, reversed and repeated dates do not return a record list", async () => {
  const coordinator = await createUser({ role: "coordinator" });
  await seedDatedRecords();
  const before = storedSnapshot(await ExtraHoursFinancialRecord.find().lean());

  const cases = [
    filterQuery({ from: "2026-10-1" }),
    filterQuery({ to: "01-10-2026" }),
    filterQuery({ from: "2026-10-01T00:00:00.000Z" }),
    filterQuery({ from: "2026-02-31" }),
    filterQuery({ from: "2026-10-02", to: "2026-10-01" }),
    filterQuery({ from: ["2026-10-01", "2026-10-02"] }),
  ];

  for (const query of cases) {
    const response = await requestRecords(coordinator, query);
    assert.equal(response.status, 400);
    assert.equal(response.body.error.code, "VALIDATION_ERROR");
    assert.equal(response.body.records, undefined);
  }

  assert.deepEqual(
    storedSnapshot(await ExtraHoursFinancialRecord.find().lean()),
    before
  );
});

test("each settlement option returns only its own records", async () => {
  const coordinator = await createUser({ role: "coordinator" });
  await seedDatedRecords();

  for (const [settlementOption, reference] of [
    ["wallet", "EDGE-NEXT"],
    ["gateway", "EDGE-START"],
    ["deferred", "EDGE-LATER"],
  ]) {
    const response = await requestRecords(
      coordinator,
      filterQuery({ settlementOption, from: "2026-10-01" })
    );
    assert.equal(response.status, 200);
    assert.ok(
      response.body.records.every(
        (record) => record.settlementOption === settlementOption
      )
    );
    assert.ok(
      response.body.records.some((record) => record.requestReference === reference)
    );
  }
});

test("each status returns only its own records", async () => {
  const coordinator = await createUser({ role: "coordinator" });
  await seedDatedRecords();

  for (const status of ["paid", "deferred", "failed", "cancelled", "refunded"]) {
    const response = await requestRecords(coordinator, filterQuery({ status }));
    assert.equal(response.status, 200);
    assert.ok(response.body.records.length > 0);
    assert.ok(response.body.records.every((record) => record.status === status));
  }
});

test("search and filters must all match", async () => {
  const coordinator = await createUser({ role: "coordinator" });
  await seedDatedRecords();

  const match = await requestRecords(
    coordinator,
    filterQuery({
      q: "TXN-START",
      from: "2026-10-01",
      to: "2026-10-01",
      settlementOption: "gateway",
      status: "paid",
    })
  );
  assert.equal(match.status, 200);
  assert.deepEqual(
    match.body.records.map((record) => record.requestReference),
    ["EDGE-START"]
  );
  assert.equal(match.body.records[0].origin, "demo");

  const wrongStatus = await requestRecords(
    coordinator,
    filterQuery({
      q: "TXN-START",
      from: "2026-10-01",
      to: "2026-10-01",
      settlementOption: "gateway",
      status: "failed",
    })
  );
  assert.equal(wrongStatus.status, 200);
  assert.deepEqual(wrongStatus.body, { records: [] });

  const byStudent = await requestRecords(
    coordinator,
    filterQuery({ q: "64-12345", from: "2026-10-02", status: "refunded" })
  );
  assert.deepEqual(
    byStudent.body.records.map((record) => record.requestReference),
    ["EDGE-NEXT"]
  );
});

test("a filter that matches nothing returns an empty list", async () => {
  const coordinator = await createUser({ role: "coordinator" });
  await seedDatedRecords();

  const response = await requestRecords(
    coordinator,
    filterQuery({ from: "2020-01-01", to: "2020-01-01", status: "paid" })
  );

  assert.equal(response.status, 200);
  assert.deepEqual(response.body, { records: [] });
});

test("unsupported or repeated filter values are rejected", async () => {
  const coordinator = await createUser({ role: "coordinator" });

  const cases = [
    [filterQuery({ status: "Paid" }), "status"],
    [filterQuery({ settlementOption: "card" }), "settlementOption"],
    [filterQuery({ status: ["paid", "failed"] }), "once"],
    [filterQuery({ settlementOption: ["wallet", "gateway"] }), "once"],
  ];

  for (const [query, fragment] of cases) {
    const response = await requestRecords(coordinator, query);
    assert.equal(response.status, 400);
    assert.match(response.body.error.message, new RegExp(fragment, "i"));
    assert.equal(response.body.records, undefined);
  }
});

test("a trimmed settlement option is accepted", async () => {
  const coordinator = await createUser({ role: "coordinator" });
  await seedDatedRecords();

  const response = await requestRecords(
    coordinator,
    filterQuery({ settlementOption: " wallet " })
  );

  assert.equal(response.status, 200);
  assert.ok(
    response.body.records.every((record) => record.settlementOption === "wallet")
  );
});

test("students and advisors cannot filter financial records", async () => {
  const student = await createUser({
    role: "student",
    studentType: "advising",
    studentId: "64-12345",
  });
  const advisor = await createUser({ role: "advisor" });

  const studentResponse = await requestRecords(student, filterQuery({ status: "paid" }));
  const advisorResponse = await requestRecords(advisor, filterQuery({ from: "2026-10-01" }));

  assert.equal(studentResponse.status, 403);
  assert.equal(advisorResponse.status, 403);
});

test("an administrator can filter the same records", async () => {
  const administrator = await createUser({ role: "administrator" });
  await seedDatedRecords();

  const response = await requestRecords(
    administrator,
    filterQuery({ status: "deferred" })
  );

  assert.equal(response.status, 200);
  assert.deepEqual(
    response.body.records.map((record) => record.requestReference),
    ["EDGE-LATER"]
  );
});

test("filtering does not modify financial records or wallets", async () => {
  const coordinator = await createUser({ role: "coordinator" });
  await seedDatedRecords();
  await WalletTransaction.create({
    student: (await User.findOne({ studentId: "64-12345" }))._id,
    type: "credit",
    amount: 900,
    description: "Opening balance",
    balanceAfter: 900,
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
    filterQuery({
      q: "64-12345",
      from: "2026-10-01",
      to: "2026-10-02",
      settlementOption: "wallet",
      status: "refunded",
    })
  );

  assert.equal(response.status, 200);
  assert.equal(response.body.records[0].origin, "payment");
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

test("a coordinator can view one demo record, including its installment label", async () => {
  const coordinator = await createUser({ role: "coordinator" });
  await seedSharedDemoRecords();
  const stored = await ExtraHoursFinancialRecord.findOne({
    requestReference: "DEMO-REQ-DEFERRED",
  }).lean();

  const response = await requestRecord(
    coordinator,
    stored._id.toString(),
    "?q=64-12345&status=paid&settlementOption=wallet"
  );

  assert.equal(response.status, 200);
  assert.equal(response.cacheControl, "no-store");
  assert.equal(response.body.record.id, stored._id.toString());
  assert.equal(response.body.record.origin, "demo");
  assert.equal(response.body.record.installmentLabel, "Next university installment");
  assert.equal(response.body.record.requestReference, "DEMO-REQ-DEFERRED");
  assert.equal(response.body.record.amount, 1600);
  assert.equal(response.body.record.settlementOption, "deferred");
  assert.equal(response.body.record.reference, "DEMO-CHG-DEFERRED-001");
  assert.equal(response.body.record.referenceKind, "deferredCharge");
  assert.equal(response.body.record.deferredChargeReference, "DEMO-CHG-DEFERRED-001");
  assert.equal(response.body.record.transactionReference, null);
  assert.equal(response.body.record.status, "deferred");
  assert.equal(response.body.record.date, "2026-10-01T10:00:00.000Z");
  assert.equal(response.body.record.student.studentId, "64-12347");
  assert.equal(response.body.record.student.fullName, "Student 64-12347");
  assert.equal(Object.hasOwn(response.body.record, "demoKey"), false);
  assert.equal(JSON.stringify(response.body).includes(stored.demoKey), false);
  assert.equal(await ExtraHoursFinancialRecord.findById(stored._id).lean().then((row) => row.demoKey), stored.demoKey);
});

test("an administrator can view one demo record that has no installment label", async () => {
  const administrator = await createUser({ role: "administrator" });
  await seedSharedDemoRecords();
  const stored = await ExtraHoursFinancialRecord.findOne({
    requestReference: "DEMO-REQ-WALLET-PAID",
  }).lean();

  const response = await requestRecord(administrator, stored._id.toString());

  assert.equal(response.status, 200);
  assert.equal(response.body.record.origin, "demo");
  assert.equal(response.body.record.requestReference, "DEMO-REQ-WALLET-PAID");
  assert.equal(response.body.record.reference, "DEMO-TXN-WALLET-001");
  assert.equal(response.body.record.referenceKind, "transaction");
  assert.equal(response.body.record.student.studentId, "64-12345");
  assert.equal(response.body.record.status, "paid");
  assert.equal(Object.hasOwn(response.body.record, "installmentLabel"), false);
  assert.equal(Object.hasOwn(response.body.record, "demoKey"), false);
  assert.equal(JSON.stringify(response.body).includes(stored.demoKey), false);
});

test("students and advisors cannot view one financial record", async () => {
  const recordOwner = await createUser({
    role: "student",
    studentType: "advising",
    studentId: "64-12345",
  });
  const stored = await createRecord(recordOwner, {
    requestReference: "REQ-101",
    amount: 500,
    settlementOption: "wallet",
    transactionReference: "TXN-101",
    occurredAt: new Date("2026-10-02T10:00:00.000Z"),
    status: "paid",
    origin: "payment",
  });
  const id = stored._id.toString();
  const normalStudent = await createUser({ role: "student", studentType: "normal" });
  const advisor = await createUser({ role: "advisor" });

  const advising = await requestRecord(recordOwner, id);
  const normal = await requestRecord(normalStudent, id);
  const staff = await requestRecord(advisor, id);

  assert.equal(advising.status, 403);
  assert.equal(advising.body.error.code, "FORBIDDEN");
  assert.equal(normal.status, 403);
  assert.equal(normal.body.error.code, "FORBIDDEN");
  assert.equal(staff.status, 403);
  assert.equal(staff.body.error.code, "FORBIDDEN");
});

test("an unauthenticated caller cannot view one financial record", async () => {
  const response = await requestRecord(undefined, new mongoose.Types.ObjectId().toString());

  assert.equal(response.status, 401);
  assert.equal(response.body.error.code, "UNAUTHENTICATED");
  assert.equal(response.cacheControl, "no-store");
});

test("a missing or malformed financial record id returns 404", async () => {
  const coordinator = await createUser({ role: "coordinator" });
  const missing = await requestRecord(coordinator, new mongoose.Types.ObjectId().toString());
  const malformed = await requestRecord(coordinator, "not-an-id");
  const shortId = await requestRecord(coordinator, "123");

  assert.equal(missing.status, 404);
  assert.equal(missing.body.error.code, "FINANCIAL_RECORD_NOT_FOUND");
  assert.equal(malformed.status, 404);
  assert.equal(malformed.body.error.code, "FINANCIAL_RECORD_NOT_FOUND");
  assert.equal(shortId.status, 404);
  assert.equal(shortId.body.error.code, "FINANCIAL_RECORD_NOT_FOUND");
});

test("viewing one record does not modify financial records or wallets", async () => {
  const coordinator = await createUser({ role: "coordinator" });
  const student = await createUser({
    role: "student",
    studentType: "advising",
    studentId: "64-12345",
    walletBalance: 500,
  });
  const stored = await createRecord(student, {
    requestReference: "REQ-READONLY",
    amount: 800,
    settlementOption: "wallet",
    transactionReference: "TXN-READONLY",
    occurredAt: new Date("2026-10-03T10:00:00.000Z"),
    status: "paid",
    origin: "demo",
  });
  await ExtraHoursFinancialRecord.updateOne(
    { _id: stored._id },
    { demoKey: "demo-req101-readonly" }
  );
  await WalletTransaction.create({
    student: student._id,
    type: "credit",
    amount: 500,
    description: "Opening balance",
    balanceAfter: 500,
  });

  const beforeRecords = storedSnapshot(await ExtraHoursFinancialRecord.find().lean());
  const beforeBalances = storedSnapshot(
    await User.find().select("studentId walletBalance").lean()
  );
  const beforeTransactions = storedSnapshot(await WalletTransaction.find().lean());

  const response = await requestRecord(coordinator, stored._id.toString());

  assert.equal(response.status, 200);
  assert.equal(response.body.record.origin, "demo");
  assert.equal(Object.hasOwn(response.body.record, "demoKey"), false);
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
