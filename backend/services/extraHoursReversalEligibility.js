import ExtraHoursFinancialRecord from "../models/ExtraHoursFinancialRecord.js";
import ExtraHoursRequest from "../models/ExtraHoursRequest.js";
import Slot from "../models/Slot.js";
import StudentSchedule from "../models/StudentSchedule.js";
import { EDITABLE_STATUSES } from "./advisingSlotService.js";

/*
| Requirement 102, checkpoint 1.
| Decide whether one extra-hours financial record can be reversed.
| This module only reads. It does not credit a wallet, change a status,
| edit a schedule, or contact a payment gateway.
|
| Courses already on the schedule before activation are never removed.
| A course this activation added is removable only when no other active
| paid or deferred activation on the same schedule relies on it.
| A slot on an added course, or a schedule that is no longer a draft,
| refuses the reversal. Nothing is listed for removal in that case.
*/

const OBJECT_ID = /^[a-fA-F0-9]{24}$/;
const EDITABLE = new Set(EDITABLE_STATUSES);
const REVERSED_STATUSES = new Set(["refunded", "cancelled"]);
const OPEN_STATUSES = new Set(["paid", "deferred"]);

function idOf(value) {
  if (value == null || value === "") return "";
  if (typeof value === "string") return value;
  if (typeof value.toHexString === "function") return value.toHexString();
  if (typeof value === "object" && value._id != null) return idOf(value._id);
  return "";
}

function textOf(value) {
  return typeof value === "string" ? value.trim() : "";
}

function sameNumber(left, right) {
  const a = Number(left);
  const b = Number(right);
  return Number.isFinite(a) && Number.isFinite(b) && a === b;
}

function sameId(left, right) {
  const a = idOf(left).toLowerCase();
  const b = idOf(right).toLowerCase();
  return a !== "" && a === b;
}

function referenceOf(value) {
  if (typeof value === "number" && Number.isFinite(value)) return String(value);
  return textOf(value);
}

function hasDate(value) {
  if (value == null || value === "") return false;
  const date = value instanceof Date ? value : new Date(value);
  return !Number.isNaN(date.getTime());
}

function emptyCourses() {
  return {
    removableCourseIds: [],
    preservedByOtherActivation: [],
    preservedAlreadyPresent: [],
  };
}

function refuse(code, message) {
  return {
    allowed: false,
    code,
    message,
    ...emptyCourses(),
  };
}

function allow(courses) {
  return {
    allowed: true,
    code: null,
    message: "This charge can be reversed.",
    removableCourseIds: courses.removableCourseIds,
    preservedByOtherActivation: courses.preservedByOtherActivation,
    preservedAlreadyPresent: courses.preservedAlreadyPresent,
  };
}

function approvedCost(request) {
  const items = request?.items;
  if (!Array.isArray(items) || items.length === 0) return null;

  let hours = 0;
  let subtotal = 0;

  for (const item of items) {
    const itemHours = Number(item?.hours);
    const price = Number(item?.pricePerHour);
    const itemSubtotal = Number(item?.subtotal);
    if (!Number.isFinite(itemHours) || itemHours < 1) return null;
    if (!Number.isFinite(price) || price <= 0) return null;
    if (!Number.isFinite(itemSubtotal) || itemSubtotal !== itemHours * price) return null;
    hours += itemHours;
    subtotal += itemSubtotal;
  }

  if (!sameNumber(hours, request.requestedHours)) return null;
  if (!sameNumber(subtotal, request.totalCost) || subtotal < 0.01) return null;
  return subtotal;
}

function itemCodes(request) {
  const seen = new Set();
  const codes = [];

  for (const item of request?.items ?? []) {
    const code = textOf(item?.courseCode);
    if (!code || seen.has(code)) continue;
    seen.add(code);
    codes.push(code);
  }

  return codes;
}

function readCourses(list) {
  if (!Array.isArray(list)) return { error: true };

  const seenIds = new Set();
  const seenCodes = new Set();
  const courses = [];

  for (const row of list) {
    const courseId = idOf(row?.course);
    const courseCode = textOf(row?.courseCode);
    if (!courseId || !OBJECT_ID.test(courseId) || !courseCode) return { error: true };
    if (seenIds.has(courseId) || seenCodes.has(courseCode)) return { error: true };
    seenIds.add(courseId);
    seenCodes.add(courseCode);
    courses.push({ courseId, courseCode });
  }

  return { courses };
}

