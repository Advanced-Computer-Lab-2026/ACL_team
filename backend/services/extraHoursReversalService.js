import mongoose from "mongoose";

import ExtraHoursFinancialRecord from "../models/ExtraHoursFinancialRecord.js";
import ExtraHoursRequest from "../models/ExtraHoursRequest.js";
import StudentSchedule from "../models/StudentSchedule.js";
import User from "../models/User.js";
import WalletTransaction from "../models/WalletTransaction.js";
import { AdvisingError } from "./advisingService.js";
import { notifyStudent } from "./notificationService.js";
import { notifyActiveCoordinators, safelyNotify } from "./inAppNotificationService.js";
import { loadExtraHoursReversalEligibility } from "./extraHoursReversalEligibility.js";

/*
| Requirement 102, checkpoint 2.
| Reverse one eligible extra-hours charge in a single transaction.
| A paid wallet or gateway charge is credited to the student wallet once.
| An unpaid deferred charge is cancelled and does not move the wallet.
| Gateway captures stay as history. This service does not call Paymob.
*/

const CREDIT_DESCRIPTION = "Refund of extra-hours payment";
const PAID_NOTE = "Refunded the approved amount to the student wallet.";
const DEFERRED_NOTE = "Cancelled the unpaid deferred charge. The wallet was not credited.";
const ACTOR_ROLES = new Set(["coordinator", "administrator"]);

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

function idOf(value) {
  if (value == null || value === "") return "";
  if (typeof value === "string") return value;
  if (typeof value.toHexString === "function") return value.toHexString();
  if (typeof value === "object" && value._id != null) return idOf(value._id);
  return "";
}

function sameId(left, right) {
  const a = idOf(left).toLowerCase();
  const b = idOf(right).toLowerCase();
  return a !== "" && a === b;
}

function sameNumber(left, right) {
  const a = Number(left);
  const b = Number(right);
  return Number.isFinite(a) && Number.isFinite(b) && a === b;
}

function idList(values) {
  return (values ?? []).map((value) => idOf(value).toLowerCase()).filter(Boolean);
}

function objectIds(values) {
  return values.map((value) => new mongoose.Types.ObjectId(value));
}

function piastresOf(amount) {
  const number = Number(amount);
  if (!Number.isFinite(number) || number <= 0) return null;
  const [whole, frac] = number.toFixed(2).split(".");
  const piastres = Number(whole) * 100 + Number(frac);
  if (!Number.isSafeInteger(piastres) || piastres < 1) return null;
  if (Math.abs(number - piastres / 100) > 0.001) return null;
  return piastres;
}

function alreadyReversed() {
  return new AdvisingError(409, "ALREADY_REVERSED", "This charge has already been reversed.");
}

function reversalConflict() {
  return new AdvisingError(409, "REVERSAL_CONFLICT", "This charge changed before the reversal could finish.");
}

function scheduleChanged() {
  return new AdvisingError(409, "SCHEDULE_CHANGED", "The schedule changed before the reversal could finish.");
}

function debitMismatch() {
  return new AdvisingError(409, "WALLET_DEBIT_MISMATCH", "The original wallet debit does not match this charge.");
}

function captureMismatch() {
  return new AdvisingError(
    409,
    "GATEWAY_CAPTURE_MISMATCH",
    "The stored payment capture does not match this charge."
  );
}

function unexpectedWallet() {
  return new AdvisingError(409, "UNEXPECTED_WALLET_ACTIVITY", "This charge does not match the wallet history.");
}

function unavailable() {
  return new AdvisingError(
    503,
    "TRANSACTIONS_UNAVAILABLE",
    "Reversal needs a database transaction and was not started."
  );
}

function requireActor(actor) {
  if (!mongoose.isValidObjectId(actor?._id)) {
    throw new AdvisingError(401, "UNAUTHENTICATED", "You need to be signed in.");
  }
  if (!ACTOR_ROLES.has(actor.role)) {
    throw new AdvisingError(403, "FORBIDDEN", "You do not have access to this page.");
  }
  return new mongoose.Types.ObjectId(String(actor._id));
}

function refusalError(result) {
  if (result.code === "ALREADY_REVERSED") return alreadyReversed();
  const status = result.code === "FINANCIAL_RECORD_NOT_FOUND" ? 404 : 409;
  return new AdvisingError(status, result.code, result.message);
}

async function walletRows(requestId, session) {
  return WalletTransaction.find({
    relatedType: "extraHoursRequest",
    relatedId: requestId,
  }).session(session);
}

async function assertNoCredit(rows) {
  if (rows.some((row) => row.type === "credit")) throw alreadyReversed();
}

