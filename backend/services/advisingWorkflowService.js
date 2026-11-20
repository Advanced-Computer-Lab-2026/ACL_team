import ExtraHoursRequest from "../models/ExtraHoursRequest.js";
import ScheduleActivity from "../models/ScheduleActivity.js";
import ScheduleHistory from "../models/ScheduleHistory.js";
import SlotChangeRequest from "../models/SlotChangeRequest.js";
import StudentSchedule from "../models/StudentSchedule.js";
import User from "../models/User.js";
import {
  AdvisingSlotError,
  EDITABLE_STATUSES,
  describe,
  loadSchedule,
  loadStudent,
  offeredGroups,
  overlaps,
  requiredTypes,
} from "./advisingSlotService.js";
import { evaluateProcessingAllowance } from "./extraHoursActivationService.js";
import { notifyStudent } from "./notificationService.js";

/*
| Requirements 80-82 - the steps of an advising schedule after the slots are chosen.
|
|   80  mark a completed and valid schedule "Ready for Student Review"
|   81  process a valid schedule
|   82  reopen a processed schedule, with a reason
|
|   Draft ──80──► Ready for Student Review ──81──► Processed ──82──► Draft
|
| Every step is checked on the server; the page only shows what the server allows.
*/

const READY = "Ready for Student Review";
const REASON_MAX = 500;

// Statuses from which a schedule may be processed
const PROCESSABLE = [READY, "Ready to Process", "Deferred to Next Installment"];

const label = (course) => course.code ?? "A course";

/* ------------------------------------------------------------------ validation */

// Everything that stops a schedule from going on: missing components, courses nobody offers,
// and slots that overlap. An empty list means the schedule is valid.
async function findIssues(schedule, term) {
  const issues = [];

  if (!(schedule.courses ?? []).length) {
    issues.push({ code: "NO_COURSES", message: "No courses have been chosen for this schedule." });
  }

  for (const course of schedule.courses ?? []) {
    const groups = await offeredGroups(course._id, term._id);

    if (groups.length === 0) {
      issues.push({ code: "COURSE_NOT_OFFERED", course: label(course), message: `${label(course)} has no published offering this term.` });
      continue;
    }

    const offered = new Set(groups.map((g) => g.type));

    for (const type of requiredTypes(course, offered)) {
      const assigned = (schedule.slots ?? []).some(
        (s) => s && String(s.course?._id ?? s.course) === String(course._id) && s.type === type
      );

      if (!assigned) {
        issues.push({
          code: "MISSING_COMPONENT",
          course: label(course),
          type,
          message: `${label(course)} still needs a ${type.toLowerCase()} group.`,
        });
      }
    }
  }

  const slots = (schedule.slots ?? []).filter(Boolean);

  for (let i = 0; i < slots.length; i += 1) {
    for (let j = i + 1; j < slots.length; j += 1) {
      if (overlaps(slots[i], slots[j])) {
        issues.push({ code: "SLOT_CLASH", message: `${describe(slots[i])} overlaps ${describe(slots[j])}.` });
      }
    }
  }

  return issues;
}

const pendingRequestCount = (schedule) => SlotChangeRequest.countDocuments({ schedule: schedule._id, status: "Pending" });

/* ------------------------------------------------------------------ what is allowed now */

