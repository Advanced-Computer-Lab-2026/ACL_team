import mongoose from "mongoose";

import AcademicTerm from "../models/AcademicTerm.js";
import Course from "../models/Course.js";
import ExtraHoursRequest from "../models/ExtraHoursRequest.js";
import StudentSchedule from "../models/StudentSchedule.js";
import User from "../models/User.js";
import { AdvisingError } from "./advisingService.js";
import { isPaymobConfigured } from "./paymobAdapter.js";
import { evaluateActivation } from "./extraHoursActivationService.js";
import { EDITABLE_STATUSES } from "./advisingSlotService.js";

/*
| Requirement 91, checkpoint 2.
| The student explicitly links an approved pay-now request to one of their
| draft schedules. The payment preview reads that link and does not write.
|
| Requirement 92, checkpoint 1.
| A confirmed next-installment request can be linked to a draft and previewed.
| The installment preview does not create a charge, activate courses, or
| change the wallet.
*/

const LINKABLE_STATUSES = EDITABLE_STATUSES;
const LINKABLE_SETTLEMENT_OPTIONS = ["payNow", "nextInstallment"];

// A label for the next university installment. This is not a billing account.
export const NEXT_INSTALLMENT_LABEL = "Next university installment";

function idOf(value) {
  if (value == null || value === "") return "";
  if (typeof value === "object" && value._id != null) return String(value._id);
  return String(value);
}

function termLabel(term) {
  if (term?.season && term?.academicYear) return `${term.season} ${term.academicYear}`;
  return "Unknown term";
}

function scheduleChoice(schedule) {
  const term = schedule.term && typeof schedule.term === "object" ? schedule.term : null;
  const termId = term ? term._id : schedule.term;

  return {
    id: String(schedule._id),
    termId: termId ? String(termId) : null,
    termLabel: termLabel(term),
    status: schedule.status,
  };
}

function unlinkedActivation(request) {
  return {
    eligible: false,
    code: "NOT_LINKED",
    message: "This request is not linked to a term and schedule.",
    standardAllowance: request.eligibility?.standardAllowance ?? null,
    extraCap: request.eligibility?.maxExtraHours ?? null,
    priorExtraHours: 0,
    extraHours: request.requestedHours ?? 0,
    allowedHours: null,
    selectedHours: null,
    additionHours: 0,
    projectedHours: null,
    alreadyPresent: [],
    missingCourses: [],
  };
}

function missingScheduleActivation() {
  return {
    eligible: false,
    code: "NO_SCHEDULE",
    message: "This request has no schedule to update.",
    standardAllowance: null,
    extraCap: null,
    priorExtraHours: 0,
    extraHours: 0,
    allowedHours: null,
    selectedHours: null,
    additionHours: 0,
    projectedHours: null,
    alreadyPresent: [],
    missingCourses: [],
  };
}

async function requireActiveAdvisingStudent(userId) {
  if (!userId || !mongoose.isValidObjectId(userId)) {
    throw new AdvisingError(401, "UNAUTHENTICATED", "You need to be signed in.");
  }

  const student = await User.findOne({
    _id: userId,
    role: "student",
    studentType: "advising",
    active: true,
  }).select("_id walletBalance");

  if (!student) {
    throw new AdvisingError(
      403,
      "ADVISING_STUDENT_ONLY",
      "Only an advising student can prepare an extra-hours payment."
    );
  }

  return student;
}

async function ownPayableRequest(studentId, requestId) {
  if (!mongoose.isValidObjectId(requestId)) {
    throw new AdvisingError(400, "INVALID_REQUEST_ID", "Invalid request ID.");
  }

  const request = await ExtraHoursRequest.findById(requestId);
  if (!request || String(request.student) !== String(studentId)) {
    throw new AdvisingError(404, "REQUEST_NOT_FOUND", "Extra-hours request was not found.");
  }

  if (request.decision !== "approved") {
    throw new AdvisingError(409, "REQUEST_NOT_APPROVED", "Only an approved request can be linked.");
  }

  if (!LINKABLE_SETTLEMENT_OPTIONS.includes(request.settlementOption)) {
    throw new AdvisingError(
      409,
      "LINK_NOT_AVAILABLE",
      "A schedule can be linked only after you choose pay now or the next installment."
    );
  }

  if (request.settlementStatus !== "choiceConfirmed") {
    throw new AdvisingError(
      409,
      "LINK_NOT_AVAILABLE",
      "A schedule can be linked only while payment has not started."
    );
  }

  return request;
}

