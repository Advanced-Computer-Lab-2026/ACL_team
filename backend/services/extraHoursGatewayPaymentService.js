import mongoose from "mongoose";
import crypto from "node:crypto";

import Course from "../models/Course.js";
import ExtraHoursFinancialRecord from "../models/ExtraHoursFinancialRecord.js";
import ExtraHoursRequest from "../models/ExtraHoursRequest.js";
import StudentSchedule from "../models/StudentSchedule.js";
import User from "../models/User.js";
import WalletTransaction from "../models/WalletTransaction.js";
import { AdvisingError } from "./advisingService.js";
import { notifyOnce } from "./notificationService.js";
import { applyActivation, evaluateActivation, loadActivation } from "./extraHoursActivationService.js";
import {
  PaymobCallError,
  buildCheckoutUrl,
  createIntention,
  paymobRuntime,
  returnUrl,
  toPiastres,
  verifyTransactionHmac,
} from "./paymobAdapter.js";

/*
| Requirement 91, checkpoint 5.
| Paymob checkout for an approved pay-now request.
| The browser return URL never marks a request paid.
| A verified payment is stored before academic activation.
|
| Requirement 93, checkpoint 1.
| A verified unsuccessful card attempt can reserve one new checkout.
| The previous attempt, including its order reference, is archived first.
| Paymob is called only after that reservation. The approved total is the
| only amount sent.
|
| Requirement 93, checkpoint 2.
| A verified Paymob callback can match the live attempt or an archived one.
| The first capturing success becomes the single payment. A different later
| capture is stored for reconciliation and is not refunded here.
*/

const PENDING = "gatewayPending";
const PAID_PENDING = "gatewayPaidPendingActivation";
const UNRESOLVED_OUTCOMES = new Set(["pending", "unknown"]);
const BLOCKED_BODY_FIELDS = new Set([
  "cardnumber",
  "card",
  "cvv",
  "cvc",
  "pan",
  "password",
  "gatewaypassword",
  "paymenttoken",
]);

function isDuplicateKey(error) {
  return error?.code === 11000 || error?.cause?.code === 11000;
}

function transactionsUnavailable(error) {
  const message = String(error?.message ?? "");
  return (
    message.includes("Transaction numbers are only allowed") ||
    message.includes("replica set")
  );
}

function itemizedHoursCost(request) {
  return (request.items ?? []).reduce(
    (sum, item) => sum + Number(item.hours) * Number(item.pricePerHour),
    0
  );
}

function itemizedSubtotal(request) {
  return (request.items ?? []).reduce((sum, item) => sum + Number(item.subtotal), 0);
}

function notConfigured() {
  return new AdvisingError(503, "GATEWAY_NOT_CONFIGURED", "Card payment is not configured.");
}

function inProgress() {
  return new AdvisingError(
    409,
    "PAYMENT_IN_PROGRESS",
    "A card payment is already in progress for this request."
  );
}

function publicRequest(request) {
  return {
    _id: request._id,
    items: request.items,
    requestedHours: request.requestedHours,
    totalCost: request.totalCost,
    decisionNote: request.decisionNote,
    decidedAt: request.decidedAt,
    settlementOption: request.settlementOption,
    settlementStatus: request.settlementStatus,
    paymentMethod: request.paymentMethod ?? null,
    paidAt: request.paidAt ?? null,
    schedule: request.schedule ?? null,
    term: request.term ?? null,
    activation: request.activation ?? null,
  };
}

function assertCost(request) {
  const hoursCost = itemizedHoursCost(request);
  const subtotal = itemizedSubtotal(request);
  if (hoursCost !== request.totalCost || subtotal !== request.totalCost || request.totalCost < 0.01) {
    throw new AdvisingError(409, "COST_MISMATCH", "The approved amount does not match its items.");
  }
  return toPiastres(request.totalCost);
}

async function requireStudent(userId) {
  if (!userId || !mongoose.isValidObjectId(userId)) {
    throw new AdvisingError(401, "UNAUTHENTICATED", "You need to be signed in.");
  }

  const student = await User.findOne({
    _id: userId,
    role: "student",
    studentType: "advising",
    active: true,
  }).select("_id fullName email walletBalance");

  if (!student) {
    throw new AdvisingError(
      403,
      "ADVISING_STUDENT_ONLY",
      "Only an advising student can pay an extra-hours request."
    );
  }
  return student;
}

