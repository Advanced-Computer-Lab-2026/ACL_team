import mongoose from "mongoose";

import ExtraHoursFinancialRecord from "../models/ExtraHoursFinancialRecord.js";
import ExtraHoursRequest from "../models/ExtraHoursRequest.js";
import User from "../models/User.js";
import WalletTransaction from "../models/WalletTransaction.js";
import { AdvisingError } from "./advisingService.js";
import { notifyStudent } from "./notificationService.js";
import { applyActivation, loadActivation } from "./extraHoursActivationService.js";

/*
| Requirement 91, checkpoint 3.
| Pay an approved extra-hours request from the student wallet.
| The debit, financial record, course additions, and paid status commit
| together. A gateway method is rejected here.
*/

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

function duplicatePayment() {
  return new AdvisingError(409, "ALREADY_PAID", "This request has already been paid.");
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

async function payInside({ userId, requestId, session }) {
  if (!userId || !mongoose.isValidObjectId(userId)) {
    throw new AdvisingError(401, "UNAUTHENTICATED", "You need to be signed in.");
  }

  const student = await User.findOne({
    _id: userId,
    role: "student",
    studentType: "advising",
    active: true,
  })
    .select("_id walletBalance")
    .session(session);

  if (!student) {
    throw new AdvisingError(
      403,
      "ADVISING_STUDENT_ONLY",
      "Only an advising student can pay an extra-hours request."
    );
  }

  if (!mongoose.isValidObjectId(requestId)) {
    throw new AdvisingError(400, "INVALID_REQUEST_ID", "Invalid request ID.");
  }

  const request = await ExtraHoursRequest.findById(requestId).session(session);
  if (!request || String(request.student) !== String(student._id)) {
    throw new AdvisingError(404, "REQUEST_NOT_FOUND", "Extra-hours request was not found.");
  }

  if (request.decision !== "approved") {
    throw new AdvisingError(409, "REQUEST_NOT_APPROVED", "Only an approved request can be paid.");
  }

  if (request.settlementOption !== "payNow") {
    throw new AdvisingError(409, "PAY_NOW_REQUIRED", "Only a pay-now request can be paid from the wallet.");
  }

  if (request.settlementStatus === "paid") {
    throw duplicatePayment();
  }

  if (request.settlementStatus !== "choiceConfirmed") {
    throw new AdvisingError(
      409,
      "PAYMENT_NOT_AVAILABLE",
      "This request is not waiting for wallet payment."
    );
  }

  if (!request.schedule || !request.term) {
    throw new AdvisingError(409, "NOT_LINKED", "This request is not linked to a term and schedule.");
  }

  const hoursCost = itemizedHoursCost(request);
  const subtotal = itemizedSubtotal(request);
  if (hoursCost !== request.totalCost || subtotal !== request.totalCost || request.totalCost < 0.01) {
    throw new AdvisingError(
      409,
      "COST_MISMATCH",
      "The itemized cost does not match the approved total."
    );
  }

  if ((student.walletBalance ?? 0) < request.totalCost) {
    throw new AdvisingError(
      409,
      "INSUFFICIENT_BALANCE",
      `Your wallet balance is not enough to pay EGP ${request.totalCost}.`
    );
  }

  const claimed = await ExtraHoursRequest.findOneAndUpdate(
    {
      _id: request._id,
      student: student._id,
      decision: "approved",
      settlementOption: "payNow",
      settlementStatus: "choiceConfirmed",
      schedule: request.schedule,
      term: request.term,
      paymentMethod: null,
    },
    { $set: { paymentMethod: "wallet" } },
    { session, returnDocument: "after" }
  );

  if (!claimed) {
    throw duplicatePayment();
  }

  const checked = await loadActivation({ request: claimed, session });
  if (!checked.evaluation.eligible) {
    throw new AdvisingError(
      409,
      checked.evaluation.code,
      checked.evaluation.message
    );
  }

  const debited = await User.findOneAndUpdate(
    { _id: student._id, walletBalance: { $gte: request.totalCost } },
    { $inc: { walletBalance: -request.totalCost } },
    { session, returnDocument: "after" }
  );

  if (!debited) {
    throw new AdvisingError(
      409,
      "INSUFFICIENT_BALANCE",
      `Your wallet balance is not enough to pay EGP ${request.totalCost}.`
    );
  }

  let debit;
  try {
    [debit] = await WalletTransaction.create(
      [
        {
          student: student._id,
          type: "debit",
          amount: request.totalCost,
          description: "Extra-hours payment from wallet",
          balanceAfter: debited.walletBalance,
          relatedType: "extraHoursRequest",
          relatedId: request._id,
        },
      ],
      { session }
    );
  } catch (error) {
    if (isDuplicateKey(error)) throw duplicatePayment();
    throw error;
  }

  let financialRecord;
  try {
    [financialRecord] = await ExtraHoursFinancialRecord.create(
      [
        {
          student: student._id,
          requestReference: String(request._id),
          amount: request.totalCost,
          settlementOption: "wallet",
          transactionReference: String(debit._id),
          occurredAt: new Date(),
          status: "paid",
          origin: "payment",
        },
      ],
      { session }
    );
  } catch (error) {
    if (isDuplicateKey(error)) throw duplicatePayment();
    throw error;
  }

  const applied = await applyActivation({ request: claimed, session });

  const paid = await ExtraHoursRequest.findOneAndUpdate(
    {
      _id: request._id,
      student: student._id,
      decision: "approved",
      settlementOption: "payNow",
      settlementStatus: "choiceConfirmed",
      paymentMethod: "wallet",
      schedule: claimed.schedule,
      term: claimed.term,
      "activation.schedule": applied.schedule._id,
    },
    { $set: { settlementStatus: "paid", paidAt: applied.activation.appliedAt } },
    { session, returnDocument: "after" }
  );

  if (!paid?.activation?.extraHoursApplied) {
    throw new AdvisingError(
      409,
      "ACTIVATION_FAILED",
      "The approved hours were not applied."
    );
  }

  return {
    request: publicRequest(paid),
    walletBalance: debited.walletBalance,
    debit: {
      id: String(debit._id),
      amount: debit.amount,
      balanceAfter: debit.balanceAfter,
      relatedId: String(debit.relatedId),
    },
    financialRecord: {
      id: String(financialRecord._id),
      amount: financialRecord.amount,
      origin: financialRecord.origin,
      settlementOption: financialRecord.settlementOption,
      status: financialRecord.status,
      requestReference: financialRecord.requestReference,
      transactionReference: financialRecord.transactionReference,
    },
  };
}

export async function payExtraHoursWithWallet({ userId, requestId, method, amountSupplied }) {
  if (amountSupplied) {
    throw new AdvisingError(
      400,
      "AMOUNT_NOT_ACCEPTED",
      "The approved amount is fixed. Do not send an amount."
    );
  }

  if (method === "gateway") {
    throw new AdvisingError(
      409,
      "GATEWAY_NOT_AVAILABLE",
      "Sandbox gateway payment is not available yet."
    );
  }

  if (method !== "wallet") {
    throw new AdvisingError(400, "INVALID_PAYMENT_METHOD", "Choose wallet payment.");
  }

  const session = await mongoose.startSession();
  try {
    let outcome;
    await session.withTransaction(async () => {
      outcome = await payInside({ userId, requestId, session });
    });
    await notifyStudent(userId, "advising", {
      title: "Extra-hours payment received",
      message: `EGP ${outcome.debit.amount} was paid from your wallet (reference ${outcome.financialRecord.transactionReference}). Your approved extra hours are now active.`,
      type: "extraHoursPaid",
      link: "/my/financial-history",
    });
    return outcome;
  } catch (error) {
    if (error instanceof AdvisingError) throw error;
    if (isDuplicateKey(error)) throw duplicatePayment();
    if (transactionsUnavailable(error)) {
      throw new AdvisingError(
        503,
        "TRANSACTIONS_UNAVAILABLE",
        "Wallet payment needs a database transaction and was not started."
      );
    }
    throw error;
  } finally {
    await session.endSession();
  }
}