// The reason a step is not possible right now, or null when it is
async function blockers(schedule, term) {
  const status = schedule.status;
  const issues = await findIssues(schedule, term);
  const pending = await pendingRequestCount(schedule);

  const markReady = EDITABLE_STATUSES.includes(status)
    ? issues.length
      ? `${issues.length} thing${issues.length === 1 ? "" : "s"} must be fixed first.`
      : null
    : status === READY
      ? "The schedule is already ready for the student's review."
      : status === "Processed"
        ? "The schedule is processed. Reopen it first."
        : "The schedule is already past this step.";

  let process = null;

  if (status === "Processed") process = "The schedule is already processed.";
  else if (EDITABLE_STATUSES.includes(status) || status === "Not Started") process = "Mark the schedule ready for the student's review first.";
  else if (pending > 0) process = `${pending} slot-change request${pending === 1 ? " is" : "s are"} still pending. Answer ${pending === 1 ? "it" : "them"} first.`;
  else if (status === "Pending Approval") process = "A coordinator's approval is still pending.";
  else if (status === "Awaiting Payment Choice") process = "The student has not chosen how to pay yet.";
  else if (!PROCESSABLE.includes(status)) process = `A schedule that is ${status} cannot be processed.`;
  else if (issues.length) process = `${issues.length} thing${issues.length === 1 ? "" : "s"} must be fixed first.`;

  // An advising schedule cannot be processed above the standard allowance
  // unless the extra hours were paid and activated, or confirmed onto the
  // next installment and activated. This does not change courses, slots,
  // wallets, or financial records.
  let creditHours = null;
  if (process === null && schedule.studentType === "advising") {
    const account = await User.findById(schedule.student)
      .select("currentSemester gpa advisingReason academicStanding")
      .lean();
    const requests = await ExtraHoursRequest.find({
      student: schedule.student,
      schedule: schedule._id,
      term: term._id,
    })
      .select("decision settlementOption settlementStatus schedule term activation")
      .lean();
    const gate = evaluateProcessingAllowance({ student: account, schedule, term, requests });
    if (gate.blocked) {
      process = gate.message;
      creditHours = { code: gate.code, message: gate.message };
    }
  }

  const reopen = status === "Processed" ? null : "Only a processed schedule can be reopened.";

  return { issues, markReady, process, reopen, pending, creditHours };
}

const activityView = (a) => ({
  id: String(a._id),
  action: a.action,
  at: a.createdAt,
  reason: a.reason ?? "",
  version: a.version ?? null,
  by: a.actor ? { fullName: a.actor.fullName, role: a.actor.role } : null,
});

// What the schedule page needs to show the steps: issues, what each step allows, and the history
export async function getWorkflow(user, studentId, now = new Date(), termId) {
  const student = await loadStudent(user, studentId);
  const { term, schedule } = await loadSchedule(student, now, termId);
  const b = await blockers(schedule, term);

  const history = await ScheduleActivity.find({ schedule: schedule._id })
    .sort({ createdAt: -1 })
    .limit(10)
    .populate("actor", "fullName role")
    .lean();

  return {
    status: schedule.status,
    version: schedule.version ?? 1,
    processedAt: schedule.processedAt ?? null,
    issues: b.issues,
    pendingRequests: b.pending,
    actions: {
      markReady: { allowed: b.markReady === null, reason: b.markReady },
      process: { allowed: b.process === null, reason: b.process },
      reopen: { allowed: b.reopen === null, reason: b.reopen },
    },
    history: history.map(activityView),
  };
}

/* ------------------------------------------------------------------ Requirement 80 */

export async function markReady(user, studentId, now = new Date(), termId) {
  const student = await loadStudent(user, studentId);
  const { term, schedule } = await loadSchedule(student, now, termId);
  const b = await blockers(schedule, term);

  if (b.markReady) {
    throw new AdvisingSlotError(409, b.issues.length && EDITABLE_STATUSES.includes(schedule.status) ? "SCHEDULE_NOT_READY" : "WRONG_STATUS", b.markReady, { issues: b.issues });
  }

  // Only a schedule that is still a draft moves on, even if someone else changed it a moment ago
  const result = await StudentSchedule.updateOne(
    { _id: schedule._id, status: { $in: EDITABLE_STATUSES } },
    { $set: { status: READY, blockingStep: "Student to review the schedule" } }
  );

  if (result.modifiedCount !== 1) {
    throw new AdvisingSlotError(409, "SCHEDULE_CHANGED", "The schedule was changed by someone else. Reload and try again.");
  }

  // Requirement 117: the student is told the schedule is ready to review
  await notifyStudent(student._id, "advising", {
    title: "Your schedule is ready for review",
    message: "Your advisor completed your schedule for the term. Review it, and request a change to a slot if you need one before it is processed.",
    type: "advisingScheduleReadyForReview",
    link: "/slot-changes",
  });

  return { message: `${student.fullName}'s schedule is ready for their review.`, status: READY };
}

/* ------------------------------------------------------------------ Requirement 81 */

