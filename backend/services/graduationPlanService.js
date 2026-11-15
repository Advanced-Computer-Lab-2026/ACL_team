import mongoose from "mongoose";

import AcademicTerm from "../models/AcademicTerm.js";
import Course from "../models/Course.js";
import GraduationPlan from "../models/GraduationPlan.js";
import User from "../models/User.js";
import { parseCairoDate } from "../utils/cairoTime.js";
import ExtraHoursRequest from "../models/ExtraHoursRequest.js";
import { calculateCreditHourAllowance, getStudentAcademicHistory } from "./advisingService.js";
import { findApprovedExitExamCourseCode, findRemainingFailedCourses } from "./exitExamService.js";
import { findCurrentTerm } from "./weeklyScheduleService.js";
import { notifyRole, notifyStudent } from "./notificationService.js";

import {
  createNotifications,
  notifyActiveCoordinators,
  safelyNotify,
} from "./inAppNotificationService.js";
/*
| Member 7 - Graduation plans
|
|   103  Advisor creates a plan placing every remaining course in the next Winter,
|        Spring or Summer term (offering seasons and prerequisite order respected)
|   104  update a plan I created while it is a Draft
|   105  delete a plan I created while it is a Draft
|   106  save an unfinished plan as a private Draft (only its Advisor sees it)
|   107  submit a finished plan; it becomes read-only until the Coordinator decides
|   110  view submitted plans and their statuses (Advisor: mine; Coordinator: all)
|   111  Coordinator filters submitted plans by status, Advisor and submission date
|   112  Coordinator searches submitted plans by student ID or Advisor name / email
|   113  Coordinator accepts or rejects a submitted plan with a response note;
|        rejection returns it to its Advisor as a Draft
|   114  the student views their accepted plan
|
| Decisions agreed with the team member:
| - Only the student's assigned Advisor may create a plan; the creator alone edits it.
| - One plan per student.
| - Plan terms are the next Winter, Spring and Summer terms that already exist as
|   Academic Term records after the current term.
| - Electives: the student's remaining elective slots (4 required in total, see
|   electiveProgressService) are part of "every remaining course". The Advisor
|   fills each slot with an elective they can still take; seasons, prerequisites
|   and credit limits apply to electives as to any other course.
| - Per-term credit-hour limit (see creditLimitFor below): every plan term uses
|   the student's current-semester allowance from Req 59
|   (calculateCreditHourAllowance, probation already applied). Summer is capped
|   at 10 hours. A Coordinator-approved extra-hours request linked to the same
|   term adds its hours, never above 34 in total.
*/

