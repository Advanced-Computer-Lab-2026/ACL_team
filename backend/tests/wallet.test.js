import { after, afterEach, before, beforeEach, test } from "node:test";
import assert from "node:assert/strict";
import { once } from "node:events";
import express from "express";
import mongoose from "mongoose";
import { MongoMemoryServer } from "mongodb-memory-server";

import User from "../models/User.js";
import WalletTransaction from "../models/WalletTransaction.js";
import walletRoutes from "../routes/walletRoutes.js";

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

  app.use("/api/me/wallet", walletRoutes);
  return app;
}

async function requestWallet(user) {
  const server = buildApp(user).listen(0, "127.0.0.1");
  await once(server, "listening");
  const { port } = server.address();

  try {
    const response = await fetch(`http://127.0.0.1:${port}/api/me/wallet`);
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

async function createUser({ role, studentType, walletBalance }) {
  sequence += 1;
  const email = `${role}-${sequence}@guc.edu.eg`;
  const fields = {
    fullName: "Test User",
    email,
    password: "test-password",
    role,
  };

  if (role === "student") {
    fields.studentType = studentType;
    fields.studentId = `80-${String(sequence).padStart(5, "0")}`;
  }

  if (walletBalance !== undefined) {
    fields.walletBalance = walletBalance;
  }

  return User.create(fields);
}

async function createTransaction(student, fields) {
  return WalletTransaction.create({
    student: student._id,
    type: fields.type,
    amount: fields.amount,
    description: fields.description,
    balanceAfter: fields.balanceAfter,
    createdAt: fields.createdAt,
    relatedType: fields.relatedType,
    relatedId: fields.relatedId,
  });
}

function transactionSnapshot(documents) {
  return documents
    .map((document) => ({
      id: String(document._id),
      student: String(document.student),
      type: document.type,
      amount: document.amount,
      description: document.description,
      balanceAfter: document.balanceAfter,
      relatedType: document.relatedType ?? null,
      relatedId: document.relatedId == null ? null : String(document.relatedId),
      createdAt: new Date(document.createdAt).toISOString(),
      updatedAt: new Date(document.updatedAt).toISOString(),
    }))
    .sort((left, right) => left.id.localeCompare(right.id));
}

test("an unauthenticated caller is rejected", async () => {
  const response = await requestWallet(undefined);

  assert.equal(response.status, 401);
  assert.equal(response.body.code, "UNAUTHENTICATED");
  assert.equal(response.cacheControl, "no-store");
});

test("a normal student is forbidden", async () => {
  const student = await createUser({ role: "student", studentType: "normal" });
  const response = await requestWallet(student);

  assert.equal(response.status, 403);
  assert.equal(response.body.code, "FORBIDDEN");
});

test("an advisor is forbidden", async () => {
  const advisor = await createUser({ role: "advisor" });
  const response = await requestWallet(advisor);

  assert.equal(response.status, 403);
  assert.equal(response.body.code, "FORBIDDEN");
});

test("a coordinator is forbidden", async () => {
  const coordinator = await createUser({ role: "coordinator" });
  const response = await requestWallet(coordinator);

  assert.equal(response.status, 403);
  assert.equal(response.body.code, "FORBIDDEN");
});

test("an administrator is forbidden", async () => {
  const administrator = await createUser({ role: "administrator" });
  const response = await requestWallet(administrator);

  assert.equal(response.status, 403);
  assert.equal(response.body.code, "FORBIDDEN");
});

test("an advising student receives their stored wallet balance", async () => {
  const student = await createUser({
    role: "student",
    studentType: "advising",
    walletBalance: 1600,
  });
  await createTransaction(student, {
    type: "debit",
    amount: 800,
    description: "Extra-hours payment from wallet",
    balanceAfter: 1600,
    createdAt: new Date("2026-09-25T10:00:00.000Z"),
  });

  const response = await requestWallet(student);

  assert.equal(response.status, 200);
  assert.equal(response.cacheControl, "no-store");
  assert.equal(response.body.balance, 1600);
});

test("a missing walletBalance is returned as 0", async () => {
  const student = await createUser({
    role: "student",
    studentType: "advising",
    walletBalance: 1600,
  });
  await User.collection.updateOne(
    { _id: student._id },
    { $unset: { walletBalance: "" } }
  );
  const stored = await User.collection.findOne({ _id: student._id });
  assert.equal(Object.hasOwn(stored, "walletBalance"), false);

  const response = await requestWallet(student);

  assert.equal(response.status, 200);
  assert.equal(response.body.balance, 0);
});

test("an advising student receives only their own transactions", async () => {
  const owner = await createUser({
    role: "student",
    studentType: "advising",
    walletBalance: 1600,
  });
  const other = await createUser({
    role: "student",
    studentType: "advising",
    walletBalance: 500,
  });
  const own = await createTransaction(owner, {
    type: "debit",
    amount: 800,
    description: "Own payment",
    balanceAfter: 1600,
    createdAt: new Date("2026-09-25T10:00:00.000Z"),
  });
  await createTransaction(other, {
    type: "credit",
    amount: 500,
    description: "Someone else's refund",
    balanceAfter: 500,
    createdAt: new Date("2026-09-26T10:00:00.000Z"),
  });

  const response = await requestWallet(owner);

  assert.equal(response.status, 200);
  assert.deepEqual(
    response.body.transactions.map((transaction) => transaction.id),
    [String(own._id)]
  );
  assert.equal(response.body.transactions[0].description, "Own payment");
});

test("transactions are returned newest first", async () => {
  const student = await createUser({
    role: "student",
    studentType: "advising",
    walletBalance: 1600,
  });
  const older = await createTransaction(student, {
    type: "credit",
    amount: 2400,
    description: "Refund of cancelled extra-hours payment",
    balanceAfter: 2400,
    createdAt: new Date("2026-09-10T10:00:00.000Z"),
  });
  const newer = await createTransaction(student, {
    type: "debit",
    amount: 800,
    description: "Extra-hours payment from wallet",
    balanceAfter: 1600,
    createdAt: new Date("2026-09-25T10:00:00.000Z"),
  });

  const response = await requestWallet(student);

  assert.deepEqual(
    response.body.transactions.map((transaction) => transaction.id),
    [String(newer._id), String(older._id)]
  );
});

test("an empty history returns an empty transaction list", async () => {
  const student = await createUser({
    role: "student",
    studentType: "advising",
    walletBalance: 0,
  });

  const response = await requestWallet(student);

  assert.equal(response.status, 200);
  assert.equal(response.body.balance, 0);
  assert.deepEqual(response.body.transactions, []);
});

test("amount, type, description, balanceAfter and date are returned as stored", async () => {
  const student = await createUser({
    role: "student",
    studentType: "advising",
    walletBalance: 1600,
  });
  await createTransaction(student, {
    type: "credit",
    amount: 2400,
    description: "Refund of cancelled extra-hours payment",
    balanceAfter: 2400,
    createdAt: new Date("2026-09-10T10:00:00.000Z"),
  });
  await createTransaction(student, {
    type: "debit",
    amount: 800,
    description: "Extra-hours payment from wallet",
    balanceAfter: 1600,
    createdAt: new Date("2026-09-25T10:00:00.000Z"),
  });

  const response = await requestWallet(student);
  const [debit, credit] = response.body.transactions;

  assert.equal(debit.type, "debit");
  assert.equal(debit.amount, 800);
  assert.equal(debit.description, "Extra-hours payment from wallet");
  assert.equal(debit.balanceAfter, 1600);
  assert.equal(debit.date, "2026-09-25T10:00:00.000Z");

  assert.equal(credit.type, "credit");
  assert.equal(credit.amount, 2400);
  assert.equal(credit.description, "Refund of cancelled extra-hours payment");
  assert.equal(credit.balanceAfter, 2400);
  assert.equal(credit.date, "2026-09-10T10:00:00.000Z");
});

test("relatedType and relatedId are returned when present", async () => {
  const student = await createUser({
    role: "student",
    studentType: "advising",
    walletBalance: 1600,
  });
  const relatedId = new mongoose.Types.ObjectId();
  await createTransaction(student, {
    type: "debit",
    amount: 800,
    description: "Extra-hours payment from wallet",
    balanceAfter: 1600,
    createdAt: new Date("2026-09-25T10:00:00.000Z"),
    relatedType: "extraHoursRequest",
    relatedId,
  });

  const response = await requestWallet(student);

  assert.equal(response.body.transactions[0].relatedType, "extraHoursRequest");
  assert.equal(response.body.transactions[0].relatedId, String(relatedId));
});

test("missing related fields are returned as null", async () => {
  const student = await createUser({
    role: "student",
    studentType: "advising",
    walletBalance: 2400,
  });
  await createTransaction(student, {
    type: "credit",
    amount: 2400,
    description: "Refund of cancelled extra-hours payment",
    balanceAfter: 2400,
    createdAt: new Date("2026-09-10T10:00:00.000Z"),
  });

  const response = await requestWallet(student);

  assert.equal(response.body.transactions[0].relatedType, null);
  assert.equal(response.body.transactions[0].relatedId, null);
});

test("GET does not change walletBalance", async () => {
  const student = await createUser({
    role: "student",
    studentType: "advising",
    walletBalance: 1600,
  });
  const before = await User.findById(student._id).lean();

  const response = await requestWallet(student);
  const after = await User.findById(student._id).lean();

  assert.equal(response.status, 200);
  assert.equal(after.walletBalance, 1600);
  assert.equal(before.walletBalance, after.walletBalance);
  assert.equal(
    new Date(before.updatedAt).toISOString(),
    new Date(after.updatedAt).toISOString()
  );
});

test("GET does not create, update or delete wallet transactions", async () => {
  const student = await createUser({
    role: "student",
    studentType: "advising",
    walletBalance: 1600,
  });
  await createTransaction(student, {
    type: "credit",
    amount: 2400,
    description: "Refund of cancelled extra-hours payment",
    balanceAfter: 2400,
    createdAt: new Date("2026-09-10T10:00:00.000Z"),
  });
  await createTransaction(student, {
    type: "debit",
    amount: 800,
    description: "Extra-hours payment from wallet",
    balanceAfter: 1600,
    createdAt: new Date("2026-09-25T10:00:00.000Z"),
  });

  const before = transactionSnapshot(await WalletTransaction.find().lean());
  const response = await requestWallet(student);
  const after = transactionSnapshot(await WalletTransaction.find().lean());

  assert.equal(response.status, 200);
  assert.equal(after.length, 2);
  assert.deepEqual(after, before);
});