async function assertWalletDebit({ record, request, session }) {
  const rows = await walletRows(request._id, session);
  await assertNoCredit(rows);
  const debits = rows.filter((row) => row.type === "debit");
  if (debits.length !== 1) throw debitMismatch();

  const debit = debits[0];
  const matches =
    sameId(debit.student, request.student) &&
    sameId(debit.student, record.student) &&
    sameId(debit.relatedId, request._id) &&
    sameNumber(debit.amount, record.amount) &&
    sameNumber(debit.amount, request.totalCost) &&
    idOf(debit) === String(record.transactionReference);
  if (!matches) throw debitMismatch();
  return debit;
}

async function assertGatewayCapture({ record, request, session }) {
  const rows = await walletRows(request._id, session);
  await assertNoCredit(rows);
  if (rows.some((row) => row.type === "debit")) throw unexpectedWallet();

  const capture = request.settledCapture;
  const piastres = piastresOf(record.amount);
  const matches =
    capture &&
    piastres != null &&
    piastres === piastresOf(request.totalCost) &&
    String(capture.transactionId ?? "") === String(record.transactionReference) &&
    Number(capture.amountPiastres) === piastres &&
    capture.currency === "EGP" &&
    sameId(request, record.requestReference);
  if (!matches) throw captureMismatch();
}

async function assertDeferredWallet({ request, student, session }) {
  const rows = await walletRows(request._id, session);
  if (rows.length !== 0) throw unexpectedWallet();
  const current = await User.findById(student._id).select("walletBalance").session(session).lean();
  if (!current || !sameNumber(current.walletBalance, student.walletBalance)) throw unexpectedWallet();
  return Number(current.walletBalance ?? 0);
}

async function claimRecord(record, actorId, session) {
  const status = record.status === "deferred" ? "cancelled" : "refunded";
  const claimed = await ExtraHoursFinancialRecord.findOneAndUpdate(
    {
      _id: record._id,
      origin: "payment",
      status: record.status,
      settlementOption: record.settlementOption,
      amount: record.amount,
      student: record.student,
      requestReference: record.requestReference,
      reversedAt: null,
    },
    {
      $set: {
        status,
        reversedAt: new Date(),
        reversalNote: status === "refunded" ? PAID_NOTE : DEFERRED_NOTE,
        reversedBy: actorId,
      },
    },
    { session, returnDocument: "after" }
  );

  if (!claimed) {
    const current = await ExtraHoursFinancialRecord.findById(record._id).session(session).select("status reversedAt").lean();
    if (current?.status === "refunded" || current?.status === "cancelled" || current?.reversedAt) {
      throw alreadyReversed();
    }
    throw reversalConflict();
  }

  if (
    claimed.transactionReference !== record.transactionReference ||
    claimed.deferredChargeReference !== record.deferredChargeReference ||
    !sameId(claimed.reversedBy, actorId)
  ) {
    throw reversalConflict();
  }

  return claimed;
}

async function claimRequest(request, session) {
  const settlementStatus = request.settlementStatus === "deferredToNextInstallment" ? "cancelled" : "refunded";
  const updated = await ExtraHoursRequest.findOneAndUpdate(
    {
      _id: request._id,
      student: request.student,
      decision: "approved",
      settlementOption: request.settlementOption,
      settlementStatus: request.settlementStatus,
      schedule: request.schedule,
      term: request.term,
      "activation.schedule": request.activation.schedule,
      "activation.appliedAt": request.activation.appliedAt,
    },
    { $set: { settlementStatus } },
    { session, returnDocument: "after" }
  );

  if (!updated?.activation?.appliedAt) throw reversalConflict();

  const beforeAdded = idList((request.activation.addedCourses ?? []).map((row) => row.course));
  const afterAdded = idList((updated.activation.addedCourses ?? []).map((row) => row.course));
  const beforePresent = idList((request.activation.alreadyPresent ?? []).map((row) => row.course));
  const afterPresent = idList((updated.activation.alreadyPresent ?? []).map((row) => row.course));
  if (beforeAdded.join(",") !== afterAdded.join(",") || beforePresent.join(",") !== afterPresent.join(",")) {
    throw reversalConflict();
  }
  if (idOf(updated.decidedBy) !== idOf(request.decidedBy)) throw reversalConflict();
  if ((updated.paymentMethod ?? null) !== (request.paymentMethod ?? null)) throw reversalConflict();
  if (String(updated.paidAt ?? "") !== String(request.paidAt ?? "")) throw reversalConflict();
  if (String(updated.settledCapture?.transactionId ?? "") !== String(request.settledCapture?.transactionId ?? "")) {
    throw reversalConflict();
  }

  return updated;
}

