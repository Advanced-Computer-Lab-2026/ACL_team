import { after, afterEach, before, beforeEach, describe, test } from "node:test";
import assert from "node:assert/strict";
import crypto from "node:crypto";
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
import paymobCallbackRoutes from "../routes/paymobCallbackRoutes.js";
import { evaluateProcessingAllowance } from "../services/extraHoursActivationService.js";
import {
  resetPaymobTestOverrides,
  setPaymobTestOverrides,
  toPiastres,
  verifyTransactionHmac,
} from "../services/paymobAdapter.js";

const HMAC_SECRET = "test-hmac-secret";
const TEST_CONFIG = {
  secretKey: "test-secret-key",
  publicKey: "test-public-key",
  hmacSecret: HMAC_SECRET,
  integrationId: 123456,
  notificationUrl: "https://example.test/api/payments/paymob/callback",
  redirectionUrl: "https://example.test/my/extra-hours/return",
  billingPhone: "+201000000000",
  baseUrl: "https://accept.paymob.com",
  checkoutBase: "https://eg.checkout.paymob.com/",
};

let replSet;
let sequence = 0;
let paymobCalls = [];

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
  resetPaymobTestOverrides();
  await mongoose.disconnect();
  await replSet?.stop();
});

beforeEach(() => {
  delete process.env.DEV_USER_EMAIL;
  process.env.NODE_ENV = "test";
  paymobCalls = [];
  resetPaymobTestOverrides();
});

afterEach(async () => {
  resetPaymobTestOverrides();
  for (const collection of Object.values(mongoose.connection.collections)) {
    await collection.deleteMany({});
  }
});

function buildApp(user) {
  const app = express();
  app.use(express.json());
  app.use("/api/payments/paymob", paymobCallbackRoutes);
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
    return { status: response.status, body: text ? JSON.parse(text) : null };
  } finally {
    server.close();
    await once(server, "close");
  }
}

function installPaymob(fetchImpl) {
  setPaymobTestOverrides({ config: TEST_CONFIG, fetchImpl });
}

function intentionResponse() {
  return {
    ok: true,
    status: 201,
    json: async () => ({
      id: "intention-1",
      intention_order_id: 99,
      client_secret: "csk_test_secret",
    }),
  };
}

function useSuccessfulPaymob() {
  installPaymob(async (url, options) => {
    paymobCalls.push({ url, options });
    return intentionResponse();
  });
}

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