async function ownRequest(studentId, requestId) {
  if (!mongoose.isValidObjectId(requestId)) {
    throw new AdvisingError(400, "INVALID_REQUEST_ID", "Invalid request ID.");
  }
  const request = await ExtraHoursRequest.findById(requestId);
  if (!request || String(request.student) !== String(studentId)) {
    throw new AdvisingError(404, "REQUEST_NOT_FOUND", "Extra-hours request was not found.");
  }
  return request;
}

async function evaluateOwned(request) {
  const schedule = await StudentSchedule.findOne({
    _id: request.schedule,
    student: request.student,
  })
    .populate("courses", "code creditHours")
    .lean();

  if (!schedule) {
    throw new AdvisingError(409, "NO_SCHEDULE", "This request has no schedule to update.");
  }

  const codes = (request.items ?? []).map((item) => item.courseCode).filter(Boolean);
  const courseIds = (schedule.courses ?? []).map((course) => course._id ?? course);
  const courses = await Course.find({
    $or: [{ code: { $in: codes } }, { _id: { $in: courseIds } }],
  })
    .select("code creditHours")
    .lean();
  const otherRequests = await ExtraHoursRequest.find({
    _id: { $ne: request._id },
    schedule: schedule._id,
    settlementStatus: { $in: ["paid", "deferredToNextInstallment"] },
  })
    .select("decision settlementOption settlementStatus schedule term requestedHours activation")
    .lean();

  return evaluateActivation({
    request,
    schedule: { ...schedule, term: schedule.term?._id ?? schedule.term },
    courses,
    otherRequests,
  });
}

function billingData(student, phoneNumber) {
  const parts = String(student.fullName || "").trim().split(/\s+/).filter(Boolean);
  return {
    first_name: (parts[0] || "Student").slice(0, 50),
    last_name: (parts.slice(1).join(" ") || "Account").slice(0, 50),
    email: student.email,
    phone_number: phoneNumber,
    apartment: "NA",
    floor: "NA",
    street: "NA",
    building: "NA",
    shipping_method: "NA",
    postal_code: "NA",
    city: "NA",
    country: "EGY",
    state: "NA",
  };
}

function attemptSnapshot(attempt) {
  const source = typeof attempt?.toObject === "function" ? attempt.toObject() : attempt;
  if (!source?.reference) return null;

  const snapshot = {};
  for (const key of [
    "reference",
    "intentionId",
    "orderId",
    "transactionId",
    "amountPiastres",
    "currency",
    "outcome",
    "verifiedAt",
    "failedAt",
  ]) {
    if (source[key] != null) snapshot[key] = source[key];
  }
  return snapshot;
}

function isVerifiedUnsuccessful(attempt) {
  return Boolean(
    attempt?.reference &&
      attempt.intentionId &&
      attempt.orderId &&
      attempt.transactionId &&
      attempt.failedAt &&
      attempt.amountPiastres &&
      attempt.currency === "EGP" &&
      attempt.outcome === "failed"
  );
}

function hasActivation(request) {
  const activation = request.activation;
  if (!activation) return false;
  return Boolean(
    activation.appliedAt ||
      activation.extraHoursApplied != null ||
      activation.addedCourses?.length ||
      activation.alreadyPresent?.length
  );
}

function retryEligibilityError(request) {
  if (
    request.paymentMethod ||
    request.paidAt ||
    request.settledCapture?.transactionId ||
    hasActivation(request)
  ) {
    return new AdvisingError(409, "ALREADY_PAID", "This request has already been paid.");
  }

  const attempts = [request.gatewayAttempt, ...(request.previousGatewayAttempts ?? [])];
  if (attempts.some((attempt) => attempt?.outcome === "verified")) {
    return new AdvisingError(409, "ALREADY_PAID", "This request has already been paid.");
  }
  if (attempts.some((attempt) => !attempt?.outcome || UNRESOLVED_OUTCOMES.has(attempt.outcome))) {
    return inProgress();
  }
  if (!isVerifiedUnsuccessful(request.gatewayAttempt)) {
    return new AdvisingError(409, "PAYMENT_NOT_AVAILABLE", "This card payment cannot be retried.");
  }
  if ((request.previousGatewayAttempts ?? []).some((attempt) => !isVerifiedUnsuccessful(attempt))) {
    return new AdvisingError(409, "PAYMENT_NOT_AVAILABLE", "This card payment cannot be retried.");
  }
  return null;
}

