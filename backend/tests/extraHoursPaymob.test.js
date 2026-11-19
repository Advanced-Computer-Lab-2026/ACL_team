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
import Notification from "../models/Notification.js";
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
    // Req 117: one "payment received" notice, even though the callback arrived twice
    assert.equal(await Notification.countDocuments({ type: "extraHoursPaid" }), 1);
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
    // Req 117: the student is told the card payment failed
    assert.equal(await Notification.countDocuments({ recipient: student._id, type: "extraHoursPaymentFailed" }), 1);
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

    const heldStatus = await requestJson(
      student,
      "GET",
      `/api/advising/my/extra-hours-requests/${request._id}/payment-status`
    );
    assert.equal(heldStatus.body.settlementStatus, "gatewayPaidPendingActivation");
    assert.equal(heldStatus.body.retryEligible, false);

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
    assert.equal(recovered.body.retryEligible, false);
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
    assert.equal(recovered.body.retryEligible, false);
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

function olderFailedAttempt() {
  return {
    reference: "ehr_older_attempt",
    intentionId: "intention-old",
    orderId: "41",
    transactionId: "400",
    amountPiastres: 160000,
    currency: "EGP",
    outcome: "failed",
    failedAt: new Date("2026-11-01T00:00:00.000Z"),
  };
}

async function failedCardPayment() {
  useSuccessfulPaymob();
  const ready = await readyRequest();
  const started = await pay(ready.student, ready.request._id);
  assert.equal(started.status, 200);
  const pending = await ExtraHoursRequest.findById(ready.request._id).lean();
  const failed = await sendCallback(
    callbackTransaction(pending.gatewayAttempt.reference, { success: false, id: 556 })
  );
  assert.equal(failed.status, 200);
  paymobCalls.length = 0;
  const stored = await ExtraHoursRequest.findById(ready.request._id).lean();
  assert.equal(stored.settlementStatus, "failed");
  return { ...ready, attempt: stored.gatewayAttempt };
}

