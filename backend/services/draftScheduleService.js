import mongoose from "mongoose";
import User from "../models/User.js";
import AcademicTerm from "../models/AcademicTerm.js";
// Registered here so populate("courses") works in every entry point
import "../models/Course.js";
import StudentSchedule from "../models/StudentSchedule.js";

/*
============================================================
M1 – Building advising drafts (Requirements 60, 62, 63, 70-74, 79)
============================================================
*/

export class DraftScheduleError extends Error {
  constructor(status, code, message) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

// Statuses in which the Advisor / Coordinator may still change the draft
export const EDITABLE_STATUSES = ["Draft", "Reopened"];

function termSummary(term) {
  return {
    _id: term._id,
    academicYear: term.academicYear,
    season: term.season,
    advisingDeadline: term.advisingDeadline,
    advisingDeadlinePassed: term.isPastDeadline("advising"),
  };
}

async function loadStudent(studentId) {
  if (!mongoose.isValidObjectId(studentId)) {
    throw new DraftScheduleError(400, "INVALID_STUDENT_ID", "Invalid student ID.");
  }

  const student = await User.findOne({ _id: studentId, role: "student", studentType: "advising" })
    .select("fullName email studentId major currentSemester gpa assignedAdvisor")
    .populate("assignedAdvisor", "fullName email")
    .lean();

  if (!student) {
    throw new DraftScheduleError(404, "ADVISING_STUDENT_NOT_FOUND", "Advising student was not found.");
  }

  return student;
}

// Coordinators may build any advising student's schedule; Advisors only their own students'
function ensureCanBuild(viewer, student) {
  if (viewer.role === "coordinator") return;

  if (
    viewer.role !== "advisor" ||
    String(student.assignedAdvisor?._id) !== String(viewer._id)
  ) {
    throw new DraftScheduleError(
      403,
      "NOT_ASSIGNED_ADVISOR",
      "Only the student's assigned advisor or a coordinator can build this schedule."
    );
  }
}

async function loadTerm(termId) {
  if (!mongoose.isValidObjectId(termId)) {
    throw new DraftScheduleError(400, "INVALID_TERM_ID", "Choose a valid academic term.");
  }

  const term = await AcademicTerm.findById(termId);
  if (!term) {
    throw new DraftScheduleError(404, "TERM_NOT_FOUND", "Academic term was not found.");
  }

  return term;
}

function ensureAdvisingOpen(term) {
  if (term.isPastDeadline("advising")) {
    throw new DraftScheduleError(
      409,
      "ADVISING_DEADLINE_PASSED",
      `The advising deadline for ${term.season} ${term.academicYear} has passed.`
    );
  }
}

function draftSummary(schedule) {
  if (!schedule) return null;

  return {
    _id: schedule._id,
    status: schedule.status,
    editable: EDITABLE_STATUSES.includes(schedule.status),
    version: schedule.version,
    courses: schedule.courses || [],
    slots: schedule.slots || [],
    createdBy: schedule.createdBy || null,
    updatedBy: schedule.updatedBy || null,
    createdAt: schedule.createdAt,
    updatedAt: schedule.updatedAt,
  };
}

async function findSchedule(studentId, termId) {
  return StudentSchedule.findOne({ student: studentId, term: termId })
    .populate("courses", "code name creditHours courseType")
    .populate("createdBy", "fullName")
    .populate("updatedBy", "fullName")
    .lean();
}

/*
 * Terms a draft can be built for: the advising deadline has not passed yet.
 */
export async function listDraftTerms() {
  const terms = await AcademicTerm.find({ advisingDeadline: { $gte: new Date() } }).sort({ termStart: 1 });
  return { terms: terms.map(termSummary) };
}

/*
 * The student's schedule for one term (null when no draft was created yet).
 */
export async function getDraft({ viewer, studentId, termId }) {
  const student = await loadStudent(studentId);
  ensureCanBuild(viewer, student);
  const term = await loadTerm(termId);

  return {
    student,
    term: termSummary(term),
    draft: draftSummary(await findSchedule(student._id, term._id)),
  };
}

/*
 * Requirement 62
 * Creates an open (Draft) schedule for the student in the chosen term.
 * Preferences are shown on the page but are optional: they never block this.
 */
export async function createDraft({ viewer, studentId, termId }) {
  const student = await loadStudent(studentId);
  ensureCanBuild(viewer, student);
  const term = await loadTerm(termId);
  ensureAdvisingOpen(term);

  const existing = await StudentSchedule.exists({ student: student._id, term: term._id });
  if (existing) {
    throw new DraftScheduleError(
      409,
      "SCHEDULE_EXISTS",
      `${student.fullName} already has a schedule for ${term.season} ${term.academicYear}.`
    );
  }

  try {
    await StudentSchedule.create({
      student: student._id,
      term: term._id,
      studentType: "advising",
      status: "Draft",
      courses: [],
      slots: [],
      createdBy: viewer._id,
      updatedBy: viewer._id,
    });
  } catch (error) {
    // Two staff members created it at the same moment: the unique index wins
    if (error?.code === 11000) {
      throw new DraftScheduleError(409, "SCHEDULE_EXISTS", "A schedule for this term already exists.");
    }
    throw error;
  }

  return {
    student,
    term: termSummary(term),
    draft: draftSummary(await findSchedule(student._id, term._id)),
  };
}