export function isExtraHoursGatewayRetryEligible(request) {
  if (!request) return false;
  if (request.decision != null && request.decision !== "approved") return false;
  if (request.settlementOption !== "payNow") return false;
  if (request.settlementStatus !== "failed") return false;
  return retryEligibilityError(request) == null;
}

export async function extraHoursGatewayRetryEligible(request) {
  if (!isExtraHoursGatewayRetryEligible(request)) return false;
  const settled = await ExtraHoursFinancialRecord.exists({
    requestReference: String(request._id),
    origin: "payment",
    status: { $in: ["paid", "deferred"] },
  });
  return !settled;
}

function rejectUnsafePaymentBody(body, amountSupplied) {
  if (amountSupplied) {
    throw new AdvisingError(400, "AMOUNT_NOT_ACCEPTED", "The approved amount is fixed. Do not send an amount.");
  }
  if (!body || typeof body !== "object" || Array.isArray(body)) return;

  for (const key of Object.keys(body)) {
    if (BLOCKED_BODY_FIELDS.has(key.toLowerCase())) {
      throw new AdvisingError(
        400,
        "PAYMENT_DETAILS_NOT_ACCEPTED",
        "Card numbers and passwords are not accepted here."
      );
    }
  }
}

async function assertNoSettledCharge(request) {
  const settled = await ExtraHoursFinancialRecord.findOne({
    requestReference: String(request._id),
    origin: "payment",
    status: { $in: ["paid", "deferred"] },
  })
    .select("status")
    .lean();

  if (!settled) return;
  if (settled.status === "paid") {
    throw new AdvisingError(409, "ALREADY_PAID", "This request has already been paid.");
  }
  throw new AdvisingError(409, "PAYMENT_NOT_AVAILABLE", "This request is not waiting for card payment.");
}

function statusAfterStartFailure(request) {
  if (!request) {
    return new AdvisingError(404, "REQUEST_NOT_FOUND", "Extra-hours request was not found.");
  }
  if (request.settlementStatus === "paid" || request.paymentMethod || request.paidAt) {
    return new AdvisingError(409, "ALREADY_PAID", "This request has already been paid.");
  }
  if (request.settlementStatus === PENDING || request.settlementStatus === PAID_PENDING) {
    return inProgress();
  }
  if (request.settlementStatus === "failed") {
    return retryEligibilityError(request) ?? inProgress();
  }
  return new AdvisingError(409, "PAYMENT_NOT_AVAILABLE", "This request is not waiting for card payment.");
}

function reserveFirstPayment({ request, studentId, reference, amountPiastres }) {
  return ExtraHoursRequest.findOneAndUpdate(
    {
      _id: request._id,
      student: studentId,
      decision: "approved",
      settlementOption: "payNow",
      settlementStatus: "choiceConfirmed",
      schedule: request.schedule,
      term: request.term,
      paymentMethod: null,
      gatewayAttempt: null,
    },
    {
      $set: {
        settlementStatus: PENDING,
        gatewayAttempt: {
          reference,
          amountPiastres,
          currency: "EGP",
          outcome: "pending",
        },
      },
    },
    { returnDocument: "after" }
  );
}

function reserveRetry({ request, studentId, reference, amountPiastres, archivedAttempt }) {
  return ExtraHoursRequest.findOneAndUpdate(
    {
      _id: request._id,
      student: studentId,
      decision: "approved",
      settlementOption: "payNow",
      settlementStatus: "failed",
      schedule: request.schedule,
      term: request.term,
      paymentMethod: null,
      paidAt: null,
      "activation.appliedAt": null,
      "activation.extraHoursApplied": null,
      "gatewayAttempt.reference": archivedAttempt.reference,
      "gatewayAttempt.outcome": "failed",
      "gatewayAttempt.transactionId": archivedAttempt.transactionId,
      "gatewayAttempt.orderId": archivedAttempt.orderId,
      "settledCapture.transactionId": null,
      previousGatewayAttempts: {
        $not: {
          $elemMatch: { outcome: { $in: ["pending", "unknown", "verified"] } },
        },
      },
    },
    {
      $set: {
        settlementStatus: PENDING,
        gatewayAttempt: {
          reference,
          amountPiastres,
          currency: "EGP",
          outcome: "pending",
        },
      },
      $push: { previousGatewayAttempts: archivedAttempt },
    },
    { returnDocument: "after" }
  );
}