function serializeActivation(activation) {
  if (!activation || activation.extraHoursApplied == null) return null;

  const course = (row) => ({
    courseId: row.course ? String(row.course) : null,
    courseCode: row.courseCode ?? "",
    creditHours: row.creditHours ?? null,
  });

  return {
    scheduleId: activation.schedule ? String(activation.schedule) : null,
    extraHoursApplied: activation.extraHoursApplied,
    appliedAt: activation.appliedAt ?? null,
    addedCourses: (activation.addedCourses ?? []).map(course),
    alreadyPresent: (activation.alreadyPresent ?? []).map(course),
  };
}

async function ownPaymentRequest(studentId, requestId) {
  if (!mongoose.isValidObjectId(requestId)) {
    throw new AdvisingError(400, "INVALID_REQUEST_ID", "Invalid request ID.");
  }

  const request = await ExtraHoursRequest.findById(requestId);
  if (!request || String(request.student) !== String(studentId)) {
    throw new AdvisingError(404, "REQUEST_NOT_FOUND", "Extra-hours request was not found.");
  }

  if (request.decision !== "approved") {
    throw new AdvisingError(409, "REQUEST_NOT_APPROVED", "Only an approved request can be previewed.");
  }

  if (request.settlementOption !== "payNow") {
    throw new AdvisingError(
      409,
      "PAY_NOW_REQUIRED",
      "Only a pay-now request can be previewed for payment."
    );
  }

  if (request.settlementStatus !== "choiceConfirmed" && request.settlementStatus !== "paid") {
    throw new AdvisingError(
      409,
      "PAYMENT_NOT_AVAILABLE",
      "This request is not waiting for payment."
    );
  }

  return request;
}

export async function listLinkableSchedules(studentId) {
  const schedules = await StudentSchedule.find({
    student: studentId,
    studentType: "advising",
    status: { $in: LINKABLE_STATUSES },
  })
    .populate("term", "season academicYear")
    .sort({ createdAt: 1 })
    .lean();

  return schedules.map(scheduleChoice);
}

async function loadOwnedSchedule(studentId, scheduleId) {
  if (!mongoose.isValidObjectId(scheduleId)) {
    throw new AdvisingError(400, "INVALID_SCHEDULE_ID", "Invalid schedule ID.");
  }

  const schedule = await StudentSchedule.findById(scheduleId);
  if (!schedule || String(schedule.student) !== String(studentId)) {
    throw new AdvisingError(404, "SCHEDULE_NOT_FOUND", "Schedule was not found.");
  }

  if (schedule.studentType !== "advising") {
    throw new AdvisingError(
      409,
      "SCHEDULE_INELIGIBLE",
      "Extra hours apply only to an advising schedule."
    );
  }

  if (schedule.status === "Processed") {
    throw new AdvisingError(409, "SCHEDULE_PROCESSED", "A processed schedule cannot receive extra hours.");
  }

  if (!LINKABLE_STATUSES.includes(schedule.status)) {
    throw new AdvisingError(
      409,
      "SCHEDULE_NOT_EDITABLE",
      "Extra hours can be applied only while the schedule is a draft."
    );
  }

  return schedule;
}

export async function linkExtraHoursSchedule({ userId, requestId, scheduleId }) {
  const student = await requireActiveAdvisingStudent(userId);
  const request = await ownPayableRequest(student._id, requestId);
  const schedule = await loadOwnedSchedule(student._id, scheduleId);

  const updated = await ExtraHoursRequest.findOneAndUpdate(
    {
      _id: requestId,
      student: student._id,
      decision: "approved",
      settlementOption: request.settlementOption,
      settlementStatus: "choiceConfirmed",
    },
    { $set: { schedule: schedule._id, term: schedule.term } },
    { returnDocument: "after" }
  );

  if (!updated) {
    throw new AdvisingError(
      409,
      "LINK_NOT_AVAILABLE",
      "A schedule can be linked only while payment has not started."
    );
  }

  const term = await AcademicTerm.findById(schedule.term).select("season academicYear").lean();

  return {
    request: updated,
    schedule: {
      id: String(schedule._id),
      termId: String(schedule.term),
      termLabel: termLabel(term),
      status: schedule.status,
    },
  };
}