describe("Requirement 93 gateway retry reservation", () => {
  test("a verified failure reserves one new checkout and keeps every order reference", async () => {
    const { student, request, attempt } = await failedCardPayment();
    await ExtraHoursRequest.updateOne(
      { _id: request._id },
      { $set: { previousGatewayAttempts: [olderFailedAttempt()] } }
    );

    const response = await pay(student, request._id);
    const stored = await ExtraHoursRequest.findById(request._id).lean();
    const sent = JSON.parse(paymobCalls[0].options.body);
    const archived = stored.previousGatewayAttempts.find((item) => item.reference === attempt.reference);
    const older = stored.previousGatewayAttempts.find((item) => item.reference === "ehr_older_attempt");

    assert.equal(response.status, 200);
    assert.equal(response.body.checkoutUrl.includes("clientSecret="), true);
    assert.equal(paymobCalls.length, 1);
    assert.equal(sent.amount, 160000);
    assert.equal(sent.special_reference, stored.gatewayAttempt.reference);
    assert.notEqual(stored.gatewayAttempt.reference, attempt.reference);
    assert.equal(stored.settlementStatus, "gatewayPending");
    assert.equal(stored.gatewayAttempt.outcome, "pending");
    assert.equal(stored.gatewayAttempt.intentionId, "intention-1");
    assert.equal(stored.gatewayAttempt.orderId, "99");
    assert.equal(stored.paymentMethod ?? null, null);
    assert.equal(stored.paidAt ?? null, null);
    assert.equal(stored.activation ?? null, null);
    assert.equal(archived.orderId, attempt.orderId);
    assert.equal(archived.transactionId, "556");
    assert.equal(archived.intentionId, attempt.intentionId);
    assert.equal(archived.amountPiastres, 160000);
    assert.equal(archived.currency, "EGP");
    assert.equal(archived.outcome, "failed");
    assert.ok(archived.failedAt);
    assert.equal(older.orderId, "41");
    assert.equal(older.transactionId, "400");
    assert.equal(await ExtraHoursFinancialRecord.countDocuments({ origin: "payment" }), 0);
    assert.equal(await WalletTransaction.countDocuments(), 0);
    assert.equal((await User.findById(student._id).lean()).walletBalance, 2500);
  });

  test("concurrent retries create one checkout", async () => {
    const { student, request, attempt } = await failedCardPayment();
    const [first, second] = await Promise.all([pay(student, request._id), pay(student, request._id)]);
    const stored = await ExtraHoursRequest.findById(request._id).lean();
    const codes = [first, second]
      .filter((response) => response.status === 409)
      .map((response) => response.body.error.code);

    assert.deepEqual([first.status, second.status].sort(), [200, 409]);
    assert.deepEqual(codes, ["PAYMENT_IN_PROGRESS"]);
    assert.equal(paymobCalls.length, 1);
    assert.equal(stored.settlementStatus, "gatewayPending");
    assert.equal(stored.previousGatewayAttempts.length, 1);
    assert.equal(stored.previousGatewayAttempts[0].reference, attempt.reference);
    assert.equal(stored.previousGatewayAttempts[0].orderId, attempt.orderId);
    assert.equal(stored.previousGatewayAttempts[0].transactionId, "556");
  });

  test("a failure without a verified transaction cannot be retried", async () => {
    const { student, request, attempt } = await failedCardPayment();
    await ExtraHoursRequest.updateOne({ _id: request._id }, { $unset: { "gatewayAttempt.transactionId": "" } });

    const response = await pay(student, request._id);
    const stored = await ExtraHoursRequest.findById(request._id).lean();

    assert.equal(response.status, 409);
    assert.equal(response.body.error.code, "PAYMENT_NOT_AVAILABLE");
    assert.equal(paymobCalls.length, 0);
    assert.equal(stored.settlementStatus, "failed");
    assert.equal(stored.gatewayAttempt.reference, attempt.reference);
  });

  test("a pending attempt cannot start another checkout", async () => {
    useSuccessfulPaymob();
    const { student, request } = await readyRequest();
    const started = await pay(student, request._id);
    const again = await pay(student, request._id);
    const stored = await ExtraHoursRequest.findById(request._id).lean();

    assert.equal(started.status, 200);
    assert.equal(again.status, 409);
    assert.equal(again.body.error.code, "PAYMENT_IN_PROGRESS");
    assert.equal(paymobCalls.length, 1);
    assert.equal(stored.settlementStatus, "gatewayPending");
    assert.equal(stored.gatewayAttempt.outcome, "pending");
  });

  test("an unknown outcome cannot start another checkout", async () => {
    installPaymob(async () => {
      throw new Error("timed out");
    });
    const { student, request } = await readyRequest();
    const unknown = await pay(student, request._id);
    const again = await pay(student, request._id);
    const stored = await ExtraHoursRequest.findById(request._id).lean();

    assert.equal(unknown.status, 503);
    assert.equal(unknown.body.error.code, "PAYMENT_UNKNOWN");
    assert.equal(again.status, 409);
    assert.equal(again.body.error.code, "PAYMENT_IN_PROGRESS");
    assert.equal(stored.settlementStatus, "gatewayPending");
    assert.equal(stored.gatewayAttempt.outcome, "unknown");
    assert.equal(stored.previousGatewayAttempts?.length ?? 0, 0);
  });

  test("an unresolved archived attempt blocks a retry", async () => {
    const { student, request, attempt } = await failedCardPayment();
    await ExtraHoursRequest.updateOne(
      { _id: request._id },
      {
        $set: {
          previousGatewayAttempts: [
            {
              reference: "ehr_unresolved_attempt",
              intentionId: "intention-open",
              orderId: "77",
              amountPiastres: 160000,
              currency: "EGP",
              outcome: "unknown",
            },
          ],
        },
      }
    );

    const response = await pay(student, request._id);
    const stored = await ExtraHoursRequest.findById(request._id).lean();

    assert.equal(response.status, 409);
    assert.equal(response.body.error.code, "PAYMENT_IN_PROGRESS");
    assert.equal(paymobCalls.length, 0);
    assert.equal(stored.settlementStatus, "failed");
    assert.equal(stored.gatewayAttempt.reference, attempt.reference);
    assert.equal(stored.previousGatewayAttempts[0].reference, "ehr_unresolved_attempt");
  });

  test("a rejected checkout restores the failed attempt and keeps older history", async () => {
    const { student, request, attempt } = await failedCardPayment();
    await ExtraHoursRequest.updateOne(
      { _id: request._id },
      { $set: { previousGatewayAttempts: [olderFailedAttempt()] } }
    );
    installPaymob(async (url, options) => {
      paymobCalls.push({ url, options });
      return { ok: false, status: 400, json: async () => ({}) };
    });

    const rejected = await pay(student, request._id);
    const restored = await ExtraHoursRequest.findById(request._id).lean();
    const rejectedReference = JSON.parse(paymobCalls[0].options.body).special_reference;

    assert.equal(rejected.status, 502);
    assert.equal(rejected.body.error.code, "GATEWAY_REJECTED");
    assert.equal(restored.settlementStatus, "failed");
    assert.equal(restored.gatewayAttempt.reference, attempt.reference);
    assert.equal(restored.gatewayAttempt.orderId, attempt.orderId);
    assert.equal(restored.gatewayAttempt.transactionId, "556");
    assert.equal(restored.gatewayAttempt.intentionId, attempt.intentionId);
    assert.equal(restored.gatewayAttempt.outcome, "failed");
    assert.equal(restored.previousGatewayAttempts.length, 1);
    assert.equal(restored.previousGatewayAttempts[0].reference, "ehr_older_attempt");
    assert.equal(restored.previousGatewayAttempts[0].orderId, "41");
    assert.equal(JSON.stringify(restored).includes(rejectedReference), false);

    paymobCalls.length = 0;
    useSuccessfulPaymob();
    const retried = await pay(student, request._id);
    const stored = await ExtraHoursRequest.findById(request._id).lean();
    const references = stored.previousGatewayAttempts.map((item) => item.reference);

    assert.equal(retried.status, 200);
    assert.equal(paymobCalls.length, 1);
    assert.equal(references.includes(attempt.reference), true);
    assert.equal(references.includes("ehr_older_attempt"), true);
    assert.equal(stored.gatewayAttempt.reference === attempt.reference, false);
  });

  test("a checkout timeout keeps the archived attempt and blocks another retry", async () => {
    const { student, request, attempt } = await failedCardPayment();
    installPaymob(async () => {
      throw new Error("timed out");
    });

    const timedOut = await pay(student, request._id);
    const pending = await ExtraHoursRequest.findById(request._id).lean();
    const again = await pay(student, request._id);
    const stored = await ExtraHoursRequest.findById(request._id).lean();

    assert.equal(timedOut.status, 503);
    assert.equal(timedOut.body.error.code, "PAYMENT_UNKNOWN");
    assert.equal(pending.settlementStatus, "gatewayPending");
    assert.equal(pending.gatewayAttempt.outcome, "unknown");
    assert.equal(pending.previousGatewayAttempts[0].reference, attempt.reference);
    assert.equal(pending.previousGatewayAttempts[0].orderId, attempt.orderId);
    assert.equal(pending.previousGatewayAttempts[0].transactionId, "556");
    assert.equal(again.status, 409);
    assert.equal(again.body.error.code, "PAYMENT_IN_PROGRESS");
    assert.equal(stored.gatewayAttempt.reference, pending.gatewayAttempt.reference);
    assert.equal(stored.previousGatewayAttempts.length, 1);
    assert.equal(await ExtraHoursFinancialRecord.countDocuments({ origin: "payment" }), 0);
    assert.equal(await WalletTransaction.countDocuments(), 0);
  });

  test("an already paid request cannot reserve another checkout", async () => {
    useSuccessfulPaymob();
    const { student, request } = await readyRequest();
    await pay(student, request._id);
    const paidAttempt = await ExtraHoursRequest.findById(request._id).lean();
    await sendCallback(callbackTransaction(paidAttempt.gatewayAttempt.reference));
    paymobCalls.length = 0;

    const again = await pay(student, request._id);
    const paid = await ExtraHoursRequest.findById(request._id).lean();

    assert.equal(again.status, 409);
    assert.equal(again.body.error.code, "ALREADY_PAID");
    assert.equal(paid.settlementStatus, "paid");
    assert.equal(paid.paymentMethod, "gateway");
    assert.equal(await ExtraHoursFinancialRecord.countDocuments({ origin: "payment", status: "paid" }), 1);
    assert.equal(await WalletTransaction.countDocuments(), 0);
    assert.equal(paymobCalls.length, 0);
  });

  test("a payment waiting for activation cannot start another checkout", async () => {
    useSuccessfulPaymob();
    const { student, request } = await readyRequest();
    await pay(student, request._id);
    await ExtraHoursRequest.updateOne(
      { _id: request._id },
      {
        $set: {
          settlementStatus: "gatewayPaidPendingActivation",
          "gatewayAttempt.outcome": "verified",
          "gatewayAttempt.transactionId": "555",
          "gatewayAttempt.verifiedAt": new Date(),
        },
      }
    );
    paymobCalls.length = 0;

    const again = await pay(student, request._id);
    const held = await ExtraHoursRequest.findById(request._id).lean();

    assert.equal(again.status, 409);
    assert.equal(again.body.error.code, "PAYMENT_IN_PROGRESS");
    assert.equal(held.settlementStatus, "gatewayPaidPendingActivation");
    assert.equal(held.gatewayAttempt.transactionId, "555");
    assert.equal(paymobCalls.length, 0);
  });

  test("a deferred request cannot start a card checkout", async () => {
    useSuccessfulPaymob();
    const { student, request } = await readyRequest();
    await ExtraHoursRequest.updateOne(
      { _id: request._id },
      { $set: { settlementOption: "nextInstallment", settlementStatus: "deferredToNextInstallment" } }
    );

    const response = await pay(student, request._id);
    const stored = await ExtraHoursRequest.findById(request._id).lean();

    assert.equal(response.status, 409);
    assert.equal(response.body.error.code, "PAY_NOW_REQUIRED");
    assert.equal(stored.settlementStatus, "deferredToNextInstallment");
    assert.equal(stored.gatewayAttempt ?? null, null);
    assert.equal(paymobCalls.length, 0);
  });

  test("a paid financial record blocks a retry", async () => {
    const { student, request, attempt } = await failedCardPayment();
    await ExtraHoursFinancialRecord.create({
      student: student._id,
      requestReference: String(request._id),
      amount: 1600,
      settlementOption: "gateway",
      transactionReference: "already-paid",
      occurredAt: new Date(),
      status: "paid",
      origin: "payment",
    });

    const response = await pay(student, request._id);
    const stored = await ExtraHoursRequest.findById(request._id).lean();

    assert.equal(response.status, 409);
    assert.equal(response.body.error.code, "ALREADY_PAID");
    assert.equal(stored.settlementStatus, "failed");
    assert.equal(stored.gatewayAttempt.reference, attempt.reference);
    assert.equal(paymobCalls.length, 0);
    assert.equal(await ExtraHoursFinancialRecord.countDocuments({ origin: "payment", status: "paid" }), 1);
  });

  test("a deferred charge record blocks a card retry", async () => {
    const { student, request, attempt } = await failedCardPayment();
    await ExtraHoursFinancialRecord.create({
      student: student._id,
      requestReference: String(request._id),
      amount: 1600,
      settlementOption: "deferred",
      deferredChargeReference: "CHG-test-deferred",
      installmentLabel: "Next university installment",
      occurredAt: new Date(),
      status: "deferred",
      origin: "payment",
    });

    const response = await pay(student, request._id);
    const stored = await ExtraHoursRequest.findById(request._id).lean();

    assert.equal(response.status, 409);
    assert.equal(response.body.error.code, "PAYMENT_NOT_AVAILABLE");
    assert.equal(stored.gatewayAttempt.reference, attempt.reference);
    assert.equal(paymobCalls.length, 0);
    assert.equal(await ExtraHoursFinancialRecord.countDocuments({ origin: "payment", status: "deferred" }), 1);
  });

  test("a demo financial record does not block a retry and stays unchanged", async () => {
    const { student, request } = await failedCardPayment();
    const demo = await ExtraHoursFinancialRecord.create({
      student: student._id,
      requestReference: "DEMO-REQ-GATEWAY-PAID",
      amount: 2400,
      settlementOption: "gateway",
      transactionReference: "DEMO-TXN-GATEWAY-001",
      occurredAt: new Date("2026-09-20T10:00:00.000Z"),
      status: "paid",
      origin: "demo",
      demoKey: "demo-req98-paid-gateway",
    });

    const response = await pay(student, request._id);
    const demoAfter = await ExtraHoursFinancialRecord.findById(demo._id).lean();

    assert.equal(response.status, 200);
    assert.equal(demoAfter.origin, "demo");
    assert.equal(demoAfter.status, "paid");
    assert.equal(demoAfter.amount, 2400);
    assert.equal(demoAfter.transactionReference, "DEMO-TXN-GATEWAY-001");
    assert.equal(demoAfter.requestReference, "DEMO-REQ-GATEWAY-PAID");
    assert.equal(await ExtraHoursFinancialRecord.countDocuments({ origin: "payment" }), 0);
  });

  test("ownership, wallet payment, a client amount, and card data do not reserve a retry", async () => {
    const { student, request, attempt } = await failedCardPayment();
    const other = await createUser({ role: "student" });
    const normal = await createUser({ role: "student", studentType: "normal" });
    const path = `/api/advising/my/extra-hours-requests/${request._id}/payments`;

    const stranger = await pay(other, request._id);
    const unsigned = await requestJson(undefined, "POST", path, { method: "gateway" });
    const normalStudent = await pay(normal, request._id);
    const wallet = await pay(student, request._id, { method: "wallet" });
    const amount = await pay(student, request._id, { method: "gateway", amount: 1 });
    const card = await pay(student, request._id, { method: "gateway", cardNumber: "4242424242424242" });
    const invalid = await pay(student, request._id, { method: "cash" });
    const stored = await ExtraHoursRequest.findById(request._id).lean();

    assert.equal(stranger.status, 404);
    assert.equal(stranger.body.error.code, "REQUEST_NOT_FOUND");
    assert.equal(unsigned.status, 401);
    assert.equal(normalStudent.status, 403);
    assert.equal(wallet.status, 409);
    assert.equal(wallet.body.error.code, "PAYMENT_NOT_AVAILABLE");
    assert.equal(amount.status, 400);
    assert.equal(amount.body.error.code, "AMOUNT_NOT_ACCEPTED");
    assert.equal(card.status, 400);
    assert.equal(card.body.error.code, "PAYMENT_DETAILS_NOT_ACCEPTED");
    assert.equal(invalid.status, 400);
    assert.equal(invalid.body.error.code, "INVALID_PAYMENT_METHOD");
    assert.equal(paymobCalls.length, 0);
    assert.equal(stored.settlementStatus, "failed");
    assert.equal(stored.gatewayAttempt.reference, attempt.reference);
    assert.equal(stored.gatewayAttempt.transactionId, "556");
    assert.equal(stored.previousGatewayAttempts?.length ?? 0, 0);
    assert.equal(await WalletTransaction.countDocuments(), 0);
    assert.equal((await User.findById(student._id).lean()).walletBalance, 2500);
  });

  test("an activated failed request cannot reserve another checkout", async () => {
    const { student, request, attempt } = await failedCardPayment();
    await ExtraHoursRequest.updateOne(
      { _id: request._id },
      {
        $set: {
          activation: {
            schedule: request.schedule,
            extraHoursApplied: 2,
            appliedAt: new Date(),
          },
        },
      }
    );

    const response = await pay(student, request._id);
    const stored = await ExtraHoursRequest.findById(request._id).lean();

    assert.equal(response.status, 409);
    assert.equal(response.body.error.code, "ALREADY_PAID");
    assert.equal(paymobCalls.length, 0);
    assert.equal(stored.gatewayAttempt.reference, attempt.reference);
    assert.equal(stored.settlementStatus, "failed");
  });
});