function restoreFailedAttempt({ requestId, reference, archivedAttempt }) {
  return ExtraHoursRequest.findOneAndUpdate(
    {
      _id: requestId,
      settlementStatus: PENDING,
      "gatewayAttempt.reference": reference,
      "gatewayAttempt.intentionId": null,
      "gatewayAttempt.outcome": "pending",
    },
    {
      $set: {
        settlementStatus: "failed",
        gatewayAttempt: archivedAttempt,
      },
      $pull: { previousGatewayAttempts: { reference: archivedAttempt.reference } },
    },
    { returnDocument: "after" }
  );
}

function intentionBody({ runtime, request, student, reference, amountPiastres }) {
  return {
    amount: amountPiastres,
    currency: "EGP",
    payment_methods: [runtime.config.integrationId],
    items: [
      {
        name: "Approved extra hours",
        amount: amountPiastres,
        description: "Extra-hours payment",
        quantity: 1,
      },
    ],
    billing_data: billingData(student, runtime.config.billingPhone),
    special_reference: reference,
    notification_url: runtime.config.notificationUrl,
    redirection_url: returnUrl(runtime.config.redirectionUrl, request._id),
  };
}

export async function startExtraHoursGatewayPayment({ userId, requestId, amountSupplied, body }) {
  rejectUnsafePaymentBody(body, amountSupplied);

  const runtime = paymobRuntime();
  if (!runtime.config || typeof runtime.fetchImpl !== "function") throw notConfigured();

  const student = await requireStudent(userId);
  const request = await ownRequest(student._id, requestId);

  if (request.decision !== "approved") {
    throw new AdvisingError(409, "REQUEST_NOT_APPROVED", "Only an approved request can be paid.");
  }
  if (request.settlementOption !== "payNow") {
    throw new AdvisingError(409, "PAY_NOW_REQUIRED", "Only a pay-now request can be paid by card.");
  }
  if (request.settlementStatus === "paid") {
    throw new AdvisingError(409, "ALREADY_PAID", "This request has already been paid.");
  }
  if (request.settlementStatus === PENDING || request.settlementStatus === PAID_PENDING) {
    throw inProgress();
  }

  const retrying = request.settlementStatus === "failed";
  if (retrying) {
    const eligibilityError = retryEligibilityError(request);
    if (eligibilityError) throw eligibilityError;
    await assertNoSettledCharge(request);
  } else if (request.settlementStatus !== "choiceConfirmed") {
    throw new AdvisingError(409, "PAYMENT_NOT_AVAILABLE", "This request is not waiting for card payment.");
  }
  if (!request.schedule || !request.term) {
    throw new AdvisingError(409, "NOT_LINKED", "This request is not linked to a term and schedule.");
  }

  const amountPiastres = assertCost(request);
  const evaluation = await evaluateOwned(request);
  if (!evaluation.eligible) {
    throw new AdvisingError(
      409,
      evaluation.code || "ACTIVATION_UNAVAILABLE",
      evaluation.message || "The approved hours do not fit this schedule."
    );
  }

  const reference = `ehr_${request._id}_${crypto.randomBytes(8).toString("hex")}`;
  const archivedAttempt = retrying ? attemptSnapshot(request.gatewayAttempt) : null;
  const reserved = retrying
    ? await reserveRetry({ request, studentId: student._id, reference, amountPiastres, archivedAttempt })
    : await reserveFirstPayment({ request, studentId: student._id, reference, amountPiastres });

  if (!reserved) {
    const current = await ExtraHoursRequest.findById(request._id);
    throw statusAfterStartFailure(current);
  }

  let created;
  try {
    created = await createIntention({
      config: runtime.config,
      fetchImpl: runtime.fetchImpl,
      intention: intentionBody({ runtime, request, student, reference, amountPiastres }),
    });
  } catch (error) {
    if (error instanceof PaymobCallError && error.kind === "rejected") {
      if (archivedAttempt) {
        const restored = await restoreFailedAttempt({
          requestId: request._id,
          reference,
          archivedAttempt,
        });
        if (!restored) {
          throw new AdvisingError(
            503,
            "PAYMENT_UNKNOWN",
            "Paymob did not confirm whether the payment was created. A new payment was not started."
          );
        }
      } else {
        await ExtraHoursRequest.findOneAndUpdate(
          {
            _id: request._id,
            settlementStatus: PENDING,
            "gatewayAttempt.reference": reference,
            "gatewayAttempt.intentionId": null,
          },
          { $set: { settlementStatus: "choiceConfirmed" }, $unset: { gatewayAttempt: "" } }
        );
      }
      throw new AdvisingError(502, "GATEWAY_REJECTED", "Paymob did not start the payment. Nothing was charged.");
    }

    await ExtraHoursRequest.updateOne(
      {
        _id: request._id,
        settlementStatus: PENDING,
        "gatewayAttempt.reference": reference,
        "gatewayAttempt.intentionId": null,
      },
      { $set: { "gatewayAttempt.outcome": "unknown" } }
    );
    throw new AdvisingError(
      503,
      "PAYMENT_UNKNOWN",
      "Paymob did not confirm whether the payment was created. A new payment was not started."
    );
  }

  await ExtraHoursRequest.updateOne(
    {
      _id: request._id,
      settlementStatus: PENDING,
      "gatewayAttempt.reference": reference,
    },
    {
      $set: {
        "gatewayAttempt.intentionId": created.intentionId,
        "gatewayAttempt.orderId": created.orderId,
        "gatewayAttempt.outcome": "pending",
      },
    }
  );

  return {
    checkoutUrl: buildCheckoutUrl({
      checkoutBase: runtime.config.checkoutBase,
      publicKey: runtime.config.publicKey,
      clientSecret: created.clientSecret,
    }),
    request: publicRequest(reserved),
  };
}