function serializeItems(request) {
  return (request.items ?? []).map((item) => ({
    courseCode: item.courseCode,
    courseName: item.courseName ?? "",
    hours: item.hours,
    repeated: Boolean(item.repeated),
    pricePerHour: item.pricePerHour,
    subtotal: item.subtotal,
  }));
}

function approvedAmount(request) {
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

async function ownInstallmentRequest(studentId, requestId) {
  if (!mongoose.isValidObjectId(requestId)) {
    throw new AdvisingError(400, "INVALID_REQUEST_ID", "Invalid request ID.");
  }

  const request = await ExtraHoursRequest.findById(requestId);
  if (!request || String(request.student) !== String(studentId)) {
    throw new AdvisingError(404, "REQUEST_NOT_FOUND", "Extra-hours request was not found.");
  }

  if (request.decision !== "approved") {
    throw new AdvisingError(409, "REQUEST_NOT_APPROVED", "Only an approved request can be previewed.");
  }

  if (request.settlementOption !== "nextInstallment" || request.settlementStatus !== "choiceConfirmed") {
    throw new AdvisingError(
      409,
      "INSTALLMENT_CHOICE_REQUIRED",
      "Only a confirmed next-installment request can be previewed."
    );
  }

  return request;
}

// Read the linked draft and the same academic check used before payment.
// This does not write a schedule, a charge, or a wallet transaction.
async function readLinkedEligibility(studentId, request) {
  if (!request.schedule || !request.term) {
    return { linkedSchedule: null, eligibility: unlinkedActivation(request) };
  }

  const schedule = await StudentSchedule.findOne({
    _id: request.schedule,
    student: studentId,
  })
    .populate("courses", "code creditHours")
    .populate("term", "season academicYear")
    .lean();

  if (!schedule) {
    return { linkedSchedule: null, eligibility: missingScheduleActivation() };
  }

  const codes = (request.items ?? []).map((item) => item.courseCode).filter(Boolean);
  const courseIds = (schedule.courses ?? []).map((course) => course._id ?? course);
  const courses = await Course.find({
    $or: [{ code: { $in: codes } }, { _id: { $in: courseIds } }],
  })
    .select("code creditHours")
    .lean();
  const otherRequests = await ExtraHoursRequest.find({
    schedule: schedule._id,
    settlementStatus: { $in: ["paid", "deferredToNextInstallment"] },
  })
    .select("decision settlementOption settlementStatus schedule term requestedHours activation")
    .lean();

  return {
    linkedSchedule: scheduleChoice(schedule),
    eligibility: evaluateActivation({
      request,
      schedule: { ...schedule, term: schedule.term?._id ?? schedule.term },
      courses,
      otherRequests,
    }),
  };
}

export async function getExtraHoursPaymentPreview({ userId, requestId }) {
  const student = await requireActiveAdvisingStudent(userId);
  const request = await ownPaymentRequest(student._id, requestId);
  const linkableSchedules = await listLinkableSchedules(student._id);
  const { linkedSchedule, eligibility } = await readLinkedEligibility(student._id, request);

  return {
    requestId: String(request._id),
    amount: request.totalCost,
    requestedHours: request.requestedHours,
    items: serializeItems(request),
    walletBalance: student.walletBalance ?? 0,
    linkableSchedules,
    linkedSchedule,
    activation: eligibility,
    applied: serializeActivation(request.activation),
    gatewayAvailable: isPaymobConfigured(),
  };
}

export async function getExtraHoursInstallmentPreview({ userId, requestId }) {
  const student = await requireActiveAdvisingStudent(userId);
  const request = await ownInstallmentRequest(student._id, requestId);
  const amount = approvedAmount(request);
  const linkableSchedules = await listLinkableSchedules(student._id);
  const { linkedSchedule, eligibility } = await readLinkedEligibility(student._id, request);

  return {
    requestId: String(request._id),
    amount,
    walletBalance: student.walletBalance ?? 0,
    installmentLabel: NEXT_INSTALLMENT_LABEL,
    linkableSchedules,
    linkedSchedule,
    eligibility,
  };
}