async function revokeSchedule({ schedule, eligibility, session }) {
  const removable = eligibility.removableCourseIds.map((value) => value.toLowerCase());
  const preserved = new Set([
    ...eligibility.preservedByOtherActivation.map((course) => course.courseId.toLowerCase()),
    ...eligibility.preservedAlreadyPresent.map((course) => course.courseId.toLowerCase()),
  ]);
  if (removable.some((courseId) => preserved.has(courseId))) {
    throw new AdvisingError(409, "INCONSISTENT_ACTIVATION", "The courses to remove are not safe.");
  }

  const beforeCourses = idList(schedule.courses);
  const removableSet = new Set(removable);
  if (removable.some((courseId) => !beforeCourses.includes(courseId))) throw scheduleChanged();

  const mustKeep = [...preserved].filter((courseId) => beforeCourses.includes(courseId));
  const slotIds = schedule.slots ?? [];
  const filter = {
    _id: schedule._id,
    student: schedule.student,
    term: schedule.term,
    studentType: "advising",
    status: schedule.status,
    slots: slotIds,
  };
  const requiredCourses = objectIds([...new Set([...removable, ...mustKeep])]);
  if (requiredCourses.length > 0) filter.courses = { $all: requiredCourses };

  const updated = await StudentSchedule.findOneAndUpdate(
    filter,
    removable.length > 0
      ? { $pull: { courses: { $in: objectIds(removable) } } }
      : { $set: { slots: slotIds } },
    { session, returnDocument: "after" }
  );
  if (!updated) throw scheduleChanged();

  const expected = beforeCourses.filter((courseId) => !removableSet.has(courseId));
  const afterCourses = idList(updated.courses);
  const afterSlots = idList(updated.slots);
  if (expected.join(",") !== afterCourses.join(",") || idList(slotIds).join(",") !== afterSlots.join(",")) {
    throw scheduleChanged();
  }
  if (mustKeep.some((courseId) => !afterCourses.includes(courseId))) throw scheduleChanged();

  return { schedule: updated, removedCourseIds: removable };
}

async function creditWallet({ student, request, amount, session }) {
  const credited = await User.findOneAndUpdate(
    { _id: student._id },
    { $inc: { walletBalance: amount } },
    { session, returnDocument: "after" }
  );
  if (!credited || !sameNumber(credited.walletBalance, Number(student.walletBalance ?? 0) + amount)) {
    throw reversalConflict();
  }

  let credit;
  try {
    [credit] = await WalletTransaction.create(
      [
        {
          student: student._id,
          type: "credit",
          amount,
          description: CREDIT_DESCRIPTION,
          balanceAfter: credited.walletBalance,
          relatedType: "extraHoursRequest",
          relatedId: request._id,
        },
      ],
      { session }
    );
  } catch (error) {
    if (isDuplicateKey(error)) throw alreadyReversed();
    throw error;
  }

  return { student: credited, credit };
}

function publicResult({ record, request, walletBalance, credit, removedCourseIds }) {
  return {
    record: {
      id: String(record._id),
      status: record.status,
      amount: record.amount,
      settlementOption: record.settlementOption,
      transactionReference: record.transactionReference ?? null,
      deferredChargeReference: record.deferredChargeReference ?? null,
      reversedAt: record.reversedAt,
      reversalNote: record.reversalNote,
      reversedBy: record.reversedBy ? String(record.reversedBy) : null,
    },
    request: {
      id: String(request._id),
      settlementStatus: request.settlementStatus,
    },
    walletBalance,
    credit: credit
      ? {
          id: String(credit._id),
          amount: credit.amount,
          balanceAfter: credit.balanceAfter,
          relatedId: String(credit.relatedId),
        }
      : null,
    removedCourseIds,
  };
}