function callbackResult(status, body) {
  return { status, body };
}

function transactionOf(body) {
  if (!body || typeof body !== "object" || Array.isArray(body)) return null;
  const transaction = body.obj;
  if (!transaction || typeof transaction !== "object" || Array.isArray(transaction)) return null;
  return transaction;
}

function matchesStoredAttempt(attempt, transaction, config) {
  if (!attempt?.reference) return false;
  if (transaction?.order?.merchant_order_id !== attempt.reference) return false;
  if (transaction.currency !== "EGP" || attempt.currency !== "EGP") return false;
  if (Number(transaction.amount_cents) !== Number(attempt.amountPiastres)) return false;
  if (String(transaction.integration_id) !== String(config.integrationId)) return false;
  if (transaction.id == null || transaction.id === "") return false;
  if (attempt.orderId && String(transaction.order?.id) !== String(attempt.orderId)) return false;
  return true;
}

function locateAttempt(request, reference) {
  if (!request || !reference) return null;
  if (request.gatewayAttempt?.reference === reference) {
    return { attempt: request.gatewayAttempt, current: true };
  }
  const attempt = (request.previousGatewayAttempts ?? []).find((item) => item.reference === reference);
  if (!attempt) return null;
  return { attempt, current: false };
}

async function findRequestForAttempt(reference) {
  if (!reference) return null;
  const request = await ExtraHoursRequest.findOne({
    $or: [
      { "gatewayAttempt.reference": reference },
      { "previousGatewayAttempts.reference": reference },
    ],
  });
  const located = locateAttempt(request, reference);
  if (!located) return null;
  return { request, ...located };
}

function winningTransactionId(request) {
  if (request?.settledCapture?.transactionId) return String(request.settledCapture.transactionId);
  if (
    request?.settlementStatus === "paid" &&
    request.paymentMethod === "gateway" &&
    request.gatewayAttempt?.transactionId
  ) {
    return String(request.gatewayAttempt.transactionId);
  }
  return null;
}

function captureSnapshot(attempt, transaction) {
  return {
    reference: attempt.reference,
    intentionId: attempt.intentionId,
    orderId: String(transaction.order.id),
    transactionId: String(transaction.id),
    amountPiastres: Number(attempt.amountPiastres),
    currency: "EGP",
    capturedAt: new Date(),
  };
}