async function createTerm(season) {
  return AcademicTerm.create({
    academicYear: "2026/2027",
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

async function createRequest(student, advisor, overrides = {}) {
  const hours = overrides.requestedHours ?? 2;
  return ExtraHoursRequest.create({
    student: student._id,
    advisor: advisor._id,
    items: [
      {
        courseCode: "CSEN 701",
        courseName: "CSEN 701",
        hours,
        repeated: false,
        pricePerHour: 800,
        subtotal: hours * 800,
      },
    ],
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

async function readyRequest() {
  const advisor = await createUser({ role: "advisor" });
  const student = await createUser({ role: "student", walletBalance: 2500 });
  const term = await createTerm("Winter");
  const course = await createCourse("CSEN 701", 6);
  const schedule = await createSchedule(student, term);
  const request = await createRequest(student, advisor, { schedule: schedule._id, term: term._id });
  return { advisor, student, term, course, schedule, request };
}

const pay = (user, requestId, body = { method: "gateway" }) =>
  requestJson(user, "POST", `/api/advising/my/extra-hours-requests/${requestId}/payments`, body);

function callbackTransaction(reference, overrides = {}) {
  return {
    amount_cents: 160000,
    created_at: "2026-11-09T12:00:00.000000",
    currency: "EGP",
    error_occured: false,
    has_parent_transaction: false,
    id: 555,
    integration_id: 123456,
    is_3d_secure: true,
    is_auth: false,
    is_capture: false,
    is_refunded: false,
    is_standalone_payment: true,
    is_voided: false,
    order: { id: 99, merchant_order_id: reference },
    owner: 1,
    pending: false,
    source_data: { pan: "2346", sub_type: "MasterCard", type: "card" },
    success: true,
    ...overrides,
  };
}

function sign(transaction) {
  const source = [
    transaction.amount_cents,
    transaction.created_at,
    transaction.currency,
    transaction.error_occured,
    transaction.has_parent_transaction,
    transaction.id,
    transaction.integration_id,
    transaction.is_3d_secure,
    transaction.is_auth,
    transaction.is_capture,
    transaction.is_refunded,
    transaction.is_standalone_payment,
    transaction.is_voided,
    transaction.order.id,
    transaction.owner,
    transaction.pending,
    transaction.source_data.pan,
    transaction.source_data.sub_type,
    transaction.source_data.type,
    transaction.success,
  ]
    .map((value) => (typeof value === "boolean" ? String(value) : String(value)))
    .join("");
  return crypto.createHmac("sha512", HMAC_SECRET).update(source).digest("hex");
}

function sendCallback(transaction, hmac = sign(transaction)) {
  return requestJson(
    undefined,
    "POST",
    `/api/payments/paymob/callback?hmac=${hmac}`,
    { obj: transaction }
  );
}

describe("Paymob amount and HMAC", () => {
  test("converts EGP to piastres on the cent boundary", () => {
    assert.equal(toPiastres(1600), 160000);
    assert.equal(toPiastres(19.99), 1999);
    assert.throws(() => toPiastres(10.005), /cannot be charged/);
  });

  test("verifies the documented transaction HMAC and rejects another signature", () => {
    const transaction = {
      amount_cents: 100,
      created_at: "2020-03-25T18:39:44.719228",
      currency: "EGP",
      error_occured: false,
      has_parent_transaction: false,
      id: 2556706,
      integration_id: 6741,
      is_3d_secure: true,
      is_auth: false,
      is_capture: false,
      is_refunded: false,
      is_standalone_payment: true,
      is_voided: false,
      order: { id: 4778239 },
      owner: 4705,
      pending: false,
      source_data: { pan: "2346", sub_type: "MasterCard", type: "card" },
      success: true,
    };
    const documented =
      "1002020-03-25T18:39:44.719228EGPfalsefalse25567066741truefalsefalsefalsetruefalse47782394705false2346MasterCardcardtrue";
    const hmac = crypto.createHmac("sha512", HMAC_SECRET).update(documented).digest("hex");
    assert.equal(verifyTransactionHmac(transaction, hmac, HMAC_SECRET), true);
    assert.equal(verifyTransactionHmac(transaction, "ab".repeat(64), HMAC_SECRET), false);
    assert.equal(verifyTransactionHmac(transaction, hmac, "other-secret"), false);
  });
});

describe("Paymob extra-hours payment", () => {
  test("creates one intention for the approved amount and hosted checkout", async () => {
    useSuccessfulPaymob();
    const { student, request } = await readyRequest();

    const response = await pay(student, request._id);
    const stored = await ExtraHoursRequest.findById(request._id).lean();
    const sent = JSON.parse(paymobCalls[0].options.body);
    const checkout = new URL(response.body.checkoutUrl);

    assert.equal(response.status, 200);
    assert.equal(paymobCalls.length, 1);
    assert.equal(paymobCalls[0].url, "https://accept.paymob.com/v1/intention/");
    assert.equal(paymobCalls[0].options.headers.Authorization, "Token test-secret-key");
    assert.equal(sent.amount, 160000);
    assert.equal(sent.currency, "EGP");
    assert.deepEqual(sent.payment_methods, [123456]);
    assert.equal(sent.special_reference, stored.gatewayAttempt.reference);
    assert.equal(sent.notification_url, TEST_CONFIG.notificationUrl);
    assert.equal(sent.redirection_url, `${TEST_CONFIG.redirectionUrl}/${request._id}`);
    assert.equal(stored.settlementStatus, "gatewayPending");
    assert.equal(stored.paymentMethod ?? null, null);
    assert.equal(checkout.origin, "https://eg.checkout.paymob.com");
    assert.equal(checkout.searchParams.get("publicKey"), "test-public-key");
    assert.equal(checkout.searchParams.get("clientSecret"), "csk_test_secret");
    assert.equal(stored.gatewayAttempt.clientSecret, undefined);
  });

  test("missing credentials do not reserve a payment or call Paymob", async () => {
    const { student, request } = await readyRequest();
    const calls = [];
    installPaymob(async () => {
      calls.push(1);
      return intentionResponse();
    });
    resetPaymobTestOverrides();

    const response = await pay(student, request._id);
    const stored = await ExtraHoursRequest.findById(request._id).lean();

    assert.equal(response.status, 503);
    assert.equal(response.body.error.code, "GATEWAY_NOT_CONFIGURED");
    assert.equal(calls.length, 0);
    assert.equal(stored.settlementStatus, "choiceConfirmed");
    assert.equal(stored.gatewayAttempt, undefined);
  });

  test("a provider timeout stays pending and does not start another intention", async () => {
    const calls = [];
    installPaymob(async () => {
      calls.push(1);
      const error = new Error("timed out");
      error.name = "TimeoutError";
      throw error;
    });
    const { student, request } = await readyRequest();

    const first = await pay(student, request._id);
    const second = await pay(student, request._id);
    const stored = await ExtraHoursRequest.findById(request._id).lean();

    assert.equal(first.status, 503);
    assert.equal(first.body.error.code, "PAYMENT_UNKNOWN");
    assert.equal(second.status, 409);
    assert.equal(second.body.error.code, "PAYMENT_IN_PROGRESS");
    assert.equal(calls.length, 1);
    assert.equal(stored.settlementStatus, "gatewayPending");
    assert.equal(stored.gatewayAttempt.outcome, "unknown");
  });

  test("a declined intention releases the reservation", async () => {
    let calls = 0;
    installPaymob(async () => {
      calls += 1;
      return { ok: false, status: 400, json: async () => ({}) };
    });
    const { student, request } = await readyRequest();

    const response = await pay(student, request._id);
    const stored = await ExtraHoursRequest.findById(request._id).lean();

    assert.equal(response.status, 502);
    assert.equal(response.body.error.code, "GATEWAY_REJECTED");
    assert.equal(calls, 1);
    assert.equal(stored.settlementStatus, "choiceConfirmed");
    assert.equal(stored.gatewayAttempt, undefined);
  });

  test("a pending gateway attempt blocks wallet payment", async () => {
    useSuccessfulPaymob();
    const { student, request } = await readyRequest();
    await pay(student, request._id);

    const again = await pay(student, request._id);
    const wallet = await pay(student, request._id, { method: "wallet" });

    assert.equal(again.status, 409);
    assert.equal(again.body.error.code, "PAYMENT_IN_PROGRESS");
    assert.equal(wallet.status, 409);
    assert.equal(wallet.body.error.code, "PAYMENT_NOT_AVAILABLE");
    assert.equal(paymobCalls.length, 1);
    assert.equal(await WalletTransaction.countDocuments(), 0);
    assert.equal((await User.findById(student._id).lean()).walletBalance, 2500);
  });

  test("an invalid signature, wrong reference, wrong amount, and wrong currency do not activate", async () => {
    useSuccessfulPaymob();
    const { student, request, course } = await readyRequest();
    await pay(student, request._id);
    const stored = await ExtraHoursRequest.findById(request._id).lean();
    const valid = callbackTransaction(stored.gatewayAttempt.reference);

    const badSignature = await sendCallback(valid, "ab".repeat(64));
    const wrongReference = await sendCallback(callbackTransaction("ehr_other_attempt"));
    const wrongAmount = await sendCallback(
      callbackTransaction(stored.gatewayAttempt.reference, { amount_cents: 1 })
    );
    const wrongCurrency = await sendCallback(
      callbackTransaction(stored.gatewayAttempt.reference, { currency: "USD" })
    );
    const after = await ExtraHoursRequest.findById(request._id).lean();
    const schedule = await StudentSchedule.findById(stored.schedule).lean();

    assert.equal(badSignature.status, 401);
    assert.equal(badSignature.body.error.code, "INVALID_SIGNATURE");
    assert.equal(wrongReference.status, 422);
    assert.equal(wrongReference.body.error.code, "UNCORRELATED_CALLBACK");
    assert.equal(wrongAmount.status, 422);
    assert.equal(wrongCurrency.status, 422);
    assert.equal(after.settlementStatus, "gatewayPending");
    assert.equal(after.paymentMethod ?? null, null);
    assert.deepEqual(schedule.courses.map(String), []);
    assert.equal(await ExtraHoursFinancialRecord.countDocuments({ origin: "payment" }), 0);
    assert.equal(course.creditHours, 6);
  });

  test("a verified payment finalizes once and does not debit the wallet", async () => {
    useSuccessfulPaymob();
    const { student, request } = await readyRequest();
    const demo = await ExtraHoursFinancialRecord.create({
      student: student._id,
      requestReference: "DEMO-REQ-GATEWAY-PAID",
      amount: 10,
      settlementOption: "gateway",
      transactionReference: "demo-tx",
      occurredAt: new Date("2026-01-01"),
      status: "paid",
      origin: "demo",
      demoKey: "demo-gateway",
    });
    await pay(student, request._id);
    const stored = await ExtraHoursRequest.findById(request._id).lean();
    const transaction = callbackTransaction(stored.gatewayAttempt.reference);

    const first = await sendCallback(transaction);
    const second = await sendCallback(transaction);
    const paid = await ExtraHoursRequest.findById(request._id).lean();
    const schedule = await StudentSchedule.findById(request.schedule).lean();
    const records = await ExtraHoursFinancialRecord.find({ origin: "payment" }).lean();
    const demoAfter = await ExtraHoursFinancialRecord.findById(demo._id).lean();

    assert.equal(first.status, 200);
    assert.equal(first.body.settlementStatus, "paid");
    assert.equal(second.status, 200);
    assert.equal(second.body.settlementStatus, "paid");
    assert.equal(paid.settlementStatus, "paid");
    assert.equal(paid.paymentMethod, "gateway");
    assert.equal(paid.activation.extraHoursApplied, 2);
    assert.equal(schedule.courses.length, 1);
    assert.equal(schedule.status, "Draft");
    assert.equal(records.length, 1);
    assert.equal(records[0].settlementOption, "gateway");
    assert.equal(records[0].status, "paid");
    assert.equal(records[0].requestReference, String(request._id));
    assert.equal(records[0].transactionReference, "555");
    assert.equal(await WalletTransaction.countDocuments(), 0);
    assert.equal((await User.findById(student._id).lean()).walletBalance, 2500);
    assert.equal(demoAfter.origin, "demo");
    assert.equal(demoAfter.amount, 10);
    assert.equal(demoAfter.transactionReference, "demo-tx");
  });

  test("a failed callback does not activate, and a pending callback is not a failure", async () => {
    useSuccessfulPaymob();
    const { student, request } = await readyRequest();
    await pay(student, request._id);
    const stored = await ExtraHoursRequest.findById(request._id).lean();

    const pending = await sendCallback(
      callbackTransaction(stored.gatewayAttempt.reference, { pending: true, success: false })
    );
    const stillPending = await ExtraHoursRequest.findById(request._id).lean();
    const failed = await sendCallback(
      callbackTransaction(stored.gatewayAttempt.reference, { success: false, id: 556 })
    );
    const after = await ExtraHoursRequest.findById(request._id).lean();

    assert.equal(pending.status, 200);
    assert.equal(stillPending.settlementStatus, "gatewayPending");
    assert.equal(failed.status, 200);
    assert.equal(after.settlementStatus, "failed");
    assert.equal(after.paymentMethod ?? null, null);
    assert.equal(after.activation?.appliedAt ?? null, null);
    assert.equal(await ExtraHoursFinancialRecord.countDocuments({ origin: "payment" }), 0);
    assert.equal(await WalletTransaction.countDocuments(), 0);
  });

  test("activation failure keeps the verified payment and recovery does not charge again", async () => {
    useSuccessfulPaymob();
    const { student, request, schedule } = await readyRequest();
    await pay(student, request._id);
    await StudentSchedule.updateOne({ _id: schedule._id }, { status: "Processed" });
    const stored = await ExtraHoursRequest.findById(request._id).lean();

    const callback = await sendCallback(callbackTransaction(stored.gatewayAttempt.reference));
    const held = await ExtraHoursRequest.findById(request._id).lean();
    const heldSchedule = await StudentSchedule.findById(schedule._id).lean();
    const heldRecords = await ExtraHoursFinancialRecord.countDocuments({ origin: "payment" });

    assert.equal(callback.status, 200);
    assert.equal(callback.body.settlementStatus, "gatewayPaidPendingActivation");
    assert.equal(held.settlementStatus, "gatewayPaidPendingActivation");
    assert.equal(held.gatewayAttempt.outcome, "verified");
    assert.equal(heldSchedule.courses.length, 0);
    assert.equal(heldRecords, 0);
    assert.equal(paymobCalls.length, 1);

    await StudentSchedule.updateOne({ _id: schedule._id }, { status: "Draft" });
    const recovered = await requestJson(
      student,
      "GET",
      `/api/advising/my/extra-hours-requests/${request._id}/payment-status`
    );
    const paid = await ExtraHoursRequest.findById(request._id).lean();
    assert.equal(recovered.status, 200);
    assert.equal(recovered.body.settlementStatus, "paid");
    assert.equal(recovered.body.activationApplied, true);
    assert.equal(paid.paymentMethod, "gateway");
    assert.equal(paid.activation.addedCourses.length, 1);
    assert.equal(await ExtraHoursFinancialRecord.countDocuments({ origin: "payment" }), 1);
    assert.equal(await WalletTransaction.countDocuments(), 0);
    assert.equal(paymobCalls.length, 1);
  });

  test("a verified failure can be followed by a successful transaction on the same order", async () => {
    useSuccessfulPaymob();
    const { student, request } = await readyRequest();
    await pay(student, request._id);
    const stored = await ExtraHoursRequest.findById(request._id).lean();
    const reference = stored.gatewayAttempt.reference;

    const declined = await sendCallback(
      callbackTransaction(reference, { success: false, id: 556 })
    );
    const refund = await sendCallback(
      callbackTransaction(reference, {
        id: 800,
        success: true,
        has_parent_transaction: true,
        is_refunded: true,
      })
    );
    const captured = await sendCallback(
      callbackTransaction(reference, { id: 777, success: true })
    );
    const again = await sendCallback(
      callbackTransaction(reference, { id: 777, success: true })
    );
    const paid = await ExtraHoursRequest.findById(request._id).lean();
    const schedule = await StudentSchedule.findById(request.schedule).lean();
    const records = await ExtraHoursFinancialRecord.find({ origin: "payment" }).lean();

    assert.equal(declined.body.settlementStatus, "failed");
    assert.equal(refund.body.settlementStatus, "failed");
    assert.equal(captured.status, 200);
    assert.equal(captured.body.settlementStatus, "paid");
    assert.equal(again.body.settlementStatus, "paid");
    assert.equal(paid.settlementStatus, "paid");
    assert.equal(paid.paymentMethod, "gateway");
    assert.equal(paid.gatewayAttempt.transactionId, "777");
    assert.equal(paid.gatewayAttempt.outcome, "verified");
    assert.equal(paid.activation.extraHoursApplied, 2);
    assert.equal(paid.activation.addedCourses.length, 1);
    assert.equal(schedule.courses.length, 1);
    assert.equal(records.length, 1);
    assert.equal(records[0].transactionReference, "777");
    assert.equal(await WalletTransaction.countDocuments(), 0);
    assert.equal((await User.findById(student._id).lean()).walletBalance, 2500);
  });

  test("a delayed failure does not undo a verified capture", async () => {
    useSuccessfulPaymob();
    const { student, request } = await readyRequest();
    await pay(student, request._id);
    const stored = await ExtraHoursRequest.findById(request._id).lean();
    const reference = stored.gatewayAttempt.reference;

    await sendCallback(callbackTransaction(reference, { id: 555, success: true }));
    const failure = await sendCallback(
      callbackTransaction(reference, { id: 888, success: false })
    );
    const paid = await ExtraHoursRequest.findById(request._id).lean();

    assert.equal(failure.status, 200);
    assert.equal(failure.body.settlementStatus, "paid");
    assert.equal(paid.settlementStatus, "paid");
    assert.equal(paid.gatewayAttempt.transactionId, "555");
    assert.equal(paid.activation.addedCourses.length, 1);
    assert.equal(await ExtraHoursFinancialRecord.countDocuments({ origin: "payment" }), 1);
    assert.equal(await WalletTransaction.countDocuments(), 0);
    assert.equal((await User.findById(student._id).lean()).walletBalance, 2500);
  });

  test("a mismatched order or integration id does not revive a failed attempt", async () => {
    useSuccessfulPaymob();
    const { student, request } = await readyRequest();
    await pay(student, request._id);
    const stored = await ExtraHoursRequest.findById(request._id).lean();
    const reference = stored.gatewayAttempt.reference;
    await sendCallback(callbackTransaction(reference, { success: false, id: 556 }));

    const wrongOrder = await sendCallback(
      callbackTransaction(reference, {
        id: 777,
        success: true,
        order: { id: 100, merchant_order_id: reference },
      })
    );
    const wrongIntegration = await sendCallback(
      callbackTransaction(reference, { id: 778, success: true, integration_id: 999 })
    );
    const after = await ExtraHoursRequest.findById(request._id).lean();

    assert.equal(wrongOrder.status, 422);
    assert.equal(wrongIntegration.status, 422);
    assert.equal(after.settlementStatus, "failed");
    assert.equal(after.activation?.appliedAt ?? null, null);
    assert.equal(await ExtraHoursFinancialRecord.countDocuments({ origin: "payment" }), 0);
    assert.equal((await User.findById(student._id).lean()).walletBalance, 2500);
  });

  test("local activation can fail after a late capture and recover without another charge", async () => {
    useSuccessfulPaymob();
    const { student, request, schedule } = await readyRequest();
    await pay(student, request._id);
    const stored = await ExtraHoursRequest.findById(request._id).lean();
    const reference = stored.gatewayAttempt.reference;
    await sendCallback(callbackTransaction(reference, { success: false, id: 556 }));
    await StudentSchedule.updateOne({ _id: schedule._id }, { status: "Processed" });

    const captured = await sendCallback(
      callbackTransaction(reference, { id: 777, success: true })
    );
    const held = await ExtraHoursRequest.findById(request._id).lean();
    const lateFailure = await sendCallback(
      callbackTransaction(reference, { id: 889, success: false })
    );

    assert.equal(captured.body.settlementStatus, "gatewayPaidPendingActivation");
    assert.equal(held.gatewayAttempt.transactionId, "777");
    assert.equal(held.gatewayAttempt.outcome, "verified");
    assert.equal(lateFailure.body.settlementStatus, "gatewayPaidPendingActivation");
    assert.equal(await ExtraHoursFinancialRecord.countDocuments({ origin: "payment" }), 0);
    assert.equal(paymobCalls.length, 1);

    await StudentSchedule.updateOne({ _id: schedule._id }, { status: "Draft" });
    const recovered = await requestJson(
      student,
      "GET",
      `/api/advising/my/extra-hours-requests/${request._id}/payment-status`
    );
    const paid = await ExtraHoursRequest.findById(request._id).lean();
    const courses = await StudentSchedule.findById(schedule._id).lean();

    assert.equal(recovered.body.settlementStatus, "paid");
    assert.equal(recovered.body.activationApplied, true);
    assert.equal(paid.activation.addedCourses.length, 1);
    assert.equal(courses.courses.length, 1);
    assert.equal(await ExtraHoursFinancialRecord.countDocuments({ origin: "payment" }), 1);
    assert.equal(await WalletTransaction.countDocuments(), 0);
    assert.equal((await User.findById(student._id).lean()).walletBalance, 2500);
    assert.equal(paymobCalls.length, 1);
  });

  test("wallet payment still works and the processing gate ignores an unpaid attempt", async () => {
    const { student, request, schedule, term } = await readyRequest();
    const wallet = await pay(student, request._id, { method: "wallet" });
    const paid = await ExtraHoursRequest.findById(request._id).lean();

    const blocked = evaluateProcessingAllowance({
      student: { studentType: "advising", currentSemester: 5, gpa: 1 },
      schedule: {
        _id: String(schedule._id),
        studentType: "advising",
        courses: [{ _id: "selected-course", creditHours: 32 }],
      },
      term: { _id: String(term._id) },
      requests: [{ ...paid, settlementStatus: "gatewayPending", activation: undefined }],
    });
    const allowed = evaluateProcessingAllowance({
      student: { studentType: "advising", currentSemester: 5, gpa: 1 },
      schedule: {
        _id: String(schedule._id),
        studentType: "advising",
        courses: [{ _id: "selected-course", creditHours: 32 }],
      },
      term: { _id: String(term._id) },
      requests: [
        {
          _id: String(paid._id),
          decision: "approved",
          settlementStatus: "paid",
          schedule: String(schedule._id),
          term: String(term._id),
          activation: {
            schedule: String(schedule._id),
            extraHoursApplied: 2,
            appliedAt: paid.activation.appliedAt,
          },
        },
      ],
    });

    assert.equal(wallet.status, 200);
    assert.equal(wallet.body.request.paymentMethod, "wallet");
    assert.equal((await User.findById(student._id).lean()).walletBalance, 900);
    assert.equal(await WalletTransaction.countDocuments(), 1);
    assert.equal(blocked.blocked, true);
    assert.equal(blocked.code, "EXTRA_HOURS_UNPAID");
    assert.equal(allowed.blocked, false);
    assert.equal(allowed.paidExtraHours, 2);
  });
});