async function retriedCheckout() {
  const ready = await failedCardPayment();
  const started = await pay(ready.student, ready.request._id);
  assert.equal(started.status, 200);
  const stored = await ExtraHoursRequest.findById(ready.request._id).lean();
  paymobCalls.length = 0;
  return {
    ...ready,
    archived: stored.previousGatewayAttempts.find((item) => item.reference === ready.attempt.reference),
    currentAttempt: stored.gatewayAttempt,
  };
}

async function assertOneGatewayPayment({ request, student, transactionId }) {
  const paid = await ExtraHoursRequest.findById(request._id).lean();
  const records = await ExtraHoursFinancialRecord.find({ origin: "payment" }).lean();
  const schedule = await StudentSchedule.findById(request.schedule).lean();

  assert.equal(paid.settlementStatus, "paid");
  assert.equal(paid.paymentMethod, "gateway");
  assert.equal(paid.settledCapture.transactionId, transactionId);
  assert.equal(paid.settledCapture.reference.length > 0, true);
  assert.equal(records.length, 1);
  assert.equal(records[0].status, "paid");
  assert.equal(records[0].settlementOption, "gateway");
  assert.equal(records[0].transactionReference, transactionId);
  assert.equal(records[0].requestReference, String(request._id));
  assert.equal(schedule.courses.length, 1);
  assert.equal(await WalletTransaction.countDocuments(), 0);
  assert.equal((await User.findById(student._id).lean()).walletBalance, 2500);
  return paid;
}