export class GraduationPlanError extends Error {
  constructor(status, code, message, details) {
    super(message);
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

const NOTE_MAX = 1000;
const idOf = (value) => (value == null ? null : String(value._id ?? value));
const termLabel = (term) => (term ? `${term.season} ${term.academicYear}` : "Unknown term");

function escapeRegex(text) {
  return String(text).replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

export const SUMMER_CREDIT_CAP = 10;
export const MAX_TERM_CREDIT_HOURS = 34;

/*
| Requirement 103: the maximum credit hours the student may take in one plan term.
| - Winter / Spring: the student's current-semester allowance (Req 59), with
|   the probation reduction already applied
| - Summer: at most 10 hours (or the allowance, if that is lower)
| - plus the hours of Coordinator-approved extra-hours requests linked to that
|   term (Reqs 83-87), never above 34 in total
*/
export function creditLimitFor(student, term, approvedExtraHours = 0) {
  const { allowedHours } = calculateCreditHourAllowance(student);
  const base = term?.season === "Summer" ? Math.min(SUMMER_CREDIT_CAP, allowedHours) : allowedHours;
  const extra = Math.max(Number(approvedExtraHours) || 0, 0);

  return Math.min(base + extra, Math.max(base, MAX_TERM_CREDIT_HOURS));
}

// Extra-hours requests that were cancelled or refunded no longer raise a limit
const REVERSED_SETTLEMENTS = ["cancelled", "refunded"];

// The limit for one plan term, using the extra hours loaded with the plan context
function termCreditLimit(context, term) {
  return creditLimitFor(context.student, term, context.extraHoursByTerm?.get(idOf(term)) ?? 0);
}

// Approved extra hours per plan term: Map(termId -> hours)
async function approvedExtraHoursByTerm(studentId, terms) {
  if (terms.length === 0) return new Map();

  const requests = await ExtraHoursRequest.find({
    student: studentId,
    decision: "approved",
    term: { $in: terms.map((t) => t._id) },
    settlementStatus: { $nin: REVERSED_SETTLEMENTS },
  })
    .select("term requestedHours")
    .lean();

  const byTerm = new Map();
  for (const request of requests) {
    const key = idOf(request.term);
    byTerm.set(key, (byTerm.get(key) ?? 0) + (request.requestedHours ?? 0));
  }

  return byTerm;
}

/*
| Requirements 108-109 (exit exams). Returns the course code of the student's
| single failed course covered by an APPROVED exit-exam request, or null. That
| course may then stay unassigned in the plan.
*/
export async function approvedExitExamCourseCode(studentId) {
  return findApprovedExitExamCourseCode(studentId);
}

/* ------------------------------------------------------------------ *
 * Loading the student and the planning context
 * ------------------------------------------------------------------ */

async function loadAdvisingStudent(studentId) {
  if (!mongoose.isValidObjectId(studentId)) {
    throw new GraduationPlanError(400, "INVALID_STUDENT_ID", "Invalid student ID.");
  }

  const student = await User.findOne({ _id: studentId, role: "student", studentType: "advising" })
    // gpa and advisingReason are needed for the probation rule in the credit-hour limit
    .select("fullName email studentId major currentSemester academicStanding gpa advisingReason assignedAdvisor")
    .populate("assignedAdvisor", "fullName email")
    .lean();

  if (!student) {
    throw new GraduationPlanError(404, "ADVISING_STUDENT_NOT_FOUND", "Advising student was not found.");
  }

  return student;
}

// The next Winter, Spring and Summer terms that exist after the current term, in date order
export async function findPlanTerms(now = new Date()) {
  const current = await findCurrentTerm(now);
  const after = current?.termStart ?? now;

  const upcoming = await AcademicTerm.find({ termStart: { $gt: after } })
    .select("academicYear season termStart termEnd")
    .sort({ termStart: 1 })
    .lean();

  const bySeason = new Map();
  for (const term of upcoming) {
    if (!bySeason.has(term.season)) bySeason.set(term.season, term);
  }

  return [...bySeason.values()].sort((a, b) => new Date(a.termStart) - new Date(b.termStart));
}

// Everything needed to build or check a plan for one student
async function loadPlanContext(student, now) {
  const history = await getStudentAcademicHistory(student._id);
  const planTerms = await findPlanTerms(now);
  const exitExamCode = await approvedExitExamCourseCode(student._id);
  const extraHoursByTerm = await approvedExtraHoursByTerm(student._id, planTerms);

  // Same failed-course count as the exit-exam check (Req 108), so both pages agree
  const failedCodes = new Set((await findRemainingFailedCourses(student._id, history)).map((c) => c.code));

  const courseDocs = await Course.find({ code: { $in: history.remaining.map((c) => c.code) } })
    .select("code")
    .lean();
  const courseIdByCode = new Map(courseDocs.map((c) => [c.code, c._id]));

  const remaining = history.remaining
    .filter((c) => courseIdByCode.has(c.code))
    .map((c) => ({ ...c, courseId: String(courseIdByCode.get(c.code)), failed: failedCodes.has(c.code) }));

  // Req 103: the student's remaining elective slots and the electives that may fill them
  const electives = history.electives ?? { required: 0, completed: [], current: [], remainingCount: 0, options: [] };
  const electiveByCode = new Map(electives.options.map((c) => [c.code, { ...c, elective: true }]));
  const remainingByCode = new Map(remaining.map((c) => [c.code, c]));

  return {
    student,
    planTerms,
    remaining,
    remainingByCode,
    electives,
    electiveByCode,
    // Every course that may be placed: remaining curriculum courses and choosable electives
    plannableByCode: new Map([...remainingByCode, ...electiveByCode]),
    // Prerequisites already satisfied (completed) or being taken now
    satisfiedCodes: new Set([...history.completed, ...history.current].map((c) => c.code)),
    exitExamCode,
    extraHoursByTerm,
  };
}

/* ------------------------------------------------------------------ *
 * Validation
 * ------------------------------------------------------------------ */

// Turns [{ courseCode, termId }] from the client into stored assignment rows.
// Rows with no term are treated as "not placed yet".
function normalizeAssignments(input, context) {
  if (input !== undefined && !Array.isArray(input)) {
    throw new GraduationPlanError(400, "INVALID_ASSIGNMENTS", "Assignments must be a list.");
  }

  const termIds = new Set(context.planTerms.map((t) => idOf(t)));
  const seen = new Set();
  const rows = [];

  for (const row of input ?? []) {
    const code = String(row?.courseCode ?? "").trim();
    const termId = row?.termId ? String(row.termId) : "";

    if (!termId) continue;

    const course = context.plannableByCode.get(code);
    if (!course) {
      throw new GraduationPlanError(
        400,
        "NOT_A_REMAINING_COURSE",
        `${code || "That course"} is not one of the student's remaining courses or electives they can still take.`
      );
    }

    if (!termIds.has(termId)) {
      throw new GraduationPlanError(400, "INVALID_TERM", `The term chosen for ${code} is not one of the next Winter, Spring or Summer terms.`);
    }

    if (seen.has(code)) {
      throw new GraduationPlanError(400, "DUPLICATE_COURSE", `${code} is placed more than once.`);
    }

    seen.add(code);
    rows.push({ course: course.courseId, courseCode: code, term: termId });
  }

  // Req 103: no more electives than the student still needs
  const electivesPlaced = rows.filter((row) => context.electiveByCode.has(row.courseCode)).length;
  if (electivesPlaced > context.electives.remainingCount) {
    throw new GraduationPlanError(
      400,
      "TOO_MANY_ELECTIVES",
      `Only ${context.electives.remainingCount} elective(s) remain for this student, but ${electivesPlaced} were placed.`
    );
  }

  return rows;
}

/*
| Checks a plan against the rules and returns what is wrong, without throwing,
| so an unfinished Draft can still be saved and shown with its problems.
*/
export function validatePlan(context, assignments) {
  const termById = new Map(context.planTerms.map((t, index) => [idOf(t), { ...t, index }]));
  const placedTermByCode = new Map(assignments.map((a) => [a.courseCode, termById.get(idOf(a.term))]));
  const issues = [];

  for (const assignment of assignments) {
    const course = context.plannableByCode.get(assignment.courseCode);
    const term = termById.get(idOf(assignment.term));

    if (!course) {
      issues.push({ type: "notRemaining", courseCode: assignment.courseCode, message: `${assignment.courseCode} is no longer a remaining course or an elective the student can take.` });
      continue;
    }

    if (!term) {
      issues.push({ type: "invalidTerm", courseCode: course.code, message: `${course.code} is placed in a term that is no longer one of the plan terms.` });
      continue;
    }

    // Offering season
    if (course.offeringSeason?.length && !course.offeringSeason.includes(term.season)) {
      issues.push({
        type: "season",
        courseCode: course.code,
        message: `${course.code} is offered only in ${course.offeringSeason.join(" and ")}, not in ${term.season}.`,
      });
    }

    // Prerequisite order: a prerequisite still to be taken must be placed in an EARLIER term
    for (const prerequisite of course.prerequisites ?? []) {
      if (context.satisfiedCodes.has(prerequisite)) continue;
      if (!context.remainingByCode.has(prerequisite)) continue; // not part of this student's outstanding courses

      const prerequisiteTerm = placedTermByCode.get(prerequisite);

      if (!prerequisiteTerm) {
        issues.push({
          type: "prerequisite",
          courseCode: course.code,
          message: `${course.code} needs ${prerequisite}, which is not placed in the plan yet.`,
        });
      } else if (prerequisiteTerm.index >= term.index) {
        issues.push({
          type: "prerequisite",
          courseCode: course.code,
          message: `${course.code} needs ${prerequisite} in an earlier term, but ${prerequisite} is in ${termLabel(prerequisiteTerm)}.`,
        });
      }
    }
  }

  // Credit hours per term (the limit itself waits for the Req 59 allowance code)
  const terms = context.planTerms.map((term, index) => {
    const courses = assignments
      .filter((a) => idOf(a.term) === idOf(term))
      .map((a) => context.plannableByCode.get(a.courseCode))
      .filter(Boolean);
    const creditHours = courses.reduce((sum, c) => sum + (c.creditHours ?? 0), 0);
    const creditLimit = termCreditLimit(context, term);

    if (creditLimit != null && creditHours > creditLimit) {
      issues.push({
        type: "creditHours",
        termId: idOf(term),
        message: `${termLabel(term)} has ${creditHours} credit hours, above the limit of ${creditLimit}.`,
      });
    }

    return { termId: idOf(term), label: termLabel(term), season: term.season, creditHours, creditLimit, courseCodes: courses.map((c) => c.code) };
  });

  const placed = new Set(assignments.map((a) => a.courseCode));
  const unassigned = context.remaining
    .filter((c) => !placed.has(c.code) && c.code !== context.exitExamCode)
    .map((c) => c.code);

  // Req 103: every remaining elective slot must be filled with an elective
  const electivesPlaced = assignments.filter((a) => context.electiveByCode.has(a.courseCode)).length;
  const electivesRemaining = context.electives.remainingCount;
  const electivesUnplaced = Math.max(0, electivesRemaining - electivesPlaced);

  if (electivesPlaced > electivesRemaining) {
    issues.push({
      type: "electives",
      message: `${electivesPlaced} electives are placed, but only ${electivesRemaining} remain for this student.`,
    });
  }

  return {
    issues,
    unassigned,
    electivesRemaining,
    electivesUnplaced,
    exitExamCourseCode: context.exitExamCode && !placed.has(context.exitExamCode) ? context.exitExamCode : null,
    terms,
    readyToSubmit: issues.length === 0 && unassigned.length === 0 && electivesUnplaced === 0,
  };
}

/* ------------------------------------------------------------------ *
 * Views
 * ------------------------------------------------------------------ */

const POPULATE_PLAN = [
  { path: "student", select: "fullName email studentId major currentSemester academicStanding" },
  { path: "advisor", select: "fullName email" },
  { path: "decidedBy", select: "fullName email" },
  { path: "assignments.course", select: "code name creditHours courseType" },
  { path: "assignments.term", select: "academicYear season termStart" },
  { path: "history.by", select: "fullName email role" },
];

const personView = (user) => (user ? { id: idOf(user), fullName: user.fullName, email: user.email } : null);

function planSummary(plan) {
  return {
    id: idOf(plan),
    status: plan.status,
    student: plan.student
      ? {
          id: idOf(plan.student),
          fullName: plan.student.fullName,
          studentId: plan.student.studentId,
          email: plan.student.email,
          major: plan.student.major,
        }
      : null,
    advisor: personView(plan.advisor),
    courseCount: plan.assignments?.length ?? 0,
    submittedAt: plan.submittedAt ?? null,
    decision: plan.decision ?? null,
    decidedAt: plan.decidedAt ?? null,
    updatedAt: plan.updatedAt,
  };
}

function planDetail(plan, validation = null) {
  // Courses grouped by term, in date order
  const byTerm = new Map();
  for (const a of plan.assignments ?? []) {
    const key = idOf(a.term);
    if (!byTerm.has(key)) byTerm.set(key, { termId: key, label: termLabel(a.term), season: a.term?.season, termStart: a.term?.termStart, courses: [] });
    byTerm.get(key).courses.push({
      code: a.course?.code ?? a.courseCode,
      name: a.course?.name ?? "",
      creditHours: a.course?.creditHours ?? 0,
      elective: a.course?.courseType === "elective",
    });
  }

  const terms = [...byTerm.values()]
    .sort((a, b) => new Date(a.termStart) - new Date(b.termStart))
    .map((t) => ({ ...t, creditHours: t.courses.reduce((sum, c) => sum + c.creditHours, 0) }));

  return {
    ...planSummary(plan),
    responseNote: plan.responseNote ?? "",
    decidedBy: personView(plan.decidedBy),
    terms,
    assignments: (plan.assignments ?? []).map((a) => ({ courseCode: a.courseCode, termId: idOf(a.term) })),
    history: (plan.history ?? []).map((h) => ({
      action: h.action,
      at: h.at,
      note: h.note ?? "",
      by: h.by ? { fullName: h.by.fullName, email: h.by.email, role: h.by.role } : null,
    })),
    validation,
  };
}

function contextView(context) {
  return {
    student: {
      id: idOf(context.student),
      fullName: context.student.fullName,
      studentId: context.student.studentId,
      email: context.student.email,
      major: context.student.major,
      currentSemester: context.student.currentSemester,
      academicStanding: context.student.academicStanding,
      assignedAdvisor: personView(context.student.assignedAdvisor),
    },
    planTerms: context.planTerms.map((t) => ({
      id: idOf(t),
      label: termLabel(t),
      season: t.season,
      termStart: t.termStart,
      // Req 103: the most credit hours this student may take in this term
      creditLimit: termCreditLimit(context, t),
      approvedExtraHours: context.extraHoursByTerm?.get(idOf(t)) ?? 0,
    })),
    remaining: context.remaining.map((c) => ({
      code: c.code,
      name: c.name,
      creditHours: c.creditHours,
      prerequisites: c.prerequisites ?? [],
      offeringSeason: c.offeringSeason ?? [],
      recommendedSemester: c.recommendedSemester ?? null,
      failed: c.failed,
    })),
    // Req 103: elective slots still to fill and the electives that may fill them
    electives: {
      required: context.electives.required,
      completedCount: context.electives.completed.length,
      currentCount: context.electives.current.length,
      remainingCount: context.electives.remainingCount,
      options: context.electives.options.map((c) => ({
        code: c.code,
        name: c.name,
        creditHours: c.creditHours,
        prerequisites: c.prerequisites ?? [],
        offeringSeason: c.offeringSeason ?? [],
        failedBefore: Boolean(c.failedBefore),
      })),
    },
    exitExamCourseCode: context.exitExamCode,
  };
}

async function loadPopulatedPlan(planId) {
  return GraduationPlan.findById(planId).populate(POPULATE_PLAN).lean();
}

/* ------------------------------------------------------------------ *
 * Advisor (Requirements 103-107, 110)
 * ------------------------------------------------------------------ */

function assertAssignedAdvisor(student, user) {
  if (idOf(student.assignedAdvisor) !== idOf(user._id)) {
    throw new GraduationPlanError(403, "NOT_ASSIGNED_ADVISOR", "Only the student's assigned advisor can create a graduation plan.");
  }
}

// What the plan editor needs for one student: remaining courses, plan terms and the existing plan
export async function getPlanEditorContext(user, studentId, now = new Date()) {
  const student = await loadAdvisingStudent(studentId);
  const context = await loadPlanContext(student, now);
  const existing = await GraduationPlan.findOne({ student: student._id }).populate(POPULATE_PLAN).lean();

  const isAssignedAdvisor = idOf(student.assignedAdvisor) === idOf(user._id);
  let plan = null;
  let otherPlan = null;

  if (existing && idOf(existing.advisor) === idOf(user._id)) {
    plan = planDetail(existing, validatePlan(context, existing.assignments));
  } else if (existing) {
    // Another Advisor's plan: a Draft stays private, so only say that one exists
    otherPlan = {
      status: existing.status === "Draft" ? "Draft (private)" : existing.status,
      advisor: personView(existing.advisor),
    };
  }

  return {
    ...contextView(context),
    isAssignedAdvisor,
    canCreate: isAssignedAdvisor && !existing,
    plan,
    otherPlan,
  };
}

// Requirements 103, 106: create a plan (it starts as a private Draft)
export async function createGraduationPlan(user, { studentId, assignments } = {}, now = new Date()) {
  const student = await loadAdvisingStudent(studentId);
  assertAssignedAdvisor(student, user);

  const context = await loadPlanContext(student, now);

  if (context.planTerms.length === 0) {
    throw new GraduationPlanError(409, "NO_PLAN_TERMS", "There are no upcoming Winter, Spring or Summer terms yet. An administrator must create them first.");
  }

  const rows = normalizeAssignments(assignments, context);

  let plan;
  try {
    plan = await GraduationPlan.create({
      student: student._id,
      advisor: user._id,
      assignments: rows,
      history: [{ action: "Created", by: user._id, at: now }],
    });
  } catch (error) {
    if (error?.code === 11000) {
      throw new GraduationPlanError(409, "PLAN_EXISTS", "This student already has a graduation plan.");
    }
    throw error;
  }

  const saved = await loadPopulatedPlan(plan._id);
  return planDetail(saved, validatePlan(context, saved.assignments));
}

async function loadOwnPlan(user, planId) {
  if (!mongoose.isValidObjectId(planId)) {
    throw new GraduationPlanError(404, "PLAN_NOT_FOUND", "That graduation plan could not be found.");
  }

  const plan = await GraduationPlan.findOne({ _id: planId, advisor: user._id }).lean();

  // Another Advisor's plan looks exactly like one that does not exist
  if (!plan) {
    throw new GraduationPlanError(404, "PLAN_NOT_FOUND", "That graduation plan could not be found.");
  }

  return plan;
}

function assertDraft(plan, action) {
  if (plan.status !== "Draft") {
    throw new GraduationPlanError(409, "PLAN_NOT_DRAFT", `A ${plan.status.toLowerCase()} plan cannot be ${action}.`);
  }
}

// Requirements 104, 106: update my Draft
export async function updateGraduationPlan(user, planId, { assignments } = {}, now = new Date()) {
  const plan = await loadOwnPlan(user, planId);
  assertDraft(plan, "updated");

  const student = await loadAdvisingStudent(plan.student);
  const context = await loadPlanContext(student, now);
  const rows = normalizeAssignments(assignments, context);

  // The Draft check and the write are one step, so a plan submitted meanwhile is not changed
  const updated = await GraduationPlan.findOneAndUpdate(
    { _id: plan._id, advisor: user._id, status: "Draft" },
    { $set: { assignments: rows }, $push: { history: { action: "Updated", by: user._id, at: now } } },
    { returnDocument: "after" }
  );

  if (!updated) {
    throw new GraduationPlanError(409, "PLAN_NOT_DRAFT", "A submitted plan cannot be updated.");
  }

  const saved = await loadPopulatedPlan(plan._id);
  return planDetail(saved, validatePlan(context, saved.assignments));
}

// Requirement 105: delete my Draft
export async function deleteGraduationPlan(user, planId) {
  const plan = await loadOwnPlan(user, planId);
  assertDraft(plan, "deleted");

  const result = await GraduationPlan.deleteOne({ _id: plan._id, advisor: user._id, status: "Draft" });

  if (result.deletedCount !== 1) {
    throw new GraduationPlanError(409, "PLAN_NOT_DRAFT", "A submitted plan cannot be deleted.");
  }

  return { id: idOf(plan), deleted: true };
}

// Requirement 107: submit my finished Draft
export async function submitGraduationPlan(user, planId, now = new Date()) {
  const plan = await loadOwnPlan(user, planId);
  assertDraft(plan, "submitted again");

  const student = await loadAdvisingStudent(plan.student);
  const context = await loadPlanContext(student, now);
  const validation = validatePlan(context, plan.assignments);

  if (!validation.readyToSubmit) {
    const parts = [];
    if (validation.unassigned.length) parts.push(`not placed yet: ${validation.unassigned.join(", ")}`);
    if (validation.electivesUnplaced) parts.push(`${validation.electivesUnplaced} elective(s) not placed yet`);
    if (validation.issues.length) parts.push(`${validation.issues.length} rule problem(s) to fix`);

    throw new GraduationPlanError(
      409,
      "PLAN_NOT_READY",
      `The plan cannot be submitted yet (${parts.join("; ")}).`,
      validation
    );
  }

  const updated = await GraduationPlan.findOneAndUpdate(
    { _id: plan._id, advisor: user._id, status: "Draft" },
    {
      $set: { status: "Submitted", submittedAt: now },
      $push: { history: { action: "Submitted", by: user._id, at: now } },
    },
    { returnDocument: "after" }
  );

  if (!updated) {
    throw new GraduationPlanError(409, "PLAN_NOT_DRAFT", "This plan was already submitted.");
  }

  await notifyRole("coordinator", {
    title: "Graduation plan requires review",
    message: `${student.fullName} (${student.studentId}) submitted a graduation plan for coordinator review.`,
    type: "graduationPlanSubmitted",
    link: "/graduation-plans/review",
  });

  const saved = await loadPopulatedPlan(plan._id);
  
// Req 120: notify coordinators when a graduation plan is submitted.
await safelyNotify(() =>
  notifyActiveCoordinators({
    title: "Graduation plan submitted",
    message: `A graduation plan for ${saved.student.fullName} has been submitted and requires your review.`,
    type: "graduation_plan_submitted",
    link: `/graduation-plans/review/${planId}`,
  })
);

return planDetail(saved, validatePlan(context, saved.assignments));
}

// Requirement 110 (Advisor): every plan I created, including my private Drafts
export async function listMyGraduationPlans(user) {
  const plans = await GraduationPlan.find({ advisor: user._id })
    .sort({ updatedAt: -1 })
    .populate(POPULATE_PLAN)
    .lean();

  return plans.map(planSummary);
}

/* ------------------------------------------------------------------ *
 * Coordinator (Requirements 110-113)
 * ------------------------------------------------------------------ */

const SUBMITTED_STATUSES = ["Submitted", "Accepted"];

// Requirements 110-112: submitted plans, with optional filters and search. Drafts never appear.
export async function listSubmittedPlans({ status, advisorId, from, to, q } = {}) {
  const filter = { status: { $in: SUBMITTED_STATUSES } };

  if (status) {
    if (!SUBMITTED_STATUSES.includes(status)) {
      throw new GraduationPlanError(400, "INVALID_STATUS", "Status must be Submitted or Accepted.");
    }
    filter.status = status;
  }

  if (advisorId) {
    if (!mongoose.isValidObjectId(advisorId)) {
      throw new GraduationPlanError(400, "INVALID_ADVISOR", "Invalid advisor filter.");
    }
    filter.advisor = advisorId;
  }

  if (from || to) {
    filter.submittedAt = {};
    if (from) filter.submittedAt.$gte = parseCairoDate(String(from));
    if (to) filter.submittedAt.$lte = parseCairoDate(String(to), { endOfDay: true });

    if (Object.values(filter.submittedAt).some((d) => Number.isNaN(d.getTime()))) {
      throw new GraduationPlanError(400, "INVALID_DATE", "Use dates like 2026-11-05.");
    }
  }

  const search = String(q ?? "").trim();
  if (search) {
    const rx = { $regex: escapeRegex(search), $options: "i" };
    const [students, advisors] = await Promise.all([
      User.find({ role: "student", studentId: rx }).select("_id").lean(),
      User.find({ role: "advisor", $or: [{ fullName: rx }, { email: rx }] }).select("_id").lean(),
    ]);

    filter.$or = [
      { student: { $in: students.map((s) => s._id) } },
      { advisor: { $in: advisors.map((a) => a._id) } },
    ];
  }

  const plans = await GraduationPlan.find(filter).sort({ submittedAt: -1 }).populate(POPULATE_PLAN).lean();

  return plans.map(planSummary);
}

export async function submittedPlanFilterOptions() {
  const advisors = await User.find({ role: "advisor" }).select("fullName email").sort({ fullName: 1 }).lean();
  return { statuses: SUBMITTED_STATUSES, advisors: advisors.map(personView) };
}

// Requirement 113: accept or reject a Submitted plan with a response note
export async function decideGraduationPlan(user, planId, { decision, note } = {}, now = new Date()) {
  if (!mongoose.isValidObjectId(planId)) {
    throw new GraduationPlanError(404, "PLAN_NOT_FOUND", "That graduation plan could not be found.");
  }

  if (!["accept", "reject"].includes(decision)) {
    throw new GraduationPlanError(400, "INVALID_DECISION", "Choose accept or reject.");
  }

  const cleanNote = typeof note === "string" ? note.trim() : "";

  if (!cleanNote) {
    throw new GraduationPlanError(400, "NOTE_REQUIRED", "Please write a response note for the advisor.");
  }

  if (cleanNote.length > NOTE_MAX) {
    throw new GraduationPlanError(400, "NOTE_TOO_LONG", `The note can be at most ${NOTE_MAX} characters.`);
  }

  const accepted = decision === "accept";
  const action = accepted ? "Accepted" : "Rejected";

  // Acceptance: visible to the student. Rejection: back to its Advisor as a private Draft.
  const update = {
    $set: {
      status: accepted ? "Accepted" : "Draft",
      decision: action,
      decidedAt: now,
      decidedBy: user._id,
      responseNote: cleanNote,
    },
    $push: { history: { action, by: user._id, at: now, note: cleanNote } },
  };

  if (!accepted) update.$unset = { submittedAt: "" };

  const updated = await GraduationPlan.findOneAndUpdate({ _id: planId, status: "Submitted" }, update, {
    returnDocument: "after",
  });

  if (!updated) {
    const existing = await GraduationPlan.findById(planId).select("status").lean();

    if (!existing || existing.status === "Draft") {
      throw new GraduationPlanError(404, "PLAN_NOT_FOUND", "That graduation plan could not be found.");
    }

    throw new GraduationPlanError(409, "PLAN_NOT_SUBMITTED", `Only a submitted plan can be decided. This plan is ${existing.status.toLowerCase()}.`);
  }

  await notifyStudent(updated.student, "advising", {
    title: `Your graduation plan was ${accepted ? "accepted" : "rejected"}`,
    message: `The coordinator ${accepted ? "accepted" : "rejected"} your graduation plan. ${cleanNote}`,
    type: accepted ? "graduationPlanAccepted" : "graduationPlanRejected",
    link: "/my/graduation-plan",
  });

  return planDetail(await loadPopulatedPlan(planId));
}

/* ------------------------------------------------------------------ *
 * Viewing one plan (Advisor, Coordinator) and the student's own (Req 114)
 * ------------------------------------------------------------------ */

export async function getGraduationPlanForStaff(user, planId, now = new Date()) {
  if (!mongoose.isValidObjectId(planId)) {
    throw new GraduationPlanError(404, "PLAN_NOT_FOUND", "That graduation plan could not be found.");
  }

  const plan = await loadPopulatedPlan(planId);
  const isCreator = plan && idOf(plan.advisor) === idOf(user._id);
  const coordinatorMaySee = plan && user.role === "coordinator" && plan.status !== "Draft";

  // Drafts are private to their Advisor
  if (!plan || (!isCreator && !coordinatorMaySee)) {
    throw new GraduationPlanError(404, "PLAN_NOT_FOUND", "That graduation plan could not be found.");
  }

  const student = await loadAdvisingStudent(idOf(plan.student));
  const context = await loadPlanContext(student, now);

  return {
    ...planDetail(plan, validatePlan(context, plan.assignments.map((a) => ({ ...a, term: idOf(a.term) })))),
    planTerms: contextView(context).planTerms,
  };
}

// Requirement 114: the student sees the plan only after the Coordinator accepts it
export async function getMyAcceptedPlan(user) {
  const plan = await GraduationPlan.findOne({ student: user._id, status: "Accepted" }).populate(POPULATE_PLAN).lean();

  if (!plan) {
    throw new GraduationPlanError(404, "NO_ACCEPTED_PLAN", "You do not have an accepted graduation plan yet.");
  }

  const detail = planDetail(plan);
  // The student sees the plan and the decision, not the internal edit history
  return { ...detail, history: undefined };
}
