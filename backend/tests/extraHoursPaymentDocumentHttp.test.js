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
import {
  resetPaymobTestOverrides,
  setPaymobTestOverrides,
} from "../services/paymobAdapter.js";

let memoryServer;
let sequence = 0;
let savedDevEmail;
let savedNodeEnv;

const WALLET_PAID_AT = "2026-09-05T10:00:00.000Z";
const GATEWAY_PAID_AT = "2026-09-20T14:30:00.000Z";
const CONFIRMED_AT = "2026-10-01T10:00:00.000Z";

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
  resetPaymobTestOverrides();
});

afterEach(async () => {
  resetPaymobTestOverrides();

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

async function requestDocument(user, recordId, search = "") {
  const server = buildApp(user).listen(0, "127.0.0.1");
  await once(server, "listening");
  const { port } = server.address();

  try {
    const response = await fetch(
      `http://127.0.0.1:${port}/api/me/extra-hours/financial-records/${recordId}${search}`
    );
    const payload = await response.json();
    return {
      status: response.status,
      cacheControl: response.headers.get("cache-control"),
      body: payload,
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
    installmentLabel: fields.installmentLabel,
    occurredAt: fields.occurredAt,
    status: fields.status,
    origin: fields.origin ?? "payment",
    demoKey: fields.demoKey,
  });
}

function storedSnapshot(documents) {
  return documents.map((document) => JSON.stringify(document)).sort();
}

async function databaseSnapshot() {
  return {
    records: storedSnapshot(await ExtraHoursFinancialRecord.find().lean()),
    transactions: storedSnapshot(await WalletTransaction.find().lean()),
    balances: storedSnapshot(
      await User.find().select("walletBalance").lean()
    ),
  };
}

test("the owner receives a wallet payment receipt", async () => {
  const student = await createUser({
    role: "student",
    studentType: "advising",
    walletBalance: 1600,
  });
  const record = await createRecord(student, {
    requestReference: "req-wallet-100",
    amount: 800,
    settlementOption: "wallet",
    transactionReference: "debit-100",
    occurredAt: new Date(WALLET_PAID_AT),
    status: "paid",
  });

  const response = await requestDocument(student, record._id);

  assert.equal(response.status, 200);
  assert.equal(response.cacheControl, "no-store");
  assert.deepEqual(response.body, {
    document: {
      documentType: "paymentReceipt",
      title: "Payment Receipt",
      status: "Paid",
      paymentMethod: "Wallet",
      amount: 800,
      transactionReference: "debit-100",
      paymentDate: WALLET_PAID_AT,
      requestReference: "req-wallet-100",
    },
  });
});

test("the owner receives a gateway payment receipt", async () => {
  const student = await createUser({
    role: "student",
    studentType: "advising",
  });
  const record = await createRecord(student, {
    requestReference: "req-gateway-200",
    amount: 2400,
    settlementOption: "gateway",
    transactionReference: "paymob-txn-555",
    occurredAt: new Date(GATEWAY_PAID_AT),
    status: "paid",
  });

  const response = await requestDocument(student, record._id);

  assert.equal(response.status, 200);
  assert.equal(response.cacheControl, "no-store");
  assert.deepEqual(response.body.document, {
    documentType: "paymentReceipt",
    title: "Payment Receipt",
    status: "Paid",
    paymentMethod: "Payment Gateway",
    amount: 2400,
    transactionReference: "paymob-txn-555",
    paymentDate: GATEWAY_PAID_AT,
    requestReference: "req-gateway-200",
  });
  assert.equal(response.body.record, undefined);
});

test("the owner receives a deferred-payment confirmation", async () => {
  const student = await createUser({
    role: "student",
    studentType: "advising",
  });
  const record = await createRecord(student, {
    requestReference: "req-deferred-300",
    amount: 1600,
    settlementOption: "deferred",
    deferredChargeReference: "CHG-deferred-300",
    installmentLabel: "Next university installment",
    occurredAt: new Date(CONFIRMED_AT),
    status: "deferred",
  });

  const response = await requestDocument(student, record._id);

  assert.equal(response.status, 200);
  assert.equal(response.cacheControl, "no-store");
  assert.deepEqual(response.body.document, {
    documentType: "deferredPaymentConfirmation",
    title: "Deferred-Payment Confirmation",
    status: "Payment Outstanding",
    installment: "Next university installment",
    amountDue: 1600,
    confirmationDate: CONFIRMED_AT,
    deferredChargeReference: "CHG-deferred-300",
    requestReference: "req-deferred-300",
    notice: "Payment has not yet been collected.",
  });
  assert.equal(response.body.document.paymentMethod, undefined);
  assert.equal(response.body.document.transactionReference, undefined);
});

test("another advising student, an unknown id, and an invalid id are not found", async () => {
  const owner = await createUser({
    role: "student",
    studentType: "advising",
    studentId: "64-12345",
  });
  const other = await createUser({
    role: "student",
    studentType: "advising",
    studentId: "64-12346",
  });
  const record = await createRecord(owner, {
    requestReference: "req-wallet-100",
    amount: 800,
    settlementOption: "wallet",
    transactionReference: "debit-100",
    occurredAt: new Date(WALLET_PAID_AT),
    status: "paid",
  });

  const hidden = await requestDocument(other, record._id);
  const missing = await requestDocument(owner, new mongoose.Types.ObjectId());
  const invalid = await requestDocument(owner, "not-a-record-id");

  assert.equal(hidden.status, 404);
  assert.equal(hidden.cacheControl, "no-store");
  assert.deepEqual(hidden.body, missing.body);
  assert.deepEqual(invalid.body, missing.body);
  assert.deepEqual(missing.body, {
    error: {
      code: "FINANCIAL_RECORD_NOT_FOUND",
      message: "That extra-hours financial record was not found.",
    },
  });
  assert.equal(hidden.body.document, undefined);
});

test("a normal student and staff are denied", async () => {
  const owner = await createUser({
    role: "student",
    studentType: "advising",
  });
  const record = await createRecord(owner, {
    requestReference: "req-wallet-100",
    amount: 800,
    settlementOption: "wallet",
    transactionReference: "debit-100",
    occurredAt: new Date(WALLET_PAID_AT),
    status: "paid",
  });
  const callers = [
    await createUser({ role: "student", studentType: "normal" }),
    await createUser({ role: "advisor" }),
    await createUser({ role: "coordinator" }),
    await createUser({ role: "administrator" }),
  ];

  for (const caller of callers) {
    const response = await requestDocument(caller, record._id);
    assert.equal(response.status, 403);
    assert.equal(response.cacheControl, "no-store");
    assert.equal(response.body.error.code, "FORBIDDEN");
    assert.equal(response.body.document, undefined);
  }

  const anonymous = await requestDocument(undefined, record._id);
  assert.equal(anonymous.status, 401);
  assert.equal(anonymous.cacheControl, "no-store");
  assert.equal(anonymous.body.error.code, "UNAUTHENTICATED");
});

test("a client-supplied student id does not choose the record", async () => {
  const owner = await createUser({
    role: "student",
    studentType: "advising",
    studentId: "64-12345",
  });
  const other = await createUser({
    role: "student",
    studentType: "advising",
    studentId: "64-12346",
  });
  const owned = await createRecord(owner, {
    requestReference: "req-wallet-owner",
    amount: 800,
    settlementOption: "wallet",
    transactionReference: "debit-owner",
    occurredAt: new Date(WALLET_PAID_AT),
    status: "paid",
  });
  const foreign = await createRecord(other, {
    requestReference: "req-gateway-foreign",
    amount: 2400,
    settlementOption: "gateway",
    transactionReference: "paymob-txn-foreign",
    occurredAt: new Date(GATEWAY_PAID_AT),
    status: "paid",
  });

  const ownDocument = await requestDocument(
    owner,
    owned._id,
    `?studentId=${other.studentId}&studentId=${other._id}`
  );
  const foreignDocument = await requestDocument(
    owner,
    foreign._id,
    `?studentId=${owner.studentId}&studentId=${owner._id}`
  );

  assert.equal(ownDocument.status, 200);
  assert.equal(ownDocument.body.document.requestReference, "req-wallet-owner");
  assert.equal(ownDocument.body.document.transactionReference, "debit-owner");
  assert.equal(foreignDocument.status, 404);
  assert.equal(foreignDocument.body.error.code, "FINANCIAL_RECORD_NOT_FOUND");
  assert.equal(foreignDocument.body.document, undefined);
});

test("demo, failed, refunded, and incomplete records are rejected", async () => {
  const student = await createUser({
    role: "student",
    studentType: "advising",
  });
  const demo = await createRecord(student, {
    requestReference: "DEMO-REQ-WALLET-PAID",
    amount: 800,
    settlementOption: "wallet",
    transactionReference: "DEMO-TXN-WALLET-001",
    occurredAt: new Date(WALLET_PAID_AT),
    status: "paid",
    origin: "demo",
    demoKey: "demo-req98-paid-wallet",
  });
  const failed = await createRecord(student, {
    requestReference: "req-gateway-failed",
    amount: 1000,
    settlementOption: "gateway",
    transactionReference: "txn-failed",
    occurredAt: new Date("2026-10-08T10:00:00.000Z"),
    status: "failed",
  });
  const refunded = await createRecord(student, {
    requestReference: "req-wallet-refunded",
    amount: 800,
    settlementOption: "wallet",
    transactionReference: "txn-refunded",
    occurredAt: new Date("2026-10-12T10:00:00.000Z"),
    status: "refunded",
  });
  const incomplete = await createRecord(student, {
    requestReference: "req-deferred-incomplete",
    amount: 1600,
    settlementOption: "deferred",
    deferredChargeReference: "CHG-incomplete",
    occurredAt: new Date(CONFIRMED_AT),
    status: "deferred",
  });

  const cases = [
    [demo, "INELIGIBLE_RECORD"],
    [failed, "INELIGIBLE_RECORD"],
    [refunded, "INELIGIBLE_RECORD"],
    [incomplete, "INCOMPLETE_RECORD"],
  ];

  for (const [record, code] of cases) {
    const response = await requestDocument(student, record._id);
    assert.equal(response.status, 409);
    assert.equal(response.cacheControl, "no-store");
    assert.equal(response.body.error.code, code);
    assert.equal(typeof response.body.error.message, "string");
    assert.equal(response.body.error.message.length > 0, true);
    assert.equal(response.body.error.stack, undefined);
    assert.equal(response.body.document, undefined);
    assert.equal(response.body.record, undefined);
  }
});

test("reading a document does not change records, balances, or transactions and does not call Paymob", async () => {
  const student = await createUser({
    role: "student",
    studentType: "advising",
    walletBalance: 1600,
  });
  const record = await createRecord(student, {
    requestReference: "req-wallet-100",
    amount: 800,
    settlementOption: "wallet",
    transactionReference: "debit-100",
    occurredAt: new Date(WALLET_PAID_AT),
    status: "paid",
  });
  const demo = await createRecord(student, {
    requestReference: "DEMO-REQ-WALLET-PAID",
    amount: 800,
    settlementOption: "wallet",
    transactionReference: "DEMO-TXN-WALLET-001",
    occurredAt: new Date(WALLET_PAID_AT),
    status: "paid",
    origin: "demo",
    demoKey: "demo-http-wallet",
  });
  await WalletTransaction.create({
    student: student._id,
    type: "credit",
    amount: 1600,
    description: "Opening balance",
    balanceAfter: 1600,
  });

  const paymobCalls = [];
  setPaymobTestOverrides({
    config: {
      secretKey: "test-secret-key",
      publicKey: "test-public-key",
      hmacSecret: "test-hmac-secret",
      integrationId: 123456,
      notificationUrl: "https://example.test/notify",
      redirectionUrl: "https://example.test/return",
      billingPhone: "+201000000000",
      baseUrl: "https://example.test",
      checkoutBase: "https://checkout.example.test/",
    },
    fetchImpl: async (url) => {
      paymobCalls.push(String(url));
      throw new Error("Paymob was called");
    },
  });

  const before = await databaseSnapshot();
  const receipt = await requestDocument(student, record._id);
  const rejected = await requestDocument(student, demo._id);
  const after = await databaseSnapshot();

  assert.equal(receipt.status, 200);
  assert.equal(rejected.status, 409);
  assert.deepEqual(after, before);
  assert.deepEqual(paymobCalls, []);
});