describe("Requirement 93 callback reconciliation", () => {
  test("an archived capture finalizes once and a later new capture is kept for reconciliation", async () => {
    const ready = await retriedCheckout();
    const archivedCapture = callbackTransaction(ready.archived.reference, { id: 777, success: true });
    const newerCapture = callbackTransaction(ready.currentAttempt.reference, { id: 888, success: true });

    const first = await sendCallback(archivedCapture);
    const paid = await assertOneGatewayPayment({
      request: ready.request,
      student: ready.student,
      transactionId: "777",
    });
    const blocked = await pay(ready.student, ready.request._id);
    const extra = await sendCallback(newerCapture);
    const repeated = await sendCallback(newerCapture);
    const stored = await ExtraHoursRequest.findById(ready.request._id).lean();
    const archived = stored.previousGatewayAttempts.find((item) => item.reference === ready.archived.reference);

    assert.equal(first.body.settlementStatus, "paid");
    assert.equal(blocked.status, 409);
    assert.equal(blocked.body.error.code, "ALREADY_PAID");
    assert.equal(extra.body.duplicateCapture, true);
    assert.equal(repeated.body.duplicateCapture, true);
    assert.equal(stored.settledCapture.transactionId, "777");
    assert.equal(stored.settledCapture.reference, ready.archived.reference);
    assert.equal(stored.gatewayAttempt.reference, ready.currentAttempt.reference);
    assert.equal(stored.gatewayAttempt.orderId, ready.currentAttempt.orderId);
    assert.equal(stored.gatewayAttempt.intentionId, ready.currentAttempt.intentionId);
    assert.equal(stored.gatewayAttempt.outcome, "pending");
    assert.equal(archived.outcome, "verified");
    assert.equal(archived.transactionId, "777");
    assert.equal(archived.declinedTransactionId, "556");
    assert.equal(new Date(archived.declinedAt).toISOString(), new Date(ready.archived.failedAt).toISOString());
    assert.equal(archived.failedAt ?? null, null);
    assert.equal(stored.duplicateGatewayCaptures.length, 1);
    assert.equal(stored.duplicateGatewayCaptures[0].transactionId, "888");
    assert.equal(stored.duplicateGatewayCaptures[0].reference, ready.currentAttempt.reference);
    assert.equal(stored.duplicateGatewayCaptures[0].orderId, "99");
    assert.equal(stored.duplicateGatewayCaptures[0].amountPiastres, 160000);
    assert.equal(stored.duplicateGatewayCaptures[0].currency, "EGP");
    assert.equal(paid.activation.addedCourses.length, 1);
    assert.equal(await ExtraHoursFinancialRecord.countDocuments({ origin: "payment" }), 1);
  });

  test("a newer capture finalizes once and a later archived capture is kept for reconciliation", async () => {
    const ready = await retriedCheckout();
    const newerCapture = callbackTransaction(ready.currentAttempt.reference, { id: 888, success: true });
    const archivedCapture = callbackTransaction(ready.archived.reference, { id: 777, success: true });

    const first = await sendCallback(newerCapture);
    await assertOneGatewayPayment({
      request: ready.request,
      student: ready.student,
      transactionId: "888",
    });
    const extra = await sendCallback(archivedCapture);
    const stored = await ExtraHoursRequest.findById(ready.request._id).lean();
    const archived = stored.previousGatewayAttempts.find((item) => item.reference === ready.archived.reference);

    assert.equal(first.body.settlementStatus, "paid");
    assert.equal(extra.body.duplicateCapture, true);
    assert.equal(stored.settledCapture.transactionId, "888");
    assert.equal(stored.settledCapture.reference, ready.currentAttempt.reference);
    assert.equal(stored.gatewayAttempt.reference, ready.currentAttempt.reference);
    assert.equal(stored.gatewayAttempt.transactionId, "888");
    assert.equal(stored.gatewayAttempt.outcome, "verified");
    assert.equal(archived.reference, ready.archived.reference);
    assert.equal(archived.orderId, ready.archived.orderId);
    assert.equal(stored.duplicateGatewayCaptures.length, 1);
    assert.equal(stored.duplicateGatewayCaptures[0].transactionId, "777");
    assert.equal(stored.duplicateGatewayCaptures[0].reference, ready.archived.reference);
    assert.equal(await ExtraHoursFinancialRecord.countDocuments({ origin: "payment" }), 1);
    assert.equal(await WalletTransaction.countDocuments(), 0);
  });

  test("repeating the winning capture does not record a duplicate charge", async () => {
    const ready = await retriedCheckout();
    const transaction = callbackTransaction(ready.archived.reference, { id: 777, success: true });

    const first = await sendCallback(transaction);
    const second = await sendCallback(transaction);
    const stored = await assertOneGatewayPayment({
      request: ready.request,
      student: ready.student,
      transactionId: "777",
    });

    assert.equal(first.status, 200);
    assert.equal(second.status, 200);
    assert.equal(second.body.settlementStatus, "paid");
    assert.equal(second.body.duplicateCapture ?? null, null);
    assert.equal(stored.duplicateGatewayCaptures?.length ?? 0, 0);
  });

  test("an archived decline stays traceable after that attempt is captured", async () => {
    const ready = await retriedCheckout();
    const transaction = callbackTransaction(ready.archived.reference, { id: 777, success: true });

    const first = await sendCallback(transaction);
    const repeated = await sendCallback(transaction);
    const stored = await assertOneGatewayPayment({
      request: ready.request,
      student: ready.student,
      transactionId: "777",
    });
    const archived = stored.previousGatewayAttempts.find((item) => item.reference === ready.archived.reference);
    const records = await ExtraHoursFinancialRecord.find({ origin: "payment" }).lean();

    assert.equal(first.body.settlementStatus, "paid");
    assert.equal(repeated.body.settlementStatus, "paid");
    assert.equal(repeated.body.duplicateCapture ?? null, null);
    assert.equal(archived.declinedTransactionId, "556");
    assert.equal(new Date(archived.declinedAt).toISOString(), new Date(ready.archived.failedAt).toISOString());
    assert.equal(archived.transactionId, "777");
    assert.equal(archived.outcome, "verified");
    assert.equal(archived.failedAt ?? null, null);
    assert.equal(stored.settledCapture.transactionId, "777");
    assert.equal(records.length, 1);
    assert.equal(records[0].transactionReference, "777");
    assert.equal(stored.activation.addedCourses.length, 1);
    assert.equal(stored.gatewayAttempt.outcome, "pending");
    assert.equal(stored.duplicateGatewayCaptures?.length ?? 0, 0);
  });

  test("an archived failure or pending callback does not fail the newer checkout", async () => {
    const ready = await retriedCheckout();
    const pending = await sendCallback(
      callbackTransaction(ready.archived.reference, { pending: true, success: false, id: 901 })
    );
    const failed = await sendCallback(
      callbackTransaction(ready.archived.reference, { success: false, id: 900 })
    );
    const stored = await ExtraHoursRequest.findById(ready.request._id).lean();
    const archived = stored.previousGatewayAttempts.find((item) => item.reference === ready.archived.reference);
    const retry = await pay(ready.student, ready.request._id);

    assert.equal(pending.status, 200);
    assert.equal(failed.status, 200);
    assert.equal(failed.body.settlementStatus, "gatewayPending");
    assert.equal(stored.settlementStatus, "gatewayPending");
    assert.equal(stored.gatewayAttempt.reference, ready.currentAttempt.reference);
    assert.equal(stored.gatewayAttempt.outcome, "pending");
    assert.equal(stored.gatewayAttempt.orderId, ready.currentAttempt.orderId);
    assert.equal(archived.transactionId, "556");
    assert.equal(archived.outcome, "failed");
    assert.equal(stored.settledCapture ?? null, null);
    assert.equal(retry.status, 409);
    assert.equal(retry.body.error.code, "PAYMENT_IN_PROGRESS");
    assert.equal(await ExtraHoursFinancialRecord.countDocuments({ origin: "payment" }), 0);
    assert.equal(await WalletTransaction.countDocuments(), 0);
  });

  test("an invalid signature or mismatched archived callback does not settle", async () => {
    const ready = await retriedCheckout();
    const valid = callbackTransaction(ready.archived.reference, { id: 777, success: true });
    const badSignature = await sendCallback(valid, "ab".repeat(64));
    const wrongAmount = await sendCallback(
      callbackTransaction(ready.archived.reference, { id: 778, success: true, amount_cents: 1 })
    );
    const wrongIntegration = await sendCallback(
      callbackTransaction(ready.archived.reference, { id: 779, success: true, integration_id: 999 })
    );
    const wrongOrder = await sendCallback(
      callbackTransaction(ready.archived.reference, {
        id: 780,
        success: true,
        order: { id: 100, merchant_order_id: ready.archived.reference },
      })
    );
    const stored = await ExtraHoursRequest.findById(ready.request._id).lean();

    assert.equal(badSignature.status, 401);
    assert.equal(badSignature.body.error.code, "INVALID_SIGNATURE");
    assert.equal(wrongAmount.status, 422);
    assert.equal(wrongIntegration.status, 422);
    assert.equal(wrongOrder.status, 422);
    assert.equal(stored.settlementStatus, "gatewayPending");
    assert.equal(stored.gatewayAttempt.reference, ready.currentAttempt.reference);
    assert.equal(stored.settledCapture ?? null, null);
    assert.equal(await ExtraHoursFinancialRecord.countDocuments({ origin: "payment" }), 0);
    assert.equal((await User.findById(ready.student._id).lean()).walletBalance, 2500);
  });

  test("concurrent deliveries of one capture finalize once", async () => {
    useSuccessfulPaymob();
    const { student, request } = await readyRequest();
    await pay(student, request._id);
    const pending = await ExtraHoursRequest.findById(request._id).lean();
    const transaction = callbackTransaction(pending.gatewayAttempt.reference);

    const [first, second] = await Promise.all([sendCallback(transaction), sendCallback(transaction)]);
    const stored = await assertOneGatewayPayment({ request, student, transactionId: "555" });

    assert.equal(first.status, 200);
    assert.equal(second.status, 200);
    assert.equal(stored.duplicateGatewayCaptures?.length ?? 0, 0);
    assert.equal(stored.gatewayAttempt.transactionId, "555");
    assert.equal(stored.activation.addedCourses.length, 1);
  });

  test("concurrent captures from the archived and newer attempts settle once", async () => {
    const ready = await retriedCheckout();
    const archivedCapture = callbackTransaction(ready.archived.reference, { id: 777, success: true });
    const newerCapture = callbackTransaction(ready.currentAttempt.reference, { id: 888, success: true });

    const results = await Promise.all([sendCallback(archivedCapture), sendCallback(newerCapture)]);
    const stored = await ExtraHoursRequest.findById(ready.request._id).lean();
    const records = await ExtraHoursFinancialRecord.find({ origin: "payment" }).lean();
    const schedule = await StudentSchedule.findById(ready.request.schedule).lean();
    const ids = [stored.settledCapture.transactionId, stored.duplicateGatewayCaptures?.[0]?.transactionId].sort();

    assert.equal(results.every((result) => result.status === 200), true);
    assert.equal(stored.settlementStatus, "paid");
    assert.equal(records.length, 1);
    assert.equal(records[0].transactionReference, stored.settledCapture.transactionId);
    assert.deepEqual(ids, ["777", "888"]);
    assert.equal(stored.gatewayAttempt.reference, ready.currentAttempt.reference);
    assert.equal(
      stored.previousGatewayAttempts.some((item) => item.reference === ready.archived.reference),
      true
    );
    assert.equal(schedule.courses.length, 1);
    assert.equal(await WalletTransaction.countDocuments(), 0);
    assert.equal((await User.findById(ready.student._id).lean()).walletBalance, 2500);
  });
});