function classifyActivation(activation, codes) {
  const added = readCourses(activation?.addedCourses);
  const alreadyPresent = readCourses(activation?.alreadyPresent);
  if (added.error || alreadyPresent.error) return { error: true };

  const addedIds = new Set(added.courses.map((course) => course.courseId));
  const presentIds = new Set(alreadyPresent.courses.map((course) => course.courseId));
  const addedCodes = new Set(added.courses.map((course) => course.courseCode));
  const presentCodes = new Set(alreadyPresent.courses.map((course) => course.courseCode));

  for (const courseId of addedIds) {
    if (presentIds.has(courseId)) return { error: true };
  }
  for (const code of addedCodes) {
    if (presentCodes.has(code)) return { error: true };
  }
  if (codes.length !== addedCodes.size + presentCodes.size) return { error: true };

  for (const code of codes) {
    const inAdded = addedCodes.has(code);
    const inPresent = presentCodes.has(code);
    if (inAdded === inPresent) return { error: true };
  }

  return { added: added.courses, alreadyPresent: alreadyPresent.courses };
}

function recordIsReversed(record) {
  if (hasDate(record?.reversedAt)) return true;
  if (textOf(record?.reversalNote)) return true;
  return REVERSED_STATUSES.has(record?.status);
}

function recordIsComplete(record) {
  if (!idOf(record?._id) || !idOf(record?.student)) return false;
  if (!textOf(record.requestReference) || !hasDate(record.occurredAt)) return false;
  if (!Number.isFinite(Number(record.amount)) || Number(record.amount) < 0.01) return false;

  if (record.status === "paid") {
    if (record.settlementOption !== "wallet" && record.settlementOption !== "gateway") return false;
    if (!textOf(record.transactionReference)) return false;
    if (textOf(record.deferredChargeReference)) return false;
    return true;
  }

  if (record.status === "deferred") {
    if (record.settlementOption !== "deferred") return false;
    if (!textOf(record.deferredChargeReference) || !textOf(record.installmentLabel)) return false;
    if (textOf(record.transactionReference)) return false;
    return true;
  }

  return false;
}

function settlementMatches(record, request) {
  if (record.status === "paid" && record.settlementOption === "wallet") {
    return (
      request.settlementOption === "payNow" &&
      request.settlementStatus === "paid" &&
      request.paymentMethod === "wallet" &&
      hasDate(request.paidAt) &&
      !request.deferredConfirmation
    );
  }

  if (record.status === "paid" && record.settlementOption === "gateway") {
    return (
      request.settlementOption === "payNow" &&
      request.settlementStatus === "paid" &&
      request.paymentMethod === "gateway" &&
      hasDate(request.paidAt) &&
      !request.deferredConfirmation &&
      referenceOf(request.settledCapture?.transactionId) === referenceOf(record.transactionReference)
    );
  }

  if (record.status === "deferred" && record.settlementOption === "deferred") {
    const confirmation = request.deferredConfirmation;
    return (
      request.settlementOption === "nextInstallment" &&
      request.settlementStatus === "deferredToNextInstallment" &&
      !request.paymentMethod &&
      !request.paidAt &&
      confirmation &&
      sameId(confirmation.financialRecord, record) &&
      textOf(confirmation.deferredChargeReference) === textOf(record.deferredChargeReference) &&
      textOf(confirmation.installmentLabel) === textOf(record.installmentLabel) &&
      sameNumber(confirmation.amount, record.amount)
    );
  }

  return false;
}

function scheduleSlotCourses(schedule, slots) {
  const wanted = new Set((schedule.slots ?? []).map(idOf).filter(Boolean));
  const found = new Set();
  const courseIds = new Set();

  for (const slot of slots ?? []) {
    const slotId = idOf(slot);
    if (!slotId || !wanted.has(slotId)) continue;
    found.add(slotId);
    const courseId = idOf(slot.course);
    if (!courseId) return { error: true };
    courseIds.add(courseId);
  }

  if (found.size !== wanted.size) return { error: true };
  return { courseIds };
}

function isOpenSettlement(request) {
  if (request?.decision !== "approved") return false;
  return (
    request.settlementStatus === "paid" ||
    request.settlementStatus === "deferredToNextInstallment"
  );
}

function activationIsLinked(request, schedule) {
  const activation = request?.activation;
  return Boolean(activation?.appliedAt) && sameId(activation.schedule, schedule);
}

function listedCourse(request, course) {
  const rows = [
    ...(request.activation?.addedCourses ?? []),
    ...(request.activation?.alreadyPresent ?? []),
  ];
  let codeOnly = false;

  for (const row of rows) {
    const courseId = idOf(row?.course);
    const courseCode = textOf(row?.courseCode);
    if (courseId && courseId === course.courseId) return "id";
    if (courseCode && courseCode === course.courseCode) codeOnly = true;
  }

  return codeOnly ? "code" : "";
}