async function claimCapture(request, located, transaction) {
  const transactionId = String(transaction.id);
  const orderId = String(transaction.order.id);
  const settledCapture = captureSnapshot(located.attempt, transaction);
  const filter = {
    _id: request._id,
    settlementStatus: { $in: [PENDING, PAID_PENDING, "failed"] },
    paymentMethod: null,
    $and: [
      {
        $or: [
          { "settledCapture.transactionId": { $exists: false } },
          { "settledCapture.transactionId": null },
          { "settledCapture.transactionId": transactionId },
        ],
      },
    ],
  };
  const update = {
    $set: {
      settlementStatus: PAID_PENDING,
      settledCapture,
    },
  };
  const options = { returnDocument: "after" };

  if (located.current) {
    filter["gatewayAttempt.reference"] = located.attempt.reference;
    filter["gatewayAttempt.orderId"] = orderId;
    filter.$and.push({
      $or: [
        { "gatewayAttempt.transactionId": { $exists: false } },
        { "gatewayAttempt.transactionId": null },
        { "gatewayAttempt.transactionId": transactionId },
        { settlementStatus: "failed" },
      ],
    });
    update.$set["gatewayAttempt.transactionId"] = transactionId;
    update.$set["gatewayAttempt.outcome"] = "verified";
    update.$set["gatewayAttempt.verifiedAt"] = settledCapture.capturedAt;
    update.$unset = { "gatewayAttempt.failedAt": "" };
  } else {
    filter["previousGatewayAttempts.reference"] = located.attempt.reference;
    const declineId = located.attempt.transactionId ? String(located.attempt.transactionId) : "";
    if (
      located.attempt.outcome === "failed" &&
      declineId &&
      declineId !== transactionId &&
      located.attempt.failedAt
    ) {
      update.$set["previousGatewayAttempts.$[captured].declinedTransactionId"] = declineId;
      update.$set["previousGatewayAttempts.$[captured].declinedAt"] = located.attempt.failedAt;
    }
    update.$set["previousGatewayAttempts.$[captured].transactionId"] = transactionId;
    update.$set["previousGatewayAttempts.$[captured].outcome"] = "verified";
    update.$set["previousGatewayAttempts.$[captured].verifiedAt"] = settledCapture.capturedAt;
    update.$unset = { "previousGatewayAttempts.$[captured].failedAt": "" };
    options.arrayFilters = [{ "captured.reference": located.attempt.reference }];
  }

  try {
    return await ExtraHoursRequest.findOneAndUpdate(filter, update, options);
  } catch (error) {
    if (!isDuplicateKey(error)) throw error;
    return null;
  }
}

async function recordDuplicateCapture(request, attempt, transaction) {
  const transactionId = String(transaction.id);
  if (winningTransactionId(request) === transactionId) return false;

  const recorded = await ExtraHoursRequest.findOneAndUpdate(
    {
      _id: request._id,
      "settledCapture.transactionId": { $ne: transactionId },
      "duplicateGatewayCaptures.transactionId": { $ne: transactionId },
    },
    {
      $push: {
        duplicateGatewayCaptures: {
          reference: attempt.reference,
          orderId: String(transaction.order.id),
          transactionId,
          amountPiastres: Number(transaction.amount_cents),
          currency: "EGP",
          detectedAt: new Date(),
        },
      },
    },
    { returnDocument: "after" }
  );
  return Boolean(recorded);
}

