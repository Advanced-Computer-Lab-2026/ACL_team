import mongoose from "mongoose";
import crypto from "node:crypto";

import Course from "../models/Course.js";
import ExtraHoursFinancialRecord from "../models/ExtraHoursFinancialRecord.js";
import ExtraHoursRequest from "../models/ExtraHoursRequest.js";
import StudentSchedule from "../models/StudentSchedule.js";
import User from "../models/User.js";
import WalletTransaction from "../models/WalletTransaction.js";
import { AdvisingError } from "./advisingService.js";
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
*/

const PENDING = "gatewayPending";
const PAID_PENDING = "gatewayPaidPendingActivation";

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

function statusAfterStartFailure(request) {
  if (request.settlementStatus === "paid") {
    return new AdvisingError(409, "ALREADY_PAID", "This request has already been paid.");
  }
  if (request.settlementStatus === PENDING || request.settlementStatus === PAID_PENDING) {
    return inProgress();
  }
  if (request.settlementStatus === "failed") {
    return new AdvisingError(
      409,
      "GATEWAY_RETRY_UNAVAILABLE",
      "This card payment did not succeed. Retry is not available yet."
    );
  }
  return new AdvisingError(409, "PAYMENT_NOT_AVAILABLE", "This request is not waiting for card payment.");
}

export async function startExtraHoursGatewayPayment({ userId, requestId, amountSupplied }) {
  if (amountSupplied) {
    throw new AdvisingError(400, "AMOUNT_NOT_ACCEPTED", "The approved amount is fixed. Do not send an amount.");
  }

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
  if (request.settlementStatus === "failed") {
    throw new AdvisingError(
      409,
      "GATEWAY_RETRY_UNAVAILABLE",
      "This card payment did not succeed. Retry is not available yet."
    );
  }
  if (request.settlementStatus !== "choiceConfirmed") {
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
  const reserved = await ExtraHoursRequest.findOneAndUpdate(
    {
      _id: request._id,
      student: student._id,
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

  if (!reserved) {
    const current = await ExtraHoursRequest.findById(request._id);
    throw statusAfterStartFailure(current);
  }

  let created;
  try {
    created = await createIntention({
      config: runtime.config,
      fetchImpl: runtime.fetchImpl,
      intention: {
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
      },
    });
  } catch (error) {
    if (error instanceof PaymobCallError && error.kind === "rejected") {
      await ExtraHoursRequest.findOneAndUpdate(
        {
          _id: request._id,
          settlementStatus: PENDING,
          "gatewayAttempt.reference": reference,
          "gatewayAttempt.intentionId": null,
        },
        { $set: { settlementStatus: "choiceConfirmed" }, $unset: { gatewayAttempt: "" } }
      );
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

function matchesAttempt(request, transaction, config) {
  const attempt = request.gatewayAttempt;
  if (!attempt?.reference) return false;
  if (transaction?.order?.merchant_order_id !== attempt.reference) return false;
  if (transaction.currency !== "EGP" || attempt.currency !== "EGP") return false;
  if (Number(transaction.amount_cents) !== Number(attempt.amountPiastres)) return false;
  if (String(transaction.integration_id) !== String(config.integrationId)) return false;
  if (transaction.id == null || transaction.id === "") return false;
  if (attempt.orderId && String(transaction.order?.id) !== String(attempt.orderId)) return false;
  return true;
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
      if (String(request.gatewayAttempt?.transactionId) !== String(transactionId)) {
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
          "gatewayAttempt.transactionId": String(transactionId),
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

async function recordVerifiedPayment(request, transaction) {
  const transactionId = String(transaction.id);
  const orderId = String(transaction.order?.id ?? "");
  try {
    const updated = await ExtraHoursRequest.findOneAndUpdate(
      {
        _id: request._id,
        "gatewayAttempt.reference": request.gatewayAttempt.reference,
        "gatewayAttempt.orderId": orderId,
        settlementStatus: { $in: [PENDING, PAID_PENDING, "failed"] },
        $or: [
          { "gatewayAttempt.transactionId": { $exists: false } },
          { "gatewayAttempt.transactionId": null },
          { "gatewayAttempt.transactionId": transactionId },
          // A later capture on this order uses a different transaction id.
          // Only a failed attempt may be replaced. A verified capture may not.
          { settlementStatus: "failed" },
        ],
      },
      {
        $set: {
          settlementStatus: PAID_PENDING,
          "gatewayAttempt.transactionId": transactionId,
          "gatewayAttempt.outcome": "verified",
          "gatewayAttempt.verifiedAt": new Date(),
        },
        $unset: { "gatewayAttempt.failedAt": "" },
      },
      { returnDocument: "after" }
    );
    if (updated) return updated;
  } catch (error) {
    if (!isDuplicateKey(error)) throw error;
  }
  return ExtraHoursRequest.findById(request._id);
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
  const request = reference
    ? await ExtraHoursRequest.findOne({ "gatewayAttempt.reference": reference })
    : null;

  if (!request || !matchesAttempt(request, transaction, runtime.config)) {
    return callbackResult(422, {
      error: {
        code: "UNCORRELATED_CALLBACK",
        message: "The payment callback does not match a stored attempt.",
      },
    });
  }

  if (request.settlementStatus === "paid") {
    return callbackResult(200, { received: true, settlementStatus: "paid" });
  }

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
    if (request.settlementStatus !== PENDING) {
      return callbackResult(200, { received: true, settlementStatus: request.settlementStatus });
    }

    const failed = await ExtraHoursRequest.findOneAndUpdate(
      {
        _id: request._id,
        settlementStatus: PENDING,
        "gatewayAttempt.reference": request.gatewayAttempt.reference,
        "gatewayAttempt.outcome": { $ne: "verified" },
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

  if (!isCapturingSuccess(transaction)) {
    return callbackResult(200, { received: true, settlementStatus: request.settlementStatus });
  }

  const verified = await recordVerifiedPayment(request, transaction);
  if (!verified || verified.settlementStatus === "paid") {
    return callbackResult(200, { received: true, settlementStatus: verified?.settlementStatus ?? "paid" });
  }
  if (verified.settlementStatus !== PAID_PENDING) {
    return callbackResult(200, { received: true, settlementStatus: verified.settlementStatus });
  }

  try {
    const finalized = await finalizeGatewayPayment(verified._id, transaction.id);
    return callbackResult(200, {
      received: true,
      settlementStatus: finalized?.request?.settlementStatus ?? PAID_PENDING,
    });
  } catch (error) {
    if (error instanceof AdvisingError || transactionsUnavailable(error) || isDuplicateKey(error)) {
      const current = await ExtraHoursRequest.findById(verified._id).select("settlementStatus");
      return callbackResult(200, {
        received: true,
        settlementStatus: current?.settlementStatus ?? PAID_PENDING,
      });
    }
    throw error;
  }
}

export async function getExtraHoursGatewayStatus({ userId, requestId }) {
  const student = await requireStudent(userId);
  const request = await ownRequest(student._id, requestId);

  let current = request;
  if (current.settlementStatus === PAID_PENDING && current.gatewayAttempt?.transactionId) {
    try {
      const finalized = await finalizeGatewayPayment(current._id, current.gatewayAttempt.transactionId);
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
  };
}
