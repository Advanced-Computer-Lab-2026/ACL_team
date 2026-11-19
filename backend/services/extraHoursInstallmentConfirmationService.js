import mongoose from "mongoose";

import ExtraHoursFinancialRecord from "../models/ExtraHoursFinancialRecord.js";
import ExtraHoursRequest from "../models/ExtraHoursRequest.js";
import User from "../models/User.js";
import { AdvisingError } from "./advisingService.js";
import { notifyStudent } from "./notificationService.js";
import { applyActivation } from "./extraHoursActivationService.js";
import { NEXT_INSTALLMENT_LABEL } from "./extraHoursScheduleLinkService.js";

/*
| Requirement 92, checkpoint 2.
| Confirm a next-installment choice: one outstanding deferred charge and the
| approved hours and courses, in a single transaction.
| The wallet is not debited and Paymob is not called.
| installmentClaimed exists only inside the transaction. A rollback restores
| choiceConfirmed and leaves no charge or activation.
*/

const BLOCKED_BODY_FIELDS = new Set([
  "method",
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

function alreadyConfirmed() {
  return new AdvisingError(
    409,
    "ALREADY_CONFIRMED",
    "This next installment was already confirmed."
  );
}

function rejectUnsafeBody(body) {
  if (Object.prototype.hasOwnProperty.call(body, "amount")) {
    throw new AdvisingError(
      400,
      "AMOUNT_NOT_ACCEPTED",
      "The approved amount is fixed. Do not send an amount."
    );
  }

  for (const key of Object.keys(body)) {
    if (BLOCKED_BODY_FIELDS.has(key.toLowerCase())) {
      throw new AdvisingError(
        400,
        "PAYMENT_DETAILS_NOT_ACCEPTED",
        "Card numbers, passwords, and payment methods are not accepted here."
      );
    }
  }
}

function assertApprovedAmount(request) {
  const hoursCost = (request.items ?? []).reduce(
    (sum, item) => sum + Number(item.hours) * Number(item.pricePerHour),
    0
  );
  const subtotal = (request.items ?? []).reduce((sum, item) => sum + Number(item.subtotal), 0);

  if (hoursCost !== request.totalCost || subtotal !== request.totalCost || request.totalCost < 0.01) {
    throw new AdvisingError(
      409,
      "COST_MISMATCH",
      "The itemized cost does not match the approved total."
    );
  }

  return request.totalCost;
}

function publicCourse(row) {
  return {
    courseId: row.course ? String(row.course) : null,
    courseCode: row.courseCode ?? "",
    creditHours: row.creditHours ?? null,
  };
}

function publicRequest(request) {
  const confirmation = request.deferredConfirmation;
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
    activation: request.activation
      ? {
          scheduleId: request.activation.schedule ? String(request.activation.schedule) : null,
          extraHoursApplied: request.activation.extraHoursApplied ?? null,
          appliedAt: request.activation.appliedAt ?? null,
          addedCourses: (request.activation.addedCourses ?? []).map(publicCourse),
          alreadyPresent: (request.activation.alreadyPresent ?? []).map(publicCourse),
        }
      : null,
    deferredConfirmation: confirmation
      ? {
          financialRecordId: confirmation.financialRecord ? String(confirmation.financialRecord) : null,
          deferredChargeReference: confirmation.deferredChargeReference,
          installmentLabel: confirmation.installmentLabel,
          amount: confirmation.amount,
          confirmedAt: confirmation.confirmedAt,
        }
      : null,
  };
}

async function confirmInside({ userId, requestId, session }) {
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
      "Only an advising student can confirm a next installment."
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
    throw new AdvisingError(409, "REQUEST_NOT_APPROVED", "Only an approved request can be confirmed.");
  }

  if (request.settlementOption !== "nextInstallment") {
    throw new AdvisingError(
      409,
      "INSTALLMENT_CHOICE_REQUIRED",
      "Only a next-installment request can be confirmed."
    );
  }

  if (request.settlementStatus === "deferredToNextInstallment") {
    throw alreadyConfirmed();
  }

  if (request.settlementStatus !== "choiceConfirmed") {
    throw new AdvisingError(
      409,
      "CONFIRMATION_NOT_AVAILABLE",
      "This request is not waiting for installment confirmation."
    );
  }

  if (!request.schedule || !request.term) {
    throw new AdvisingError(409, "NOT_LINKED", "This request is not linked to a term and schedule.");
  }

  if (request.paymentMethod || request.paidAt || request.gatewayAttempt?.reference) {
    throw new AdvisingError(
      409,
      "CONFIRMATION_NOT_AVAILABLE",
      "This request is not waiting for installment confirmation."
    );
  }

  const amount = assertApprovedAmount(request);
  const walletBalance = student.walletBalance ?? 0;

  const claimed = await ExtraHoursRequest.findOneAndUpdate(
    {
      _id: request._id,
      student: student._id,
      decision: "approved",
      settlementOption: "nextInstallment",
      settlementStatus: "choiceConfirmed",
      schedule: request.schedule,
      term: request.term,
      paymentMethod: null,
      paidAt: null,
      "gatewayAttempt.reference": null,
    },
    { $set: { settlementStatus: "installmentClaimed" } },
    { session, returnDocument: "after" }
  );

  if (!claimed) {
    throw alreadyConfirmed();
  }

  const confirmedAt = new Date();
  const deferredChargeReference = `CHG-${new mongoose.Types.ObjectId().toString()}`;
  let financialRecord;

  try {
    [financialRecord] = await ExtraHoursFinancialRecord.create(
      [
        {
          student: student._id,
          requestReference: String(request._id),
          amount,
          settlementOption: "deferred",
          deferredChargeReference,
          installmentLabel: NEXT_INSTALLMENT_LABEL,
          occurredAt: confirmedAt,
          status: "deferred",
          origin: "payment",
        },
      ],
      { session }
    );
  } catch (error) {
    if (isDuplicateKey(error)) throw alreadyConfirmed();
    throw error;
  }

  const applied = await applyActivation({
    request: claimed,
    session,
    expectedStatus: "installmentClaimed",
    expectedOption: "nextInstallment",
  });

  const confirmed = await ExtraHoursRequest.findOneAndUpdate(
    {
      _id: request._id,
      student: student._id,
      decision: "approved",
      settlementOption: "nextInstallment",
      settlementStatus: "installmentClaimed",
      paymentMethod: null,
      paidAt: null,
      "gatewayAttempt.reference": null,
      schedule: claimed.schedule,
      term: claimed.term,
      "activation.schedule": applied.schedule._id,
    },
    {
      $set: {
        settlementStatus: "deferredToNextInstallment",
        deferredConfirmation: {
          financialRecord: financialRecord._id,
          deferredChargeReference,
          installmentLabel: NEXT_INSTALLMENT_LABEL,
          amount,
          confirmedAt,
        },
      },
    },
    { session, returnDocument: "after" }
  );

  if (!confirmed?.activation?.extraHoursApplied) {
    throw new AdvisingError(409, "ACTIVATION_FAILED", "The approved hours were not applied.");
  }

  const unchangedStudent = await User.findById(student._id).select("walletBalance").session(session);
  if ((unchangedStudent?.walletBalance ?? 0) !== walletBalance) {
    throw new AdvisingError(409, "WALLET_UNCHANGED", "The wallet balance changed during confirmation.");
  }

  return {
    request: publicRequest(confirmed),
    walletBalance,
    financialRecord: {
      id: String(financialRecord._id),
      amount: financialRecord.amount,
      origin: financialRecord.origin,
      settlementOption: financialRecord.settlementOption,
      status: financialRecord.status,
      requestReference: financialRecord.requestReference,
      deferredChargeReference: financialRecord.deferredChargeReference,
      installmentLabel: financialRecord.installmentLabel,
      occurredAt: financialRecord.occurredAt,
    },
  };
}

export async function confirmExtraHoursInstallment({ userId, requestId, body = {} }) {
  rejectUnsafeBody(body);

  const session = await mongoose.startSession();
  try {
    let outcome;
    await session.withTransaction(async () => {
      outcome = await confirmInside({ userId, requestId, session });
    });
    await notifyStudent(userId, "advising", {
      title: "Extra hours added to your next installment",
      message: `EGP ${outcome.financialRecord.amount} will be added to your next university installment (${outcome.financialRecord.deferredChargeReference}). Your approved extra hours are now active.`,
      type: "extraHoursDeferred",
      link: "/my/financial-history",
    });
    return outcome;
  } catch (error) {
    if (error instanceof AdvisingError) throw error;
    if (isDuplicateKey(error)) throw alreadyConfirmed();
    if (transactionsUnavailable(error)) {
      throw new AdvisingError(
        503,
        "TRANSACTIONS_UNAVAILABLE",
        "Installment confirmation needs a database transaction and was not started."
      );
    }
    throw error;
  } finally {
    await session.endSession();
  }
}