function siblingMentions(request, course) {
  return itemCodes(request).includes(course.courseCode);
}

// Other paid or deferred requests are inspected before any course is called removable.
function classifyAddedCourses({ request, schedule, added, otherRequests }) {
  const scheduleId = idOf(schedule);
  const selfId = idOf(request);
  const removableCourseIds = [];
  const preservedByOtherActivation = [];

  for (const course of added) {
    const coveringRequestIds = new Set();
    let unresolved = false;

    for (const other of otherRequests ?? []) {
      if (!other || sameId(other, selfId)) continue;
      if (!isOpenSettlement(other)) continue;
      if (!sameId(other.schedule, scheduleId)) continue;

      if (!activationIsLinked(other, schedule)) {
        if (siblingMentions(other, course) || listedCourse(other, course)) unresolved = true;
        continue;
      }

      const listed = listedCourse(other, course);
      if (listed === "id") {
        coveringRequestIds.add(idOf(other));
        continue;
      }

      if (listed === "code" || siblingMentions(other, course)) unresolved = true;
    }

    if (unresolved) {
      return {
        error: refuse(
          "OTHER_ACTIVATION_UNKNOWN",
          "Another paid or deferred request on this schedule does not record this course."
        ),
      };
    }

    if (coveringRequestIds.size > 0) {
      preservedByOtherActivation.push({
        courseId: course.courseId,
        courseCode: course.courseCode,
        coveringRequestIds: [...coveringRequestIds].sort(),
      });
    } else {
      removableCourseIds.push(course.courseId);
    }
  }

  return { removableCourseIds, preservedByOtherActivation };
}

function reviewRecord(record) {
  if (!record) {
    return refuse("FINANCIAL_RECORD_NOT_FOUND", "That extra-hours financial record was not found.");
  }

  if (record.origin === "demo") {
    return refuse("DEMO_RECORD", "Sample financial records cannot be reversed.");
  }

  if (record.origin !== "payment") {
    return refuse("INELIGIBLE_RECORD", "Only a real extra-hours payment can be reversed.");
  }

  if (recordIsReversed(record)) {
    return refuse("ALREADY_REVERSED", "This charge has already been reversed.");
  }

  if (!OPEN_STATUSES.has(record.status)) {
    return refuse(
      "INELIGIBLE_STATUS",
      "Only a paid charge or an unpaid deferred charge can be reversed."
    );
  }

  if (!recordIsComplete(record)) {
    return refuse("INCOMPLETE_RECORD", "This financial record is incomplete.");
  }

  return null;
}

/**
 * Pure check. `slots` are the Slot documents for this schedule.
 * `otherRequests` are other extra-hours requests used only to see which
 * added courses another active activation still relies on.
 */
