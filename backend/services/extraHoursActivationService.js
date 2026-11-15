import mongoose from "mongoose";

import Course from "../models/Course.js";
import ExtraHoursRequest from "../models/ExtraHoursRequest.js";
import StudentSchedule from "../models/StudentSchedule.js";
import { AdvisingError, isOnProbation, standardAllowanceForSemester } from "./advisingService.js";
import { EDITABLE_STATUSES } from "./advisingSlotService.js";

/*
| Requirement 91: decide whether an approved extra-hours request fits a schedule.
| evaluateActivation does not write, assign slots, or process the schedule.
|
| Hours:
|   standard = the allowance stored when the request was approved (Req 59 / 83)
|   prior    = requestedHours of other paid requests for this same schedule
|   extra    = this request's requestedHours
|   allowed  = standard + prior + extra
|
| Req 83 caps the sum at 34 for a student graduating within one year, or at
| standard allowance + 3 for a student not graduating within one year.
| The approved maxExtraHours is a second ceiling, so a request cannot apply
| more extra hours than the coordinator confirmed.
|
| A course on the schedule uses Course.creditHours. requestedHours is allowance
| toward that full course, not a partial-credit version of it (Req 63, 73).
*/

export const MAX_TOTAL_HOURS = 34;
export const MAX_EXTRA_NOT_GRADUATING = 3;

const EDITABLE = new Set(EDITABLE_STATUSES);

function idOf(value) {
  if (value == null || value === "") return "";
  if (typeof value === "object") {
    if (value._id != null) return String(value._id);
    return "";
  }
  return String(value);
}