const statusPath = (requestId) =>
  `/api/advising/my/extra-hours-requests/${requestId}/payment-status`;

const listPath = "/api/advising/my/extra-hours-requests";

function assertNoAttemptSecrets(body) {
  assert.equal(body.gatewayAttempt, undefined);
  assert.equal(body.previousGatewayAttempts, undefined);
  assert.equal(body.settledCapture, undefined);
  assert.equal(body.duplicateGatewayCaptures, undefined);
  assert.equal(JSON.stringify(body).includes("client_secret"), false);
  assert.equal(JSON.stringify(body).includes("csk_"), false);
}

describe("Requirement 93 retry eligibility response", () => {
  test("a verified failed card payment is eligible on the list and the return status", async () => {
    const { student, request } = await failedCardPayment();
    const other = await createUser({ role: "student" });

    const status = await requestJson(student, "GET", statusPath(request._id));
    const list = await requestJson(student, "GET", listPath);
    const stranger = await requestJson(other, "GET", statusPath(request._id));
    const strangerList = await requestJson(other, "GET", listPath);
    const item = list.body.requests.find((entry) => String(entry._id) === String(request._id));

    assert.equal(status.status, 200);
    assert.equal(status.body.settlementStatus, "failed");
    assert.equal(status.body.retryEligible, true);
    assert.equal(status.body.amount, 1600);
    assertNoAttemptSecrets(status.body);
    assert.equal(list.status, 200);
    assert.equal(item.retryEligible, true);
    assert.equal(item.totalCost, 1600);
    assertNoAttemptSecrets(item);
    assert.equal(stranger.status, 404);
    assert.equal(
      strangerList.body.requests.some((entry) => String(entry._id) === String(request._id)),
      false
    );
  });

  test("pending, unknown, incomplete, wallet, deferred, and recorded charges are not eligible", async () => {
    const { student, request } = await failedCardPayment();

    async function eligible() {
      const status = await requestJson(student, "GET", statusPath(request._id));
      const list = await requestJson(student, "GET", listPath);
      const item = list.body.requests.find((entry) => String(entry._id) === String(request._id));
      return { status: status.body.retryEligible, list: item.retryEligible };
    }

    await ExtraHoursRequest.updateOne(
      { _id: request._id },
      { $set: { settlementStatus: "gatewayPending", "gatewayAttempt.outcome": "pending" }, $unset: { "gatewayAttempt.failedAt": "" } }
    );
    assert.deepEqual(await eligible(), { status: false, list: false });

    await ExtraHoursRequest.updateOne(
      { _id: request._id },
      { $set: { settlementStatus: "gatewayPending", "gatewayAttempt.outcome": "unknown" } }
    );
    assert.deepEqual(await eligible(), { status: false, list: false });

    await ExtraHoursRequest.updateOne(
      { _id: request._id },
      {
        $set: {
          settlementStatus: "failed",
          settlementOption: "payNow",
          "gatewayAttempt.outcome": "failed",
          "gatewayAttempt.failedAt": new Date("2026-11-09T12:00:00.000Z"),
        },
        $unset: { "gatewayAttempt.transactionId": "" },
      }
    );
    assert.deepEqual(await eligible(), { status: false, list: false });

    await ExtraHoursRequest.updateOne(
      { _id: request._id },
      {
        $set: {
          "gatewayAttempt.transactionId": "556",
          settlementStatus: "gatewayPaidPendingActivation",
        },
      }
    );
    assert.deepEqual(await eligible(), { status: false, list: false });

    await ExtraHoursRequest.updateOne(
      { _id: request._id },
      { $set: { settlementStatus: "paid", paymentMethod: "wallet", paidAt: new Date() } }
    );
    assert.deepEqual(await eligible(), { status: false, list: false });

    await ExtraHoursRequest.updateOne(
      { _id: request._id },
      {
        $set: { settlementOption: "nextInstallment", settlementStatus: "deferredToNextInstallment" },
        $unset: { paymentMethod: "", paidAt: "" },
      }
    );
    assert.deepEqual(await eligible(), { status: false, list: false });

    await ExtraHoursRequest.updateOne(
      { _id: request._id },
      {
        $set: { settlementOption: "payNow", settlementStatus: "failed" },
        $unset: { paymentMethod: "", paidAt: "" },
      }
    );
    await ExtraHoursFinancialRecord.create({
      student: student._id,
      requestReference: String(request._id),
      amount: 1600,
      settlementOption: "gateway",
      transactionReference: "already-recorded",
      occurredAt: new Date(),
      status: "paid",
      origin: "payment",
    });
    assert.deepEqual(await eligible(), { status: false, list: false });
  });

  test("a pending checkout is not eligible before Paymob confirms it", async () => {
    useSuccessfulPaymob();
    const { student, request } = await readyRequest();
    const started = await pay(student, request._id);
    const status = await requestJson(student, "GET", statusPath(request._id));
    const list = await requestJson(student, "GET", listPath);

    assert.equal(started.status, 200);
    assert.equal(status.body.settlementStatus, "gatewayPending");
    assert.equal(status.body.retryEligible, false);
    assert.equal(list.body.requests[0].retryEligible, false);
    assertNoAttemptSecrets(status.body);
    assertNoAttemptSecrets(list.body.requests[0]);
  });

  test("the retry HTTP flow starts one checkout and refuses the wrong caller, amount, pending, and paid requests", async () => {
    const { student, request, attempt } = await failedCardPayment();
    const other = await createUser({ role: "student" });
    const paidAdvisor = await createUser({ role: "advisor" });
    const paidStudent = await createUser({ role: "student" });
    const paid = await createRequest(paidStudent, paidAdvisor, {
      settlementStatus: "paid",
      paymentMethod: "gateway",
      paidAt: new Date(),
    });

    const status = await requestJson(student, "GET", statusPath(request._id));
    const list = await requestJson(student, "GET", listPath);
    const item = list.body.requests.find((entry) => String(entry._id) === String(request._id));
    const strangerStatus = await requestJson(other, "GET", statusPath(request._id));
    const strangerPay = await pay(other, request._id);
    const priced = await pay(student, request._id, { method: "gateway", amount: 1 });

    assert.equal(status.status, 200);
    assert.equal(status.body.settlementStatus, "failed");
    assert.equal(status.body.retryEligible, true);
    assert.equal(status.body.amount, 1600);
    assert.equal(item.retryEligible, true);
    assert.equal(item.totalCost, 1600);
    assert.equal(strangerStatus.status, 404);
    assert.equal(strangerPay.status, 404);
    assert.equal(strangerPay.body.error.code, "REQUEST_NOT_FOUND");
    assert.equal(priced.status, 400);
    assert.equal(priced.body.error.code, "AMOUNT_NOT_ACCEPTED");
    assert.equal(paymobCalls.length, 0);

    const started = await pay(student, request._id);
    const sent = JSON.parse(paymobCalls[0].options.body);
    const reserved = await ExtraHoursRequest.findById(request._id).lean();
    const pendingStatus = await requestJson(student, "GET", statusPath(request._id));
    const pendingAgain = await pay(student, request._id);
    const paidRetry = await pay(paidStudent, paid._id);
    const paidStatus = await requestJson(paidStudent, "GET", statusPath(paid._id));

    assert.equal(started.status, 200);
    assert.equal(started.body.checkoutUrl.includes("clientSecret="), true);
    assert.equal(paymobCalls.length, 1);
    assert.equal(sent.amount, 160000);
    assert.equal(sent.special_reference, reserved.gatewayAttempt.reference);
    assert.notEqual(reserved.gatewayAttempt.reference, attempt.reference);
    assert.equal(reserved.previousGatewayAttempts[0].transactionId, "556");
    assert.equal(pendingStatus.body.settlementStatus, "gatewayPending");
    assert.equal(pendingStatus.body.retryEligible, false);
    assert.equal(pendingAgain.status, 409);
    assert.equal(pendingAgain.body.error.code, "PAYMENT_IN_PROGRESS");
    assert.equal(paidRetry.status, 409);
    assert.equal(paidRetry.body.error.code, "ALREADY_PAID");
    assert.equal(paidStatus.body.retryEligible, false);
    assert.equal(paymobCalls.length, 1);
  });
});