async function finalizeGatewayPayment(requestId, transactionId) {
  const session = await mongoose.startSession();
  try {
    let outcome;
    await session.withTransaction(async () => {
      const request = await ExtraHoursRequest.findById(requestId).session(session);
      if (!request) {
        throw new AdvisingError(404, "REQUEST_NOT_FOUND", "Extra-hours request was not found.");
      }
      if (request.settlementStatus === "paid" && request.paymentMethod === "gateway") {
        outcome = { already: true, request };
        return;
      }
      if (request.settlementStatus !== PAID_PENDING) {
        throw new AdvisingError(409, "PAYMENT_NOT_AVAILABLE", "This payment is not ready to finalize.");
      }
      const settledId = request.settledCapture?.transactionId;
      if (!settledId || String(settledId) !== String(transactionId)) {
        throw new AdvisingError(409, "PAYMENT_NOT_AVAILABLE", "This payment is not ready to finalize.");
      }

      assertCost(request);
      const applied = await applyActivation({
        request,
        session,
        expectedStatus: PAID_PENDING,
      });

      let financialRecord;
      try {
        [financialRecord] = await ExtraHoursFinancialRecord.create(
          [
            {
              student: request.student,
              requestReference: String(request._id),
              amount: request.totalCost,
              settlementOption: "gateway",
              transactionReference: String(transactionId),
              occurredAt: new Date(),
              status: "paid",
              origin: "payment",
            },
          ],
          { session }
        );
      } catch (error) {
        if (isDuplicateKey(error)) {
          throw new AdvisingError(409, "ALREADY_PAID", "This request has already been paid.");
        }
        throw error;
      }

      const paid = await ExtraHoursRequest.findOneAndUpdate(
        {
          _id: request._id,
          student: request.student,
          decision: "approved",
          settlementOption: "payNow",
          settlementStatus: PAID_PENDING,
          paymentMethod: null,
          schedule: request.schedule,
          term: request.term,
          "activation.schedule": applied.schedule._id,
          "settledCapture.transactionId": String(transactionId),
        },
        {
          $set: {
            settlementStatus: "paid",
            paymentMethod: "gateway",
            paidAt: applied.activation.appliedAt,
          },
        },
        { session, returnDocument: "after" }
      );

      if (!paid?.activation?.extraHoursApplied) {
        throw new AdvisingError(409, "ACTIVATION_FAILED", "The approved hours were not applied.");
      }

      const walletWrites = await WalletTransaction.countDocuments({
        relatedType: "extraHoursRequest",
        relatedId: request._id,
      }).session(session);
      if (walletWrites !== 0) {
        throw new AdvisingError(409, "ACTIVATION_FAILED", "A card payment cannot change the wallet.");
      }

      outcome = { already: false, request: paid, financialRecord };
    });
    return outcome;
  } catch (error) {
    if (isDuplicateKey(error)) {
      const current = await ExtraHoursRequest.findById(requestId);
      if (current?.settlementStatus === "paid") return { already: true, request: current };
    }
    throw error;
  } finally {
    await session.endSession();
  }
}

function isCapturingSuccess(transaction) {
  return (
    transaction.success === true &&
    transaction.pending === false &&
    transaction.has_parent_transaction === false &&
    transaction.is_refunded === false &&
    transaction.is_voided === false
  );
}

async function recordFailedCallback(request, located, transaction) {
  if (
    located.current === false ||
    request.settlementStatus !== PENDING ||
    winningTransactionId(request)
  ) {
    return callbackResult(200, { received: true, settlementStatus: request.settlementStatus });
  }

  const failed = await ExtraHoursRequest.findOneAndUpdate(
    {
      _id: request._id,
      settlementStatus: PENDING,
      "gatewayAttempt.reference": located.attempt.reference,
      "gatewayAttempt.outcome": { $ne: "verified" },
      $or: [
        { "settledCapture.transactionId": { $exists: false } },
        { "settledCapture.transactionId": null },
      ],
    },
    {
      $set: {
        settlementStatus: "failed",
        "gatewayAttempt.outcome": "failed",
        "gatewayAttempt.transactionId": String(transaction.id),
        "gatewayAttempt.failedAt": new Date(),
      },
    },
    { returnDocument: "after" }
  );

  return callbackResult(200, {
    received: true,
    settlementStatus: failed?.settlementStatus ?? request.settlementStatus,
  });
}

async function acceptCapture(request, located, transaction) {
  const transactionId = String(transaction.id);
  const winningId = winningTransactionId(request);

  if (winningId && winningId !== transactionId) {
    await recordDuplicateCapture(request, located.attempt, transaction);
    return { received: true, settlementStatus: request.settlementStatus, duplicateCapture: true };
  }
  if (request.settlementStatus === "paid" && winningId === transactionId) {
    return { received: true, settlementStatus: "paid" };
  }

  const claimed = await claimCapture(request, located, transaction);
  let current = claimed;
  if (!current) {
    current = await ExtraHoursRequest.findById(request._id);
    const settledId = winningTransactionId(current);
    if (settledId && settledId !== transactionId) {
      await recordDuplicateCapture(current, located.attempt, transaction);
      return { received: true, settlementStatus: current.settlementStatus, duplicateCapture: true };
    }
    if (current?.settlementStatus === "paid") {
      return { received: true, settlementStatus: "paid" };
    }
    if (current?.settlementStatus !== PAID_PENDING) {
      return { received: true, settlementStatus: current?.settlementStatus ?? request.settlementStatus };
    }
  }

  if (current.settlementStatus === "paid") {
    return { received: true, settlementStatus: "paid" };
  }

  try {
    const finalized = await finalizeGatewayPayment(current._id, current.settledCapture.transactionId);
    return {
      received: true,
      settlementStatus: finalized?.request?.settlementStatus ?? PAID_PENDING,
    };
  } catch (error) {
    if (error instanceof AdvisingError || transactionsUnavailable(error) || isDuplicateKey(error)) {
      const fresh = await ExtraHoursRequest.findById(current._id).select("settlementStatus");
      return {
        received: true,
        settlementStatus: fresh?.settlementStatus ?? PAID_PENDING,
      };
    }
    throw error;
  }
}