function emptyResult(code, message) {
  return {
    eligible: false,
    code,
    message,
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

function hoursOf(value) {
  const hours = Number(value);
  return Number.isFinite(hours) ? hours : null;
}

// A confirmed next-installment request counts only after its activation is
// stored on this schedule and term. A saved choice does not.
function isConfirmedDeferred(other, schedule, term) {
  const scheduleId = idOf(schedule);
  const termId = idOf(term);
  if (!scheduleId || !termId) return false;
  if (other?.decision !== "approved") return false;
  if (other?.settlementOption !== "nextInstallment") return false;
  if (other?.settlementStatus !== "deferredToNextInstallment") return false;
  if (idOf(other.schedule) !== scheduleId || idOf(other.term) !== termId) return false;

  const activation = other.activation;
  return Boolean(activation?.appliedAt) && idOf(activation.schedule) === scheduleId;
}

// Paid requests for this schedule, plus confirmed deferred activations.
// This request and any repeated id count once. A choice that is only saved
// does not count. Deferred hours come from the activation, and the charge
// stays deferred.
export function paidExtraHours(request, schedule, otherRequests = []) {
  const scheduleId = idOf(schedule);
  const selfId = idOf(request);
  const seen = new Set();
  let total = 0;

  for (const other of otherRequests) {
    const otherId = idOf(other);
    if (!otherId || otherId === selfId || seen.has(otherId)) continue;

    let hours = null;
    if (other?.settlementStatus === "paid" && idOf(other.schedule) === scheduleId) {
      hours = hoursOf(other.requestedHours);
    } else if (isConfirmedDeferred(other, schedule, schedule?.term)) {
      hours = hoursOf(other.activation?.extraHoursApplied);
    } else {
      continue;
    }

    if (hours == null || hours < 0) continue;
    seen.add(otherId);
    total += hours;
  }

  return total;
}

function catalogByCode(courses) {
  const byCode = new Map();
  for (const course of courses ?? []) {
    const code = String(course?.code ?? "").trim();
    if (code && !byCode.has(code)) byCode.set(code, course);
  }
  return byCode;
}

function catalogById(courses) {
  const byId = new Map();
  for (const course of courses ?? []) {
    const id = idOf(course);
    if (id && !byId.has(id)) byId.set(id, course);
  }
  return byId;
}

// One entry per course already on the schedule. A repeated id counts once.
function selectedCourses(schedule, byId) {
  const seen = new Set();
  const courses = [];

  for (const entry of schedule?.courses ?? []) {
    const id = idOf(entry);
    if (!id || seen.has(id)) continue;
    seen.add(id);

    const source = hoursOf(entry?.creditHours) != null ? entry : byId.get(id);
    const creditHours = hoursOf(source?.creditHours);
    if (creditHours == null) {
      return { unknown: true, courses: [] };
    }

    courses.push({
      courseId: id,
      courseCode: source.code ?? entry.code ?? "",
      creditHours,
    });
  }

  return { unknown: false, courses };
}

function extraCapFor(eligibility, standard) {
  const headroom = MAX_TOTAL_HOURS - standard;
  const workbookCap = eligibility.graduatingWithinOneYear
    ? Math.max(0, headroom)
    : MAX_EXTRA_NOT_GRADUATING;
  const approvedCap = hoursOf(eligibility.maxExtraHours);
  if (approvedCap == null || approvedCap < 0) return null;
  return Math.min(workbookCap, approvedCap);
}

function classifyItems(items, byCode, selectedIds) {
  const seen = new Set();
  const alreadyPresent = [];
  const missingCourses = [];

  for (const item of items ?? []) {
    const code = String(item?.courseCode ?? "").trim();
    if (!code || seen.has(code)) continue;
    seen.add(code);

    const course = byCode.get(code);
    if (!course) {
      return { missingCode: code };
    }

    const courseId = idOf(course);
    const creditHours = hoursOf(course.creditHours);
    if (!courseId || creditHours == null) {
      return { missingCode: code };
    }

    const row = { courseId, courseCode: code, creditHours };
    if (selectedIds.has(courseId)) alreadyPresent.push(row);
    else missingCourses.push(row);
  }

  return { alreadyPresent, missingCourses };
}

/**
 * Pure check. `courses` are the Course documents for the request items and
 * for any schedule course that was not already populated with creditHours.
 * `otherRequests` are other extra-hours requests used only to sum paid hours.
 */
export function evaluateActivation({ request, schedule, courses = [], otherRequests = [] } = {}) {
  if (!schedule) {
    return emptyResult("NO_SCHEDULE", "This request has no schedule to update.");
  }

  if (!request?.schedule || !request?.term) {
    return emptyResult(
      "NOT_LINKED",
      "This request is not linked to a term and schedule."
    );
  }

  if (idOf(request.schedule) !== idOf(schedule)) {
    return emptyResult(
      "SCHEDULE_MISMATCH",
      "The linked schedule does not match this schedule."
    );
  }

  if (idOf(request.term) !== idOf(schedule.term)) {
    return emptyResult(
      "TERM_MISMATCH",
      "The linked term does not match this schedule."
    );
  }

  if (idOf(schedule.student) !== idOf(request.student)) {
    return emptyResult("WRONG_OWNER", "This schedule belongs to a different student.");
  }

  if (schedule.studentType !== "advising") {
    return emptyResult(
      "SCHEDULE_INELIGIBLE",
      "Extra hours apply only to an advising schedule."
    );
  }

  if (schedule.status === "Processed") {
    return emptyResult(
      "SCHEDULE_PROCESSED",
      "A processed schedule cannot receive extra hours."
    );
  }

  if (!EDITABLE.has(schedule.status)) {
    return emptyResult(
      "SCHEDULE_NOT_EDITABLE",
      "Extra hours can be applied only while the schedule is a draft."
    );
  }

  const eligibility = request.eligibility ?? {};
  if (eligibility.probation === true) {
    return emptyResult("PROBATION_STUDENT", "Probation students cannot receive extra hours.");
  }

  const standard = hoursOf(eligibility.standardAllowance);
  const extra = hoursOf(request.requestedHours);
  if (
    standard == null ||
    standard < 0 ||
    standard > MAX_TOTAL_HOURS ||
    extra == null ||
    extra < 1 ||
    typeof eligibility.graduatingWithinOneYear !== "boolean"
  ) {
    return emptyResult(
      "MISSING_ALLOWANCE",
      "The approved allowance is missing from this request."
    );
  }

  const extraCap = extraCapFor(eligibility, standard);
  if (extraCap == null) {
    return emptyResult(
      "MISSING_ALLOWANCE",
      "The approved allowance is missing from this request."
    );
  }

  const byCode = catalogByCode(courses);
  const byId = catalogById(courses);
  const selected = selectedCourses(schedule, byId);
  if (selected.unknown) {
    return emptyResult(
      "COURSE_HOURS_UNKNOWN",
      "A course on the schedule has no credit hours."
    );
  }

  const classified = classifyItems(request.items, byCode, new Set(selected.courses.map((course) => course.courseId)));
  if (classified.missingCode) {
    return emptyResult("COURSE_NOT_FOUND", `${classified.missingCode} could not be found.`);
  }

  const priorExtraHours = paidExtraHours(request, schedule, otherRequests);
  const selectedHours = selected.courses.reduce((sum, course) => sum + course.creditHours, 0);
  const additionHours = classified.missingCourses.reduce((sum, course) => sum + course.creditHours, 0);
  const standardHeadroom = Math.max(0, standard - selectedHours);
  const remainingExtraCap = Math.max(0, extraCap - priorExtraHours);
  const remainingRequestableHours = standardHeadroom + remainingExtraCap;
  const totalExtra = priorExtraHours + extra;
  const allowedHours = standard + Math.min(extraCap, totalExtra);
  const projectedHours = selectedHours + additionHours;

  const base = {
    standardAllowance: standard,
    extraCap,
    priorExtraHours,
    extraHours: extra,
    allowedHours,
    selectedHours,
    additionHours,
    projectedHours,
    remainingRequestableHours,
    alreadyPresent: classified.alreadyPresent,
    missingCourses: classified.missingCourses,
  };

  if (extra > remainingRequestableHours) {
    return {
      eligible: false,
      code: "EXTRA_ALLOWANCE_EXCEEDED",
      message: `The current schedule has ${selectedHours} hours and ${remainingRequestableHours} hours remain under the approved allowance.`,
      ...base,
    };
  }

  if (projectedHours > allowedHours) {
    return {
      eligible: false,
      code: "ALLOWANCE_EXCEEDED",
      message: classified.missingCourses.length
        ? "Adding the approved courses would exceed the allowed credit hours."
        : "The schedule's credit hours exceed the allowed credit hours.",
      ...base,
    };
  }

  return {
    eligible: true,
    code: null,
    message: "The approved hours fit this schedule.",
    ...base,
  };
}

function requireSession(session) {
  if (!session || session.inTransaction?.() === false) {
    throw new AdvisingError(
      500,
      "TRANSACTION_REQUIRED",
      "Activation must run inside a transaction."
    );
  }
}

function storedCourse(course) {
  return {
    course: new mongoose.Types.ObjectId(course.courseId),
    courseCode: course.courseCode,
    creditHours: course.creditHours,
  };
}

function sameIdList(left, right) {
  const a = (left ?? []).map(idOf);
  const b = (right ?? []).map(idOf);
  return a.length === b.length && a.every((id, index) => id === b[index]);
}

/**
 * Re-read the linked schedule inside the caller's transaction and evaluate it
 * against the courses and paid extra-hours requests visible to that transaction.
 */
export async function loadActivation({ request, session }) {
  requireSession(session);

  if (!request?.schedule || !request?.term) {
    return {
      schedule: null,
      courses: [],
      otherRequests: [],
      evaluation: emptyResult(
        "NOT_LINKED",
        "This request is not linked to a term and schedule."
      ),
    };
  }

  const schedule = await StudentSchedule.findById(request.schedule).session(session).lean();
  if (!schedule) {
    return {
      schedule: null,
      courses: [],
      otherRequests: [],
      evaluation: emptyResult("NO_SCHEDULE", "This request has no schedule to update."),
    };
  }

  const codes = (request.items ?? []).map((item) => item.courseCode).filter(Boolean);
  const courseIds = (schedule.courses ?? []).map(idOf).filter(Boolean);
  const filters = [];
  if (codes.length > 0) filters.push({ code: { $in: codes } });
  if (courseIds.length > 0) filters.push({ _id: { $in: courseIds } });

  const courses = filters.length
    ? await Course.find({ $or: filters }).select("code creditHours").session(session).lean()
    : [];
  const otherRequests = await ExtraHoursRequest.find({
    _id: { $ne: request._id },
    schedule: schedule._id,
    settlementStatus: { $in: ["paid", "deferredToNextInstallment"] },
  })
    .select("decision settlementOption settlementStatus schedule term requestedHours activation")
    .session(session)
    .lean();

  return {
    schedule,
    courses,
    otherRequests,
    evaluation: evaluateActivation({ request, schedule, courses, otherRequests }),
  };
}

function rejectEvaluation(evaluation) {
  throw new AdvisingError(
    409,
    evaluation.code || "ACTIVATION_FAILED",
    evaluation.message || "The approved hours do not fit this schedule."
  );
}

/**
 * Apply an eligible request to its linked draft. The caller must already be
 * inside a transaction. This adds missing courses, records the activation,
 * and does not assign slots, change credit hours, or mark the request paid.
 * expectedOption stays payNow for wallet and card payment. Installment
 * confirmation passes nextInstallment.
 */
export async function applyActivation({
  request,
  session,
  expectedStatus = "choiceConfirmed",
  expectedOption = "payNow",
}) {
  const state = await loadActivation({ request, session });
  if (!state.evaluation.eligible) rejectEvaluation(state.evaluation);

  const courseIds = state.evaluation.missingCourses.map(
    (course) => new mongoose.Types.ObjectId(course.courseId)
  );
  const scheduleUpdate = { $currentDate: { updatedAt: true } };
  if (courseIds.length > 0) {
    scheduleUpdate.$addToSet = { courses: { $each: courseIds } };
  }

  const updatedSchedule = await StudentSchedule.findOneAndUpdate(
    {
      _id: state.schedule._id,
      student: request.student,
      term: request.term,
      studentType: "advising",
      status: { $in: EDITABLE_STATUSES },
    },
    scheduleUpdate,
    { session, returnDocument: "after" }
  ).lean();

  if (!updatedSchedule) {
    const fresh = await loadActivation({ request, session });
    rejectEvaluation(fresh.evaluation);
  }

  if (
    updatedSchedule.status !== state.schedule.status ||
    !sameIdList(updatedSchedule.slots, state.schedule.slots)
  ) {
    throw new AdvisingError(
      409,
      "SCHEDULE_NOT_EDITABLE",
      "Extra hours can be applied only while the schedule is a draft."
    );
  }

  const seen = new Set();
  for (const courseId of updatedSchedule.courses ?? []) {
    const key = idOf(courseId);
    if (seen.has(key)) {
      throw new AdvisingError(409, "DUPLICATE_COURSE", "That course is already on the schedule.");
    }
    seen.add(key);
  }
  for (const course of state.evaluation.missingCourses) {
    if (!seen.has(course.courseId)) {
      throw new AdvisingError(
        409,
        "ACTIVATION_FAILED",
        "The approved course was not added to the schedule."
      );
    }
  }

  const appliedAt = new Date();
  const activation = {
    schedule: state.schedule._id,
    extraHoursApplied: state.evaluation.extraHours,
    appliedAt,
    addedCourses: state.evaluation.missingCourses.map(storedCourse),
    alreadyPresent: state.evaluation.alreadyPresent.map(storedCourse),
  };

  const recorded = await ExtraHoursRequest.findOneAndUpdate(
    {
      _id: request._id,
      student: request.student,
      decision: "approved",
      settlementOption: expectedOption,
      settlementStatus: expectedStatus,
      schedule: state.schedule._id,
      term: state.schedule.term,
    },
    { $set: { activation } },
    { session, returnDocument: "after" }
  );

  if (!recorded) {
    if (expectedOption === "payNow") {
      throw new AdvisingError(409, "PAYMENT_NOT_AVAILABLE", "This request can no longer be paid.");
    }
    throw new AdvisingError(409, "CONFIRMATION_NOT_AVAILABLE", "This request can no longer be confirmed.");
  }

  return { evaluation: state.evaluation, schedule: updatedSchedule, activation, request: recorded };
}

function selectedCreditHours(schedule) {
  const seen = new Set();
  let total = 0;

  for (const course of schedule?.courses ?? []) {
    const courseId = idOf(course);
    if (!courseId || seen.has(courseId)) continue;
    seen.add(courseId);

    const creditHours = hoursOf(course?.creditHours);
    if (creditHours == null) return null;
    total += creditHours;
  }

  return total;
}

// Paid activations and confirmed next-installment activations for this
// schedule and term. Each request counts once. The deferred charge stays unpaid.
function paidActivatedHours(requests, schedule, term) {
  const scheduleId = idOf(schedule);
  const termId = idOf(term);
  const seen = new Set();
  let total = 0;

  for (const request of requests ?? []) {
    const requestId = idOf(request);
    if (!requestId || seen.has(requestId)) continue;
    if (request.decision !== "approved") continue;
    if (idOf(request.schedule) !== scheduleId || idOf(request.term) !== termId) continue;

    const paid = request.settlementStatus === "paid";
    const deferred = isConfirmedDeferred(request, schedule, term);
    if (!paid && !deferred) continue;

    const activation = request.activation;
    if (!activation?.appliedAt || idOf(activation.schedule) !== scheduleId) continue;

    const hours = hoursOf(activation.extraHoursApplied);
    if (hours == null || hours < 0) continue;
    seen.add(requestId);
    total += hours;
  }

  return total;
}

function processingMessage({
  selectedHours,
  allowedHours,
  standardAllowance,
  paidExtraHours,
  probation,
  capped,
  maximumTotalHours,
}) {
  if (probation) {
    return `This schedule has ${selectedHours} credit hours. A probation student's allowance is ${standardAllowance}, and extra hours cannot increase it.`;
  }
  if (capped) {
    return `This schedule has ${selectedHours} credit hours, above the ${maximumTotalHours}-hour maximum.`;
  }
  if (paidExtraHours > 0) {
    const noun = paidExtraHours === 1 ? "hour" : "hours";
    return `This schedule has ${selectedHours} credit hours. The allowed total is ${allowedHours}, including ${paidExtraHours} authorized extra ${noun}.`;
  }
  return `This schedule has ${selectedHours} credit hours. The standard allowance is ${allowedHours}, and the extra hours have not been paid.`;
}

/**
 * Processing gate for an advising schedule.
 * Standard hours come from Requirement 59. Authorized extra hours are paid
 * activations from Requirement 91 and confirmed next-installment activations
 * from Requirement 92. A saved payment choice does not count. This does not
 * write, and it does not mark a deferred charge paid.
 */
export function evaluateProcessingAllowance({ student, schedule, term, requests = [] } = {}) {
  if (schedule?.studentType !== "advising") {
    return { applies: false, blocked: false };
  }

  const baseAllowance = standardAllowanceForSemester(student?.currentSemester);
  if (baseAllowance == null) {
    return {
      applies: true,
      blocked: true,
      code: "ALLOWANCE_NOT_DEFINED",
      message: "The standard credit-hour allowance is not defined for this student's semester.",
      standardAllowance: null,
      paidExtraHours: 0,
      selectedHours: null,
      allowedHours: null,
    };
  }

  const probation = isOnProbation(student);
  const standardAllowance = probation ? Math.ceil(baseAllowance * 0.75) : baseAllowance;
  const graduatingWithinOneYear = requests.some(
    (request) => request.eligibility?.graduatingWithinOneYear === true
  );
  const extraCap = probation
    ? 0
    : graduatingWithinOneYear
      ? Math.max(0, MAX_TOTAL_HOURS - standardAllowance)
      : MAX_EXTRA_NOT_GRADUATING;
  const maximumTotalHours = standardAllowance + extraCap;
  const selectedHours = selectedCreditHours(schedule);
  if (selectedHours == null) {
    return {
      applies: true,
      blocked: true,
      code: "COURSE_HOURS_UNKNOWN",
      message: "A course on the schedule has no credit hours.",
      standardAllowance,
      probation,
      paidExtraHours: 0,
      selectedHours: null,
      allowedHours: null,
    };
  }

  const paidExtraHours = probation ? 0 : paidActivatedHours(requests, schedule, term);
  const allowedExtraHours = Math.min(extraCap, paidExtraHours);
  const allowedHours = standardAllowance + allowedExtraHours;
  const blocked = selectedHours > allowedHours;

  return {
    applies: true,
    blocked,
    code: blocked ? "EXTRA_HOURS_UNPAID" : null,
    message: blocked
      ? processingMessage({
          selectedHours,
          allowedHours,
          standardAllowance,
          paidExtraHours,
          probation,
          capped: selectedHours > maximumTotalHours,
          maximumTotalHours,
        })
      : "The selected credit hours are within the allowed total.",
    standardAllowance,
    probation,
    paidExtraHours,
    allowedExtraHours,
    selectedHours,
    allowedHours,
    maximumTotalHours,
  };
}