export async function processSchedule(user, studentId, now = new Date(), termId) {
  const student = await loadStudent(user, studentId);
  const { term, schedule } = await loadSchedule(student, now, termId);
  const b = await blockers(schedule, term);

  if (b.process) {
    const code =
      schedule.status === "Processed"
        ? "ALREADY_PROCESSED"
        : b.pending > 0
          ? "PENDING_REQUESTS"
          : schedule.status === "Pending Approval"
            ? "APPROVAL_PENDING"
            : schedule.status === "Awaiting Payment Choice"
              ? "PAYMENT_CHOICE_PENDING"
          : b.issues.length && PROCESSABLE.includes(schedule.status)
            ? "SCHEDULE_NOT_READY"
            : b.creditHours
              ? b.creditHours.code
              : "NOT_READY";

    throw new AdvisingSlotError(409, code, b.process, { issues: b.issues });
  }

  const processed = await StudentSchedule.findOneAndUpdate(
    { _id: schedule._id, status: { $in: PROCESSABLE } },
    { $set: { status: "Processed", processedAt: now, processedBy: user._id }, $unset: { blockingStep: "" } },
    { returnDocument: "after" }
  );

  if (!processed) {
    throw new AdvisingSlotError(409, "SCHEDULE_CHANGED", "The schedule was changed by someone else. Reload and try again.");
  }

  await ScheduleActivity.create({
    student: student._id,
    term: term._id,
    schedule: schedule._id,
    action: "Processed",
    actor: user._id,
    actorRole: user.role,
    version: processed.version ?? 1,
  });

  // The global History Schedules page (Req 123-126) reads this model
  await ScheduleHistory.create({
    student: student._id,
    action: "Processed",
    scheduleVersion: processed.version ?? 1,
    performedBy: user._id,
  });

  // Requirement 117: the advising student is told the schedule was processed
  await notifyStudent(student._id, "advising", {
    title: "Your schedule was processed",
    message: "Your schedule is final. You can view and download it from the Schedule page.",
    type: "advisingScheduleProcessed",
    link: "/",
  });

  return { message: `${student.fullName}'s schedule was processed.`, status: "Processed", processedAt: now };
}

/* ------------------------------------------------------------------ Requirement 82 */

export async function reopenSchedule(user, studentId, { reason } = {}, now = new Date(), termId) {
  const cleanReason = typeof reason === "string" ? reason.trim() : "";

  if (!cleanReason) {
    throw new AdvisingSlotError(400, "REASON_REQUIRED", "Give a reason for reopening the schedule.");
  }

  if (cleanReason.length > REASON_MAX) {
    throw new AdvisingSlotError(400, "REASON_TOO_LONG", `The reason can be at most ${REASON_MAX} characters.`);
  }

  const student = await loadStudent(user, studentId);
  const { term, schedule } = await loadSchedule(student, now, termId);

  if (schedule.status !== "Processed") {
    throw new AdvisingSlotError(409, "NOT_PROCESSED", "Only a processed schedule can be reopened.");
  }

  // Back to a draft: hidden from the student until it is completed and marked ready again
  const reopened = await StudentSchedule.findOneAndUpdate(
    { _id: schedule._id, status: "Processed" },
    {
      $set: { status: "Draft", blockingStep: "Advisor to complete and validate the draft" },
      $unset: { processedAt: "", processedBy: "" },
      $inc: { version: 1 },
    },
    { returnDocument: "after" }
  );

  if (!reopened) {
    throw new AdvisingSlotError(409, "SCHEDULE_CHANGED", "The schedule was changed by someone else. Reload and try again.");
  }

  await ScheduleActivity.create({
    student: student._id,
    term: term._id,
    schedule: schedule._id,
    action: "Reopened",
    actor: user._id,
    actorRole: user.role,
    reason: cleanReason,
    version: reopened.version,
  });

  await ScheduleHistory.create({
    student: student._id,
    action: "Reopened",
    scheduleVersion: reopened.version,
    performedBy: user._id,
    reason: cleanReason,
  });

  await notifyStudent(student._id, "advising", {
    title: "Your schedule was reopened",
    message: `Your advisor reopened your processed schedule: ${cleanReason} You will be told when it is ready for your review again.`,
    type: "advisingScheduleReopened",
    link: "/",
  });

  return { message: `${student.fullName}'s schedule was reopened as a draft.`, status: "Draft", version: reopened.version };
}