export async function handlePaymobCallback({ body, hmac }) {
  const runtime = paymobRuntime();
  if (!runtime.config) {
    return callbackResult(503, {
      error: { code: "GATEWAY_NOT_CONFIGURED", message: "Card payment is not configured." },
    });
  }

  const transaction = transactionOf(body);
  if (!transaction) {
    return callbackResult(400, {
      error: { code: "INVALID_CALLBACK", message: "The payment callback is missing a transaction." },
    });
  }

  const provided = Array.isArray(hmac) ? "" : hmac;
  if (!verifyTransactionHmac(transaction, provided, runtime.config.hmacSecret)) {
    return callbackResult(401, {
      error: { code: "INVALID_SIGNATURE", message: "The payment callback signature is invalid." },
    });
  }

  const reference = transaction.order?.merchant_order_id;
  const located = await findRequestForAttempt(reference);

  if (!located || !matchesStoredAttempt(located.attempt, transaction, runtime.config)) {
    return callbackResult(422, {
      error: {
        code: "UNCORRELATED_CALLBACK",
        message: "The payment callback does not match a stored attempt.",
      },
    });
  }

  const { request } = located;

  if (transaction.pending === true) {
    return callbackResult(200, { received: true, settlementStatus: request.settlementStatus });
  }

  if (transaction.success !== true && transaction.success !== false) {
    return callbackResult(422, {
      error: { code: "UNCORRELATED_CALLBACK", message: "The payment callback result is not final." },
    });
  }

  if (transaction.pending !== false) {
    return callbackResult(200, { received: true, settlementStatus: request.settlementStatus });
  }

  if (transaction.success === false) {
    const failedResult = await recordFailedCallback(request, located, transaction);
    // Requirement 117: the student hears that the payment failed (once per transaction)
    if (failedResult?.body?.settlementStatus === "failed") {
      await notifyOnce(request.student, `extraHoursPaymentFailed:${request._id}:${transaction.id}`, {
        title: "Extra-hours payment failed",
        message: "Your card payment for the approved extra hours did not go through. You can retry the payment from the Extra hours page.",
        type: "extraHoursPaymentFailed",
        link: "/my/extra-hours",
      });
    }
    return failedResult;
  }

  if (!isCapturingSuccess(transaction)) {
    return callbackResult(200, { received: true, settlementStatus: request.settlementStatus });
  }

  const accepted = await acceptCapture(request, located, transaction);

  if (accepted?.settlementStatus === "paid" && !accepted.duplicateCapture) {
    await notifyOnce(request.student, `extraHoursPaid:${request._id}:${transaction.id}`, {
      title: "Extra-hours payment received",
      message: "Your card payment for the approved extra hours was successful and the hours are now active.",
      type: "extraHoursPaid",
      link: "/my/financial-history",
    });
  }

  return callbackResult(200, accepted);
}

export async function getExtraHoursGatewayStatus({ userId, requestId }) {
  const student = await requireStudent(userId);
  const request = await ownRequest(student._id, requestId);

  let current = request;
  const recoveryId = current.settledCapture?.transactionId || current.gatewayAttempt?.transactionId;
  if (current.settlementStatus === PAID_PENDING && recoveryId) {
    try {
      const finalized = await finalizeGatewayPayment(current._id, recoveryId);
      current = finalized?.request ?? current;
    } catch {
      current = await ExtraHoursRequest.findById(request._id);
    }
  }

  return {
    requestId: String(current._id),
    amount: current.totalCost,
    settlementStatus: current.settlementStatus,
    paymentMethod: current.paymentMethod ?? null,
    activationApplied: Boolean(current.activation?.appliedAt),
    retryEligible: await extraHoursGatewayRetryEligible(current),
  };
}