async function reverseInside({ actorId, recordId, session }) {
  const eligibility = await loadExtraHoursReversalEligibility(recordId, { session });
  if (!eligibility.allowed) throw refusalError(eligibility);

  const record = await ExtraHoursFinancialRecord.findById(recordId).session(session);
  const request = record
    ? await ExtraHoursRequest.findById(record.requestReference).session(session)
    : null;
  const schedule = request?.schedule
    ? await StudentSchedule.findById(request.schedule).session(session)
    : null;
  const student = record ? await User.findById(record.student).session(session) : null;

  if (!record || !request || !schedule || !student) throw refusalError(eligibility);
  if (!sameId(record.student, request.student) || !sameId(schedule.student, request.student)) {
    throw new AdvisingError(409, "STUDENT_MISMATCH", "This financial record does not belong to the request's student.");
  }
  if (!sameNumber(record.amount, request.totalCost)) {
    throw new AdvisingError(409, "AMOUNT_MISMATCH", "The stored amount does not match the approved cost.");
  }
  if (!sameId(record.requestReference, request) || !sameId(request.schedule, schedule) || !sameId(request.term, schedule.term)) {
    throw reversalConflict();
  }

  const paid = record.status === "paid";
  if (paid && record.settlementOption === "wallet") {
    await assertWalletDebit({ record, request, session });
  } else if (paid && record.settlementOption === "gateway") {
    await assertGatewayCapture({ record, request, session });
  } else if (record.status === "deferred") {
    await assertDeferredWallet({ request, student, session });
  } else {
    throw reversalConflict();
  }

  const claimed = await claimRecord(record, actorId, session);
  const updatedRequest = await claimRequest(request, session);
  const revoked = await revokeSchedule({ schedule, eligibility, session });

  if (record.status === "deferred") {
    const balance = await assertDeferredWallet({ request, student, session });
    return publicResult({
      record: claimed,
      request: updatedRequest,
      walletBalance: balance,
      credit: null,
      removedCourseIds: revoked.removedCourseIds,
    });
  }

  const credited = await creditWallet({
    student,
    request,
    amount: record.amount,
    session,
  });
  const debitStillThere = record.settlementOption !== "wallet"
    || (await WalletTransaction.countDocuments({
      _id: record.transactionReference,
      type: "debit",
      relatedId: request._id,
    }).session(session)) === 1;
  if (!debitStillThere) throw debitMismatch();

  return publicResult({
    record: claimed,
    request: updatedRequest,
    walletBalance: credited.student.walletBalance,
    credit: credited.credit,
    removedCourseIds: revoked.removedCourseIds,
  });
}

async function reversalAlreadyStored(recordId) {
  if (!mongoose.isValidObjectId(String(recordId ?? ""))) return false;
  const record = await ExtraHoursFinancialRecord.findById(recordId).select("status reversedAt").lean();
  return Boolean(record && (record.status === "refunded" || record.status === "cancelled" || record.reversedAt));
}

export async function reverseExtraHoursCharge({ actor, recordId }) {
  const actorId = requireActor(actor);

  let session;
  try {
    session = await mongoose.startSession();
  } catch (error) {
    if (transactionsUnavailable(error)) throw unavailable();
    throw error;
  }

  try {
    let outcome;
    await session.withTransaction(async () => {
      outcome = await reverseInside({ actorId, recordId, session });
    });

    // Requirement 117: a refund or a cancelled deferred charge is reported to the student
    try {
      const request = await ExtraHoursRequest.findById(outcome.request.id).select("student").lean();
      const refunded = outcome.record.status === "refunded";
      if (request?.student) {
        await notifyStudent(request.student, "advising", {
          title: refunded ? "Extra-hours payment refunded" : "Extra-hours deferred charge cancelled",
          message: refunded
            ? `EGP ${outcome.record.amount} was refunded to your wallet. The related extra hours were removed from your schedule.`
            : `The EGP ${outcome.record.amount} extra-hours charge was removed from your next installment. The related extra hours were removed from your schedule.`,
          type: refunded ? "extraHoursRefunded" : "extraHoursChargeCancelled",
          link: "/my/financial-history",
        });
      }
    } catch (error) {
      console.error("Failed to send the reversal notification:", error.message);
    }

    // Requirement 120: the Coordinator is told a financial reversal was carried out
    await safelyNotify(async () => {
      const [request, actor] = await Promise.all([
        ExtraHoursRequest.findById(outcome.request.id).select("student").populate("student", "fullName studentId").lean(),
        User.findById(actorId).select("fullName").lean(),
      ]);
      const refunded = outcome.record.status === "refunded";
      const who = request?.student ? `${request.student.fullName} (${request.student.studentId})` : "a student";
      await notifyActiveCoordinators({
        title: refunded ? "Extra-hours payment refunded" : "Extra-hours charge cancelled",
        message: `${actor?.fullName ?? "A staff member"} ${refunded ? "refunded" : "cancelled"} the EGP ${outcome.record.amount} extra-hours ${refunded ? "payment" : "charge"} of ${who}.`,
        type: refunded ? "financialReversalRefunded" : "financialReversalCancelled",
        link: `/financial-records/${outcome.record.id}`,
      });
    });

    return outcome;
  } catch (error) {
    if (error instanceof AdvisingError) throw error;
    if (isDuplicateKey(error)) {
      if (await reversalAlreadyStored(recordId)) throw alreadyReversed();
      throw reversalConflict();
    }
    if (transactionsUnavailable(error)) throw unavailable();
    throw error;
  } finally {
    await session.endSession();
  }
}