export function evaluateExtraHoursReversal({
  record,
  request = null,
  schedule = null,
  slots = [],
  otherRequests = [],
} = {}) {
  const recordRefusal = reviewRecord(record);
  if (recordRefusal) return recordRefusal;

  if (!OBJECT_ID.test(textOf(record.requestReference))) {
    return refuse("REQUEST_NOT_FOUND", "The extra-hours request for this charge was not found.");
  }

  if (!request) {
    return refuse("REQUEST_NOT_FOUND", "The extra-hours request for this charge was not found.");
  }

  if (!sameId(request, record.requestReference)) {
    return refuse("REQUEST_MISMATCH", "This financial record does not match the extra-hours request.");
  }

  if (!sameId(record.student, request.student)) {
    return refuse("STUDENT_MISMATCH", "This financial record does not belong to the request's student.");
  }

  const cost = approvedCost(request);
  if (cost == null) {
    return refuse("COST_MISMATCH", "The itemized cost does not match the approved total.");
  }

  if (!sameNumber(record.amount, cost)) {
    return refuse("AMOUNT_MISMATCH", "The stored amount does not match the approved cost.");
  }

  if (request.decision !== "approved") {
    return refuse("REQUEST_NOT_APPROVED", "Only an approved request can be reversed.");
  }

  if (!settlementMatches(record, request)) {
    return refuse("SETTLEMENT_MISMATCH", "The financial record does not match the request's settlement.");
  }

  if (!request.schedule || !request.term) {
    return refuse("NO_SCHEDULE", "This request is not linked to a term and schedule.");
  }

  if (!request.activation) {
    return refuse("MISSING_ACTIVATION", "This request has no activation to reverse.");
  }

  if (!hasDate(request.activation.appliedAt) || request.activation.extraHoursApplied == null) {
    return refuse("MISSING_ACTIVATION", "This request has no activation to reverse.");
  }

  if (!sameNumber(request.activation.extraHoursApplied, request.requestedHours)) {
    return refuse(
      "INCONSISTENT_ACTIVATION",
      "This request's activation does not match its approved courses."
    );
  }

  if (!schedule) {
    return refuse("NO_SCHEDULE", "This request has no schedule to reverse.");
  }

  if (!sameId(request.schedule, schedule) || !sameId(request.activation.schedule, schedule)) {
    return refuse("SCHEDULE_MISMATCH", "The linked schedule does not match this request.");
  }

  if (!sameId(request.term, schedule.term)) {
    return refuse("TERM_MISMATCH", "The linked term does not match this schedule.");
  }

  if (!sameId(schedule.student, request.student)) {
    return refuse("STUDENT_MISMATCH", "This schedule belongs to a different student.");
  }

  if (schedule.studentType !== "advising") {
    return refuse("SCHEDULE_NOT_ADVISING", "Extra hours can be reversed only on an advising schedule.");
  }

  if (schedule.status === "Processed") {
    return refuse("SCHEDULE_NOT_EDITABLE", "A processed schedule cannot be reversed.");
  }

  if (!EDITABLE.has(schedule.status)) {
    return refuse(
      "SCHEDULE_NOT_EDITABLE",
      "Extra hours can be reversed only while the schedule is a draft."
    );
  }

  const classified = classifyActivation(request.activation, itemCodes(request));
  if (classified.error) {
    return refuse(
      "INCONSISTENT_ACTIVATION",
      "This request's activation does not match its approved courses."
    );
  }

  const selected = new Set((schedule.courses ?? []).map(idOf).filter(Boolean));
  for (const course of classified.added) {
    if (!selected.has(course.courseId)) {
      return refuse("COURSE_MISSING", "An activated course is no longer on the schedule.");
    }
  }

  const slotted = scheduleSlotCourses(schedule, slots);
  if (slotted.error) {
    return refuse("SLOTS_UNAVAILABLE", "The schedule's assigned slots could not be read.");
  }

  for (const course of classified.added) {
    if (slotted.courseIds.has(course.courseId)) {
      return refuse("COURSE_HAS_SLOT", "An activated course already has an assigned slot.");
    }
  }

  const coverage = classifyAddedCourses({
    request,
    schedule,
    added: classified.added,
    otherRequests,
  });
  if (coverage.error) return coverage.error;

  return allow({
    removableCourseIds: coverage.removableCourseIds,
    preservedByOtherActivation: coverage.preservedByOtherActivation,
    preservedAlreadyPresent: classified.alreadyPresent.map((course) => ({
      courseId: course.courseId,
      courseCode: course.courseCode,
    })),
  });
}

function readQuery(query, session) {
  if (session) query.session(session);
  return query;
}

/**
 * Load one financial record and the request, schedule, slots, and other
 * activations needed to judge it. Optional `session` is only for later
 * callers that already have a transaction. This function does not write.
 */
export async function loadExtraHoursReversalEligibility(recordId, options = {}) {
  const id = idOf(recordId).trim();
  if (!OBJECT_ID.test(id)) {
    return refuse("FINANCIAL_RECORD_NOT_FOUND", "That extra-hours financial record was not found.");
  }

  const session = options.session;
  const record = await readQuery(ExtraHoursFinancialRecord.findById(id), session).lean();
  if (!record) {
    return refuse("FINANCIAL_RECORD_NOT_FOUND", "That extra-hours financial record was not found.");
  }

  const reference = textOf(record.requestReference);
  const request = OBJECT_ID.test(reference)
    ? await readQuery(ExtraHoursRequest.findById(reference), session).lean()
    : null;

  let schedule = null;
  let slots = [];
  let otherRequests = [];

  if (request?.schedule && OBJECT_ID.test(idOf(request.schedule))) {
    schedule = await readQuery(StudentSchedule.findById(request.schedule), session).lean();

    if (schedule) {
      const slotIds = (schedule.slots ?? []).map(idOf).filter(Boolean);
      slots = slotIds.length
        ? await readQuery(Slot.find({ _id: { $in: slotIds } }).select("_id course"), session).lean()
        : [];
      otherRequests = await readQuery(
        ExtraHoursRequest.find({
          _id: { $ne: request._id },
          schedule: schedule._id,
          settlementStatus: { $in: ["paid", "deferredToNextInstallment"] },
        }).select("decision settlementOption settlementStatus schedule term activation items"),
        session
      ).lean();
    }
  }

  return evaluateExtraHoursReversal({ record, request, schedule, slots, otherRequests });
}
