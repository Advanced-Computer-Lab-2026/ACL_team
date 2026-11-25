import mongoose from "mongoose";
import User from "../models/User.js";
import { notifyUser } from "./notificationService.js";
import { notifyActiveCoordinators, safelyNotify } from "./inAppNotificationService.js";
import { withHistory } from "./extraHoursHistory.js";
import { sendAdvisorSystemEmail } from "./emailService.js";
import AcademicRecord from "../models/AcademicRecord.js";
import Course from "../models/Course.js";
import AcademicTerm from "../models/AcademicTerm.js";
import StudentSchedule from "../models/StudentSchedule.js";
import Slot from "../models/Slot.js";

import MandatoryRemovalRequest, { REMOVAL_REASON_TYPES } from "../models/MandatoryRemovalRequest.js";
import ExtraHoursRequest from "../models/ExtraHoursRequest.js";
import { extraHoursGatewayRetryEligible } from "./extraHoursGatewayPaymentService.js";
import { findCurrentTerm } from "./weeklyScheduleService.js";
import { sumScheduleCourseCreditHours } from "../utils/scheduleCreditHours.js";
import GraduationPlan from "../models/GraduationPlan.js";
import { getElectiveProgress } from "./electiveProgressService.js";

export class AdvisingError extends Error {
  constructor(status, code, message) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

function normalizeEmail(email) {
  return String(email || "").trim().toLowerCase();
}

function validateGucEmail(email) {
  return /^[a-zA-Z0-9._%+-]+@guc\.edu\.eg$/i.test(email);
}

// Same business student ID used by schedule lookup, e.g. 64-12345.
const STUDENT_ID_PATTERN = /^\d{2}-\d{4,5}$/;

/*
============================================================
REQUIREMENT 11
Coordinator adds an advisor using GUC email.
============================================================
*/
export async function addAdvisorByEmail(email) {
  const normalizedEmail = normalizeEmail(email);

  if (!validateGucEmail(normalizedEmail)) {
    throw new AdvisingError(
      400,
      "INVALID_GUC_EMAIL",
      "Please provide a valid GUC email address."
    );
  }

  const advisor = await User.findOne({
    email: normalizedEmail,
    role: "advisor",
  });

  if (!advisor) {
    throw new AdvisingError(
      404,
      "ADVISOR_NOT_FOUND",
      "No advisor account was found with this GUC email."
    );
  }

  if (!advisor.active) {
    throw new AdvisingError(
      400,
      "ADVISOR_ACCOUNT_INACTIVE",
      "This advisor account is inactive."
    );
  }

  if (advisor.inAdvisingSystem) {
    throw new AdvisingError(
      409,
      "ADVISOR_ALREADY_ADDED",
      "This advisor is already part of the advising system."
    );
  }

  /*
   * Do not create another advisor account.
   * The existing User account is used.
   */
  advisor.inAdvisingSystem = true;

  await advisor.save();

  /*
   * In-app notification.
   */
  await notifyUser(advisor._id, {
    title: "Added to Advising System",
    message:
      "You have been added to the University Advising System as an advisor.",
    type: "advising",
    link: "/advising",
  });

  /*
   * Email goes to the advisor's GUC email.
   *
   * advisor.email = something@guc.edu.eg
   */
  try {
    await sendAdvisorSystemEmail({
      advisorEmail: advisor.email,
      advisorName: advisor.fullName,
      action: "added",
    });
  } catch (error) {
    /*
     * Email failure should not undo the database action.
     */
    console.error(
      "Failed to send advisor-added email:",
      error.message
    );
  }

  return {
    advisor: {
      id: advisor._id,
      fullName: advisor.fullName,
      email: advisor.email,
      inAdvisingSystem: advisor.inAdvisingSystem,
    },
  };
}

/*
============================================================
REQUIREMENT 12
Coordinator removes an advisor using GUC email.
============================================================
*/
export async function removeAdvisorByEmail(email) {
  const normalizedEmail = normalizeEmail(email);

  if (!validateGucEmail(normalizedEmail)) {
    throw new AdvisingError(
      400,
      "INVALID_GUC_EMAIL",
      "Please provide a valid GUC email address."
    );
  }

  const advisor = await User.findOne({
    email: normalizedEmail,
    role: "advisor",
  });

  if (!advisor) {
    throw new AdvisingError(
      404,
      "ADVISOR_NOT_FOUND",
      "No advisor account was found with this GUC email."
    );
  }

  if (!advisor.inAdvisingSystem) {
    throw new AdvisingError(
      409,
      "ADVISOR_NOT_IN_SYSTEM",
      "This advisor is not currently part of the advising system."
    );
  }

  /*
   * IMPORTANT:
   *
   * We do NOT delete the advisor User.
   *
   * We only remove them from the current advising system.
   */
  advisor.inAdvisingSystem = false;

  await advisor.save();

  /*
   * We deliberately do NOT delete:
   *
   * - advisorHistory
   * - student records
   * - schedule records
   * - previous advising actions
   *
   * The advisor User remains in MongoDB.
   */

  await notifyUser(advisor._id, {
    title: "Removed from Advising System",
    message:
      "You have been removed from the University Advising System. Your previous advising history remains preserved.",
    type: "advising",
    link: "/advising",
  });

  /*
   * Email goes to the advisor's GUC email.
   */
  try {
    await sendAdvisorSystemEmail({
      advisorEmail: advisor.email,
      advisorName: advisor.fullName,
      action: "removed",
    });
  } catch (error) {
    console.error(
      "Failed to send advisor-removed email:",
      error.message
    );
  }

  return {
    advisor: {
      id: advisor._id,
      fullName: advisor.fullName,
      email: advisor.email,
      inAdvisingSystem: advisor.inAdvisingSystem,
    },
  };
}

/*
============================================================
REQUIREMENT 14
Coordinator assigns/reassigns an advisor to an advising student.
============================================================
*/
export async function assignAdvisorToStudent({
  studentId,
  advisorEmail,
  assignedBy,
}) {
  const normalizedEmail = normalizeEmail(advisorEmail);
  const businessStudentId = String(studentId || "").trim();

  if (!STUDENT_ID_PATTERN.test(businessStudentId)) {
    throw new AdvisingError(
      400,
      "INVALID_STUDENT_ID",
      "Student IDs look like 64-12345."
    );
  }

  if (!validateGucEmail(normalizedEmail)) {
    throw new AdvisingError(
      400,
      "INVALID_GUC_EMAIL",
      "Please provide a valid GUC email address."
    );
  }

  if (!assignedBy || !mongoose.isValidObjectId(assignedBy)) {
    throw new AdvisingError(
      401,
      "ASSIGNER_NOT_FOUND",
      "The coordinator could not be identified."
    );
  }

  const [student, advisor] = await Promise.all([
    User.findOne({
      studentId: businessStudentId,
      role: "student",
      studentType: "advising",
    }),

    User.findOne({
      email: normalizedEmail,
      role: "advisor",
      active: true,
      inAdvisingSystem: true,
    }),
  ]);

  if (!student) {
    throw new AdvisingError(
      404,
      "ADVISING_STUDENT_NOT_FOUND",
      "Advising student was not found."
    );
  }

  if (!advisor) {
    throw new AdvisingError(
      404,
      "AVAILABLE_ADVISOR_NOT_FOUND",
      "No active advisor in the advising system was found with this email."
    );
  }

  /*
   * If the student already has this advisor,
   * don't create a duplicate history entry.
   */
  if (
    student.assignedAdvisor &&
    student.assignedAdvisor.toString() === advisor._id.toString()
  ) {
    return {
      student: {
        id: student._id,
        studentId: student.studentId,
        fullName: student.fullName,
      },

      advisor: {
        id: advisor._id,
        fullName: advisor.fullName,
        email: advisor.email,
      },

      reassigned: false,

      message: "This advisor is already assigned to the student.",
    };
  }

  const now = new Date();

  if (!student.advisorHistory) {
    student.advisorHistory = [];
  }

  /*
   * Close the open history row. The current assignment is the one
   * without unassignedAt.
   */
  for (let i = student.advisorHistory.length - 1; i >= 0; i--) {
    const historyEntry = student.advisorHistory[i];

    if (!historyEntry.unassignedAt) {
      historyEntry.unassignedAt = now;
      break;
    }
  }

  /*
   * A student can already have assignedAdvisor set with no history row,
   * which is how seeded advising students are stored. Record that advisor
   * before replacing them so the previous assignment is kept.
   */
  const previousAdvisorId = student.assignedAdvisor;
  const previousAdvisorIsRecorded =
    previousAdvisorId &&
    student.advisorHistory.some(
      (entry) => entry.advisor?.toString() === previousAdvisorId.toString()
    );

  if (previousAdvisorId && !previousAdvisorIsRecorded) {
    student.advisorHistory.push({
      advisor: previousAdvisorId,
      assignedAt: student.createdAt || now,
      unassignedAt: now,
    });
  }

  student.advisorHistory.push({
    advisor: advisor._id,
    assignedBy,
    assignedAt: now,
  });

  /*
   * Update only the current advisor.
   */
  student.assignedAdvisor = advisor._id;

  await student.save();

  /*
   * IMPORTANT:
   *
   * We do NOT modify StudentSchedule.
   *
   * The schedule belongs to the student, not the advisor.
   *
   * Therefore reassignment does not delete/change:
   *
   * - student's schedule
   * - scheduling preferences
   * - requests
   * - plans
   * - previous advisor history
   */

  await notifyUser(advisor._id, {
    title: "New Advising Student Assigned",
    message: `${student.fullName} has been assigned to you as an advising student.`,
    type: "advising",
    link: "/advising",
  });

  return {
    student: {
      id: student._id,
      studentId: student.studentId,
      fullName: student.fullName,
    },

    advisor: {
      id: advisor._id,
      fullName: advisor.fullName,
      email: advisor.email,
    },

    reassigned: true,

    preserved: {
      schedule: true,
      requests: true,
      plans: true,
      advisorHistory: true,
    },
  };
}

/*
============================================================
REQUIREMENT 15
Advising student views their assigned advisor.
============================================================
*/
export async function getMyAdvisor(userId) {
  if (!userId || !mongoose.isValidObjectId(userId)) {
    throw new AdvisingError(
      401,
      "UNAUTHENTICATED",
      "You need to be signed in."
    );
  }

  const student = await User.findOne({
    _id: userId,
    role: "student",
    studentType: "advising",
  })
    .select("fullName email studentId assignedAdvisor")
    .populate("assignedAdvisor", "fullName email");

  if (!student) {
    throw new AdvisingError(
      404,
      "ADVISING_STUDENT_NOT_FOUND",
      "Advising student was not found."
    );
  }

  if (!student.assignedAdvisor) {
    return {
      assigned: false,
      advisor: null,
    };
  }

  return {
    assigned: true,

    advisor: {
      id: student.assignedAdvisor._id,
      fullName: student.assignedAdvisor.fullName,
      email: student.assignedAdvisor.email,
    },
  };
}

/*
============================================================
Coordinator: list advisors currently in advising system.
============================================================
*/
export async function listAdvisingAdvisors() {
  const advisors = await User.find({
    role: "advisor",
    inAdvisingSystem: true,
  })
    .select("fullName email active inAdvisingSystem")
    .sort({ fullName: 1 })
    .lean();

  return advisors;
}

/*
============================================================
Coordinator: list advising students.
============================================================
*/
export async function listAdvisingStudents() {
  const students = await User.find({
    role: "student",
    studentType: "advising",
  })
    .select(
      "fullName email studentId faculty major currentSemester advisingReason assignedAdvisor advisorHistory"
    )
    .populate("assignedAdvisor", "fullName email")
    .populate("advisorHistory.advisor", "fullName email")
    .populate("advisorHistory.assignedBy", "fullName email")
    .sort({ fullName: 1 })
    .lean();

  return students;
}

/*
============================================================
M7 – REQUIREMENTS 50, 51, 52, 53, 54, 55, 56, 61
Advisor student list, academic history, transcript and
mandatory-course candidates.
============================================================
*/

const ADVISING_STATUSES = [
  "Not Started",
  "Draft",
  "Ready for Student Review",
  "Change Request Pending",
  "Pending Approval",
  "Awaiting Payment Choice",
  "Deferred to Next Installment",
  "Ready to Process",
  "Processed",
  "Reopened",
];

const BLOCKING_STEPS = {
  "Not Started": "Advisor to create draft schedule",
  Draft: "Advisor to complete and validate the draft",
  "Ready for Student Review": "Student to review the schedule",
  "Change Request Pending": "Advisor to resolve the slot-change request",
  "Pending Approval": "Coordinator approval required",
  "Awaiting Payment Choice": "Student to choose a payment option",
  "Deferred to Next Installment": "Advisor to process the schedule",
  "Ready to Process": "Advisor to process the schedule",
  Processed: null,
  Reopened: "Advisor to update and re-validate the draft",
};

const SEASON_ORDER = ["Winter", "Spring", "Summer", "First Makeup", "Second Makeup"];

function escapeRegex(text) {
  return String(text).replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function normalizeStatus(value) {
  return String(value || "").replace(/[\s_-]/g, "").toLowerCase();
}

/*
 * Workflow status is CALCULATED from the student's schedule,
 * never stored on the student or edited by an advisor.
 * In Sprint 1 no advising drafts exist, so students are "Not Started".
 */
function calculateWorkflow(student, schedule) {
  const match = schedule
    ? ADVISING_STATUSES.find((s) => normalizeStatus(s) === normalizeStatus(schedule.status))
    : null;
  const workflowStatus = match || "Not Started";

  return {
    workflowStatus,
    blockingStep: BLOCKING_STEPS[workflowStatus] ?? null,
    lastUpdateTime: schedule?.updatedAt || student.updatedAt || null,
    // Sprint 2 request types (slot change, removal, extra hours, exit exam) plug in here
    pendingRequestType: "None",
  };
}

/*
 * Requirement 50, 51, 52
 */
export async function searchAndFilterAdvisingStudents({
  query,
  filters = {},
  currentAdvisorId,
}) {
  const filterQuery = { role: "student", studentType: "advising" };

  const q = String(query || "").trim();
  if (q) {
    const rx = { $regex: escapeRegex(q), $options: "i" };
    filterQuery.$or = [{ studentId: rx }, { fullName: rx }, { email: rx }];
  }

  if (filters.advisorId) {
    const advisorId = filters.advisorId === "me" ? currentAdvisorId : filters.advisorId;
    if (!mongoose.isValidObjectId(advisorId)) {
      throw new AdvisingError(400, "INVALID_ADVISOR_FILTER", "Invalid advisor filter.");
    }
    filterQuery.assignedAdvisor = advisorId;
  }
  if (filters.major) filterQuery.major = filters.major;
  if (filters.advisingReason) filterQuery.advisingReason = filters.advisingReason;

  const students = await User.find(filterQuery)
    .select(
      "fullName email studentId faculty major currentSemester academicStanding advisingReason assignedAdvisor updatedAt"
    )
    .populate("assignedAdvisor", "fullName email")
    .sort({ fullName: 1 })
    .lean();

  const schedules = await StudentSchedule.find({
    student: { $in: students.map((s) => s._id) },
  })
    .sort({ updatedAt: -1 })
    .lean();

  const latestSchedule = new Map();
  for (const schedule of schedules) {
    const key = String(schedule.student);
    if (!latestSchedule.has(key)) latestSchedule.set(key, schedule);
  }

  let result = students.map((s) => ({
    ...s,
    ...calculateWorkflow(s, latestSchedule.get(String(s._id))),
  }));

  if (filters.scheduleStatus) {
    result = result.filter((s) => s.workflowStatus === filters.scheduleStatus);
  }
  if (filters.pendingRequestType) {
    result = result.filter((s) => s.pendingRequestType === filters.pendingRequestType);
  }

  return result;
}

/*
 * Advisor filter options (Requirement 52).
 */
export async function listAdvisorOptions() {
  return User.find({ role: "advisor", active: true })
    .select("fullName email")
    .sort({ fullName: 1 })
    .lean();
}

/*
 * Loads one student for Requirements 54-56 and 61.
 * Staff routes (Advisor / Coordinator) only see ADVISING students.
 * The student's own /my/... routes pass { includeNormal: true } so that
 * normal students can also see their own academic history and transcript.
 */
async function loadAdvisingStudent(studentId, { includeNormal = false } = {}) {
  if (!mongoose.isValidObjectId(studentId)) {
    throw new AdvisingError(400, "INVALID_STUDENT_ID", "Invalid student ID.");
  }

  const query = { _id: studentId, role: "student" };
  if (!includeNormal) query.studentType = "advising";

  const student = await User.findOne(query)
    .select(
      "fullName email studentId studentType major currentSemester gpa academicStanding advisingReason assignedAdvisor updatedAt"
    )
    .populate("assignedAdvisor", "fullName email")
    .lean();

  if (!student) {
    if (includeNormal) {
      throw new AdvisingError(404, "STUDENT_NOT_FOUND", "Student was not found.");
    }
    throw new AdvisingError(404, "ADVISING_STUDENT_NOT_FOUND", "Advising student was not found.");
  }

  return student;
}

function recordOrder(record) {
  const startYear = parseInt(String(record.academicYear).split("/")[0], 10) || 0;
  return startYear * 10 + SEASON_ORDER.indexOf(record.season);
}

export function belongsToMajor(course, major) {
  if (course.curriculum && course.curriculum.length) {
    return course.curriculum.some((c) => c.major === major);
  }
  return course.major === major || course.major === "both";
}

export function semesterForMajor(course, major) {
  const entry = (course.curriculum || []).find((c) => c.major === major);
  return entry ? entry.semester : course.recommendedSemester;
}

function studentSummary(student) {
  return {
    fullName: student.fullName,
    studentId: student.studentId,
    email: student.email,
    major: student.major,
    currentSemester: student.currentSemester,
    gpa: student.gpa,
    academicStanding: student.academicStanding,
    assignedAdvisor: student.assignedAdvisor
      ? {
          id: student.assignedAdvisor._id,
          fullName: student.assignedAdvisor.fullName,
          email: student.assignedAdvisor.email,
        }
      : null,
  };
}

/*
 * Requirement 55
 * Academic years the student actually has records for (newest first).
 */
export async function getStudentYears(studentId, options = {}) {
  const student = await loadAdvisingStudent(studentId, options);
  const years = await AcademicRecord.distinct("academicYear", { student: student._id });
  return { years: years.sort().reverse() };
}

/*
 * Requirement 55
 * Transcript for one academic year, grouped into the sessions that have records,
 * in the order Winter, Spring, Summer, First Makeup, Second Makeup.
 */
export async function getStudentTranscriptByYear(studentId, year, options = {}) {
  const student = await loadAdvisingStudent(studentId, options);

  const records = await AcademicRecord.find({ student: student._id, academicYear: year })
    .populate("course", "code name creditHours")
    .lean();

  if (!records.length) {
    throw new AdvisingError(404, "NO_RECORDS_FOUND", `No records found for the academic year ${year}.`);
  }

  const sessions = SEASON_ORDER.map((season) => {
    const courses = records
      .filter((r) => r.season === season)
      .map((r) => ({
        code: r.course?.code || r.courseCode,
        name: r.course?.name || "Unknown course",
        creditHours: r.creditHours ?? r.course?.creditHours ?? 0,
        grade: r.grade || "-",
        gradePoints: typeof r.gradePoints === "number" ? r.gradePoints : null,
        status: r.status,
      }));

    const graded = courses.filter((c) => c.gradePoints !== null);
    const hours = graded.reduce((sum, c) => sum + c.creditHours, 0);
    const gpa = hours
      ? Number((graded.reduce((sum, c) => sum + c.gradePoints * c.creditHours, 0) / hours).toFixed(2))
      : null;

    return { season, gpa, courses };
  }).filter((session) => session.courses.length > 0);

  return { year, student: studentSummary(student), sessions };
}

/*
 * Requirement 54 (and 61 for Advisors / Coordinators)
 */
export async function getStudentAcademicHistory(studentId, options = {}) {
  const student = await loadAdvisingStudent(studentId, options);
  const currentTerm = await findCurrentTerm();

  const records = await AcademicRecord.find({ student: student._id })
    .populate("course", "code name creditHours")
    .lean();
  records.sort((a, b) => recordOrder(a) - recordOrder(b));

  // Group every attempt by course code (in chronological order)
  const attemptsByCourse = new Map();
  for (const r of records) {
    const code = r.course?.code || r.courseCode;
    if (!attemptsByCourse.has(code)) attemptsByCourse.set(code, []);
    attemptsByCourse.get(code).push(r);
  }

  const completed = [];
  const current = [];
  const lastFailed = new Map();
  const unattendedCodes = new Set();

  for (const [code, attempts] of attemptsByCourse) {
    const passed = attempts.filter((a) => a.status === "passed");
    const inProgress = attempts.find((a) => a.status === "inProgress");

    if (passed.length) {
      const r = passed[passed.length - 1];
      completed.push({
        code,
        name: r.course?.name || "Unknown course",
        grade: r.grade || "-",
        gradePoints: r.gradePoints ?? null,
        creditHours: r.creditHours ?? r.course?.creditHours ?? 0,
        season: r.season,
        year: r.academicYear,
      });
    } else if (inProgress) {
      current.push({
        code,
        name: inProgress.course?.name || "Unknown course",
        creditHours: inProgress.creditHours ?? inProgress.course?.creditHours ?? 0,
        season: inProgress.season,
        year: inProgress.academicYear,
      });
    } else {
      const failed = [...attempts].reverse().find((a) => a.status === "failed");
      if (failed) lastFailed.set(code, failed);
      else if (attempts.some((a) => a.status === "unattended")) unattendedCodes.add(code);
    }
  }

  const completedHours = completed.reduce((sum, c) => sum + c.creditHours, 0);
  const completedCodes = new Set(completed.map((c) => c.code));
  const currentCodes = new Set(current.map((c) => c.code));

  // Required curriculum courses of the student's major (electives excluded)
  const courses = await Course.find({ courseType: { $ne: "elective" }, active: { $ne: false } }).lean();
  const majorCourses = courses
    .filter((c) => belongsToMajor(c, student.major))
    .map((c) => ({ ...c, semester: semesterForMajor(c, student.major) }))
    .sort((a, b) => (a.semester || 99) - (b.semester || 99) || a.code.localeCompare(b.code));

  const approvedRemovals = new Set(await getApprovedRemovals(student._id));
  const remaining = [];
  const mandatoryCandidates = [];

  for (const course of majorCourses) {
    if (completedCodes.has(course.code) || currentCodes.has(course.code)) continue;

    const info = {
      code: course.code,
      name: course.name,
      creditHours: course.creditHours,
      prerequisites: course.prerequisites || [],
      offeringSeason: course.offeringSeason || [],
      recommendedSemester: course.semester ?? null,
    };
    remaining.push(info);

    // Requirement 61: failed and unattended courses are mandatory unless an approved removal applies
    if (approvedRemovals.has(course.code)) continue;

    const failed = lastFailed.get(course.code);
    if (failed) {
      mandatoryCandidates.push({
        ...info,
        reason: "Failed",
        lastGrade: failed.grade || "F",
        lastSession: `${failed.season} ${failed.academicYear}`,
        lastSeason: failed.season,
      });
    } else if (
      unattendedCodes.has(course.code) ||
      (!attemptsByCourse.has(course.code) &&
        course.semester &&
        course.semester < student.currentSemester)
    ) {
      mandatoryCandidates.push({
        ...info,
        reason: "Unattended",
        lastGrade: null,
        lastSession: null,
        lastSeason: null,
      });
    }
  }

    const pending = new Set(await getPendingRemovals(student._id));
    const extraHoursAllowance =
      student.studentType === "advising"
        ? await getCurrentExtraHoursAllowance({
            student,
            studentId: student._id,
            term: currentTerm,
          })
        : null;

  return {
    student: studentSummary(student),
    currentTerm: currentTerm ? { season: currentTerm.season } : null,
      extraHoursAllowance,
    completedHours,
    completed,
    current,
    remaining,
    electives: await getElectiveProgress(student),
    mandatoryCandidates: mandatoryCandidates.map((c) => ({
      ...c,
      removalPending: pending.has(c.code),
    })),
  };

}

/*
 * Requirement 61 hook: course codes removed from the mandatory list by an
 * approved removal request (Requirements 64-69, Sprint 2). Removes nothing for now.
 */
async function getApprovedRemovals(studentId) {
  const rows = await MandatoryRemovalRequest.find({ student: studentId, status: "approved" }).select("courseCode").lean();
  return rows.map((r) => r.courseCode);
}

async function getPendingRemovals(studentId) {
  const rows = await MandatoryRemovalRequest.find({ student: studentId, status: "pending" }).select("courseCode").lean();
  return rows.map((r) => r.courseCode);
}
/*
============================================================
REQUIREMENT 64
Advisor requests removal of a mandatory course with a reason.
============================================================
*/
// Fill in with the real restricted CS / Math / Physics pairs from the spec.
// Restricted groups from requirement 64, taken from the course-code prefix.
function restrictedGroup(code) {
  const prefix = String(code || "").trim().split(/\s+/)[0].toUpperCase();
  if (prefix === "CSEN") return "CS";
  if (prefix === "MATH") return "Math";
  if (prefix.startsWith("PHYS")) return "Physics"; // PHYS, PHYSp, PHYSt
  return null;
}

export async function createMandatoryRemovalRequest({
  studentId, courseCode, reasonType, reason, advisorId,
}) {

  if (!advisorId || !mongoose.isValidObjectId(advisorId)) {
    throw new AdvisingError(401, "UNAUTHENTICATED", "You need to be signed in.");
  }
  const advisor = await User.findOne({ _id: advisorId, role: "advisor", active: true });
  
  if (!advisor) throw new AdvisingError(403, "ADVISOR_NOT_FOUND", "Advisor account was not found.");
  
    if (!mongoose.isValidObjectId(studentId)) {
    throw new AdvisingError(400, "INVALID_STUDENT_ID", "Invalid student ID.");
  }
  const advisingStudent = await User.findOne({
    _id: studentId,
    role: "student",
    studentType: "advising",
  }).select("fullName studentId assignedAdvisor");

  if (!advisingStudent) {
    throw new AdvisingError(404, "ADVISING_STUDENT_NOT_FOUND", "Advising student was not found.");
  }
  if (!advisingStudent.assignedAdvisor || String(advisingStudent.assignedAdvisor) !== String(advisor._id)) {
    throw new AdvisingError(
      403,
      "NOT_ASSIGNED_ADVISOR",
      "Only the student's assigned advisor can request the removal of a mandatory course."
    );
  }

  const reasonText = String(reason || "").trim();
  if (!reasonText) throw new AdvisingError(400, "REASON_REQUIRED", "Please provide a reason for the removal.");
  if (!REMOVAL_REASON_TYPES.includes(reasonType)) {
    throw new AdvisingError(400, "INVALID_REASON_TYPE", "Please choose a valid removal reason.");
  }

  const code = String(courseCode || "").trim();
  const history = await getStudentAcademicHistory(studentId); // validates the student too
  const candidate = history.mandatoryCandidates.find((c) => c.code === code);

  if (!candidate) {
    throw new AdvisingError(404, "NOT_MANDATORY_COURSE", "This course is not currently a mandatory course for the student.");
  }
  if (candidate.removalPending) {
    throw new AdvisingError(409, "REQUEST_ALREADY_PENDING", "A removal request for this course is already pending.");
  }

  const failedCount = history.mandatoryCandidates.filter((c) => c.reason === "Failed").length;
  const usedMakeup = ["First Makeup", "Second Makeup"];

  switch (reasonType) {
    case "incorrect_first_makeup":
      // every student gets a first makeup, so a course that hasn't had one yet shouldn't be mandatory
      if (candidate.reason !== "Failed" || usedMakeup.includes(candidate.lastSeason)) {
        throw new AdvisingError(400, "NOT_FIRST_MAKEUP_ELIGIBLE", "The student has no unused first makeup for this course.");
      }
      break;
    case "incorrect_second_makeup":
      // second makeup only if the student has one or two failed courses
      if (candidate.lastSeason !== "First Makeup" || failedCount < 1 || failedCount > 2) {
        throw new AdvisingError(400, "NOT_SECOND_MAKEUP_ELIGIBLE", "A second makeup requires a failed first makeup and only one or two failed courses.");
      }
      break;
    case "deferral_over_157_hours":
      if (!(history.completedHours > 157)) {
        throw new AdvisingError(400, "HOURS_NOT_EXCEEDED", "The student has not completed more than 157 hours.");
      }
      break;
    case "deferral_restricted_pair":
      // The course is only removed (deferred); no other course is chosen to replace it
      if (!restrictedGroup(code)) {
        throw new AdvisingError(
          400,
          "NOT_RESTRICTED_PAIR",
          "Only a CS, Math or Physics course can be deferred for a restricted pair."
        );
      }
      break;
  }

  const request = await MandatoryRemovalRequest.create({
    student: studentId,
    advisor: advisor._id,
    courseCode: code,
    courseName: candidate.name,
    reasonType,
    reason: reasonText,
  });

  // Requirement 120: the Coordinator is told a removal request is waiting for a decision
  await safelyNotify(() =>
    notifyActiveCoordinators({
      title: "Mandatory-course removal request needs a decision",
      message: `${advisor.fullName} asked to remove ${code} from the mandatory courses of ${advisingStudent.fullName} (${advisingStudent.studentId}).`,
      type: "mandatoryRemovalRequestSubmitted",
      link: "/coordinator/mandatory-removals",
    })
  );

  return { request };
}
/*
============================================================
REQUIREMENTS 65, 66, 67, 68
Coordinator lists, searches, filters and opens mandatory-course removal requests.
============================================================
*/
const REMOVAL_STATUSES = ["pending", "approved", "rejected"];

export async function listMandatoryRemovalRequestsForCoordinator({ query, filters = {} }) {
  const match = {};

  // Requirement 66: student ID, course code, or advisor name / GUC email
  const q = String(query || "").trim();
  if (q) {
    const rx = { $regex: escapeRegex(q), $options: "i" };
    const [students, advisors] = await Promise.all([
      User.find({ role: "student", studentId: rx }).select("_id").lean(),
      User.find({ role: "advisor", $or: [{ fullName: rx }, { email: rx }] }).select("_id").lean(),
    ]);

    match.$or = [
      { student: { $in: students.map((s) => s._id) } },
      { advisor: { $in: advisors.map((a) => a._id) } },
      { courseCode: rx },
    ];
  }

  // Requirement 67: advisor, status and submission date
  if (filters.advisorId) {
    if (!mongoose.isValidObjectId(filters.advisorId)) {
      throw new AdvisingError(400, "INVALID_ADVISOR_FILTER", "Invalid advisor filter.");
    }
    match.advisor = filters.advisorId;
  }

  if (filters.status) {
    if (!REMOVAL_STATUSES.includes(filters.status)) {
      throw new AdvisingError(400, "INVALID_STATUS_FILTER", "Invalid status filter.");
    }
    match.status = filters.status;
  }

  // One submission date (the whole day), or a from / to range
  const dateFrom = filters.submittedOn || filters.dateFrom;
  const dateTo = filters.submittedOn || filters.dateTo;

  if (dateFrom || dateTo) {
    match.createdAt = {};

    if (dateFrom) {
      const from = new Date(`${dateFrom}T00:00:00`);
      if (Number.isNaN(from.getTime())) {
        throw new AdvisingError(400, "INVALID_DATE_FILTER", "Invalid submission date.");
      }
      match.createdAt.$gte = from;
    }

    if (dateTo) {
      const to = new Date(`${dateTo}T23:59:59.999`);
      if (Number.isNaN(to.getTime())) {
        throw new AdvisingError(400, "INVALID_DATE_FILTER", "Invalid submission date.");
      }
      match.createdAt.$lte = to;
    }
  }

  // Requirement 65 and 68: every request with the details needed to open it
  const requests = await MandatoryRemovalRequest.find(match)
    .populate("student", "fullName studentId email major currentSemester gpa")
    .populate("advisor", "fullName email")
    .populate("decidedBy", "fullName email")
    .sort({ createdAt: -1 })
    .lean();

  return { requests };
}

/*
============================================================
REQUIREMENT 83
Advisor requests extra credit hours for an advising student.
============================================================
*/
const MAX_TOTAL_HOURS = 34;
const MAX_EXTRA_NOT_GRADUATING = 3;
const REPEATED_PRICE_PER_HOUR = 1000;     // EGP
const NEW_PRICE_PER_HOUR = 800;           // EGP

// Requirement 59: standard credit-hour allowance by semester.
// TODO: if your teammate builds this for req 59, import theirs instead.
export function standardAllowanceForSemester(semester) {
  const s = Number(semester);
  if (s >= 8) return 24;
  if (s === 7) return 28;
  if (s === 5 || s === 6) return 30;
  if (s === 3 || s === 4) return 34;
  return null; // semesters 1-2 are not defined in the spec
}

// Requirement 113: a Coordinator-accepted graduation plan confirms the student
// can finish within one year.
// TODO: connect to the graduation-plan model (reqs 103-113) once it exists.
//hetet hadi
// Requirement 113: "graduating within one year" = the Coordinator has accepted
// the student's graduation plan. A plan places every remaining course in the next
// Winter, Spring and Summer terms, so an accepted plan means the student can finish
// within a year. Drafts, submitted plans and rejected plans (which go back to Draft)
// do not count.
async function hasAcceptedGraduationPlan(studentId) {
  return Boolean(await GraduationPlan.exists({ student: studentId, status: "Accepted" }));
}

async function getCurrentExtraHoursAllowance({ student, studentId, term }) {
  const allowance = calculateCreditHourAllowance(student);
  const graduatingWithinOneYear = await hasAcceptedGraduationPlan(studentId);
  const maxExtraHours = allowance.canRequestIncrease
    ? graduatingWithinOneYear
      ? Math.max(0, MAX_TOTAL_HOURS - allowance.allowedHours)
      : MAX_EXTRA_NOT_GRADUATING
    : 0;
  const schedule = term
    ? await StudentSchedule.findOne({ student: studentId, term: term._id })
        .select("status courses mandatoryCourses mandatorySelectedAt")
        .populate("courses", "creditHours")
        .lean()
    : null;
  const currentHours = sumScheduleCourseCreditHours(schedule?.courses);
  const maximumTotalHours = allowance.allowedHours + maxExtraHours;

  return {
    canRequestIncrease: allowance.canRequestIncrease && Boolean(term),
    onProbation: allowance.onProbation,
    draftExists: Boolean(schedule),
    draftEditable: ["Draft", "Reopened"].includes(schedule?.status),
    graduatingWithinOneYear,
    standardAllowance: allowance.allowedHours,
    maxExtraHours,
    maximumTotalHours,
    currentHours,
    remainingHours: Math.max(0, maximumTotalHours - currentHours),
  };
}

// A course in one of these requests cannot be asked for again: it is waiting for the
// Coordinator, or it was approved and not cancelled or refunded
function openExtraHoursRequestsMatch(studentId, exceptRequestId = null) {
  const match = {
    student: studentId,
    $or: [
      { decision: "pending" },
      { decision: "approved", settlementStatus: { $nin: ["cancelled", "refunded"] } },
    ],
  };
  if (exceptRequestId) match._id = { $ne: exceptRequestId };
  return match;
}

// The courses already in the student's open requests, and the hours still waiting for a decision
async function otherOpenExtraHoursRequests(studentId, exceptRequestId = null) {
  const open = await ExtraHoursRequest.find(openExtraHoursRequestsMatch(studentId, exceptRequestId))
    .select("decision items requestedHours")
    .lean();

  return {
    requestedCodes: new Set(open.flatMap((r) => r.items.map((i) => i.courseCode))),
    pendingHours: open.filter((r) => r.decision === "pending").reduce((sum, r) => sum + (r.requestedHours || 0), 0),
  };
}

// One set of rules for submit (req 83), edit and approval (req 87).
// otherPendingHours: hours in the student's other pending requests, which count against the same limit.
async function checkExtraHoursEligibility({ student, studentId, requestedHours, otherPendingHours = 0 }) {
  const term = await findCurrentTerm();
  if (!term) {
    throw new AdvisingError(409, "NO_CURRENT_TERM", "There is no academic term in progress.");
  }
  const allowance = await getCurrentExtraHoursAllowance({ student, studentId, term });
  if (!allowance.canRequestIncrease) {
    throw new AdvisingError(400, "PROBATION_STUDENT", "Probation students cannot receive extra hours.");
  }
  if (!allowance.draftExists) {
    throw new AdvisingError(409, "DRAFT_REQUIRED", "Create a draft schedule before requesting extra hours.");
  }
  if (!allowance.draftEditable) {
    throw new AdvisingError(409, "DRAFT_NOT_EDITABLE", "Extra hours can only be requested while the draft is editable.");
  }
  if (allowance.currentHours <= 0) {
    throw new AdvisingError(
      409,
      "DRAFT_HAS_NO_COURSES",
      "Add at least one course to the draft schedule before requesting extra hours."
    );
  }
  const { standardAllowance, maxExtraHours, maximumTotalHours, currentHours, remainingHours, graduatingWithinOneYear } = allowance;
  if (standardAllowance === null) {
    throw new AdvisingError(400, "ALLOWANCE_NOT_DEFINED", "The standard credit-hour allowance is not defined for this student's semester.");
  }
  const totalHoursAfter = currentHours + otherPendingHours + requestedHours;

  if (maxExtraHours <= 0) {
    throw new AdvisingError(400, "NO_EXTRA_HOURS_ALLOWED", `This student's standard allowance (${standardAllowance}) already equals the ${MAX_TOTAL_HOURS}-hour maximum.`);
  }
  if (requestedHours + otherPendingHours > remainingHours) {
    const left = Math.max(0, remainingHours - otherPendingHours);
    throw new AdvisingError(
      400,
      "OVER_EXTRA_ALLOWANCE",
      otherPendingHours > 0
        ? `The current schedule has ${currentHours} hours and other pending requests hold ${otherPendingHours} more, so ${left} hours remain under the ${maximumTotalHours}-hour limit.`
        : `The current schedule has ${currentHours} hours and ${remainingHours} hours remain under the ${maximumTotalHours}-hour limit.`
    );
  }

  return { standardAllowance, maxExtraHours, totalHoursAfter, graduatingWithinOneYear };
}

// Requirement 83: checks each requested course and prices it. blockedCodes are courses already
// in the student's other open requests, which cannot be requested twice.
async function buildExtraHoursLineItems({ studentId, items, blockedCodes = new Set() }) {
  if (!Array.isArray(items) || items.length === 0) {
    throw new AdvisingError(400, "NO_COURSES_SELECTED", "Select at least one course and the requested hours.");
  }

  const history = await getStudentAcademicHistory(studentId);
  const season = history.currentTerm?.season;
  if (!season) {
    throw new AdvisingError(409, "NO_CURRENT_TERM", "There is no academic term in progress.");
  }

  // Failed courses are repeated-course hours (EGP 1,000); everything else is new (EGP 800)
  const repeatedCodes = new Set(
    history.mandatoryCandidates.filter((c) => c.reason === "Failed").map((c) => c.code)
  );

  const seen = new Set();
  const lineItems = items.map((item) => {
    const code = String(item?.courseCode || "").trim();
    const course = history.remaining.find((c) => c.code === code);
    const hours = Number(item?.hours);

    if (!course) {
      throw new AdvisingError(
        400,
        "COURSE_NOT_AVAILABLE",
        `${code || "This course"} is not a remaining course for the student.`
      );
    }
    if (
      !Number.isInteger(course.recommendedSemester) ||
      course.recommendedSemester % 2 !== history.student.currentSemester % 2
    ) {
      throw new AdvisingError(
        400,
        "COURSE_NOT_IN_CURRENT_SEMESTER_PARITY",
        `${code} is not in the same odd/even semester group as the student's current semester.`
      );
    }
    if (!course.offeringSeason?.includes(season)) {
      throw new AdvisingError(
        400,
        "COURSE_NOT_OFFERED_THIS_SEASON",
        `${code} is not offered in the current ${season} season.`
      );
    }
    if (blockedCodes.has(code)) {
      throw new AdvisingError(
        409,
        "COURSE_ALREADY_REQUESTED",
        `${code} is already in another open extra-hours request for this student.`
      );
    }
    if (seen.has(code)) {
      throw new AdvisingError(400, "DUPLICATE_COURSE", `${code} was selected twice.`);
    }
    seen.add(code);

    if (!Number.isInteger(hours) || hours < 1 || hours > course.creditHours) {
      throw new AdvisingError(
        400,
        "INVALID_HOURS",
        `Hours for ${code} must be a whole number from 1 to ${course.creditHours}.`
      );
    }

    const repeated = repeatedCodes.has(code);
    const pricePerHour = repeated ? REPEATED_PRICE_PER_HOUR : NEW_PRICE_PER_HOUR;

    return {
      courseCode: code,
      courseName: course.name,
      hours,
      repeated,
      pricePerHour,
      subtotal: hours * pricePerHour,
    };
  });


  return {
    lineItems,
    requestedHours: lineItems.reduce((sum, i) => sum + i.hours, 0),
    totalCost: lineItems.reduce((sum, i) => sum + i.subtotal, 0),
  };
}

export async function createExtraHoursRequest({ studentId, items, note, advisorId }) {
  if (!advisorId || !mongoose.isValidObjectId(advisorId)) {
    throw new AdvisingError(401, "UNAUTHENTICATED", "You need to be signed in.");
  }
  if (!mongoose.isValidObjectId(studentId)) {
    throw new AdvisingError(400, "INVALID_STUDENT_ID", "Invalid student ID.");
  }

  const advisor = await User.findOne({ _id: advisorId, role: "advisor", active: true });
  if (!advisor) throw new AdvisingError(403, "ADVISOR_NOT_FOUND", "Advisor account was not found.");

  const student = await User.findOne({ _id: studentId, role: "student", studentType: "advising" })
    .select("fullName studentId assignedAdvisor advisingReason academicStanding gpa currentSemester");
  if (!student) {
    throw new AdvisingError(404, "ADVISING_STUDENT_NOT_FOUND", "Advising student was not found.");
  }

  // Only the student's assigned advisor can request extra hours
  if (!student.assignedAdvisor || String(student.assignedAdvisor) !== String(advisor._id)) {
    throw new AdvisingError(
      403,
      "NOT_ASSIGNED_ADVISOR",
      "Only the student's assigned advisor can request extra hours."
    );
  }

  // Several requests may be open at once, but a course can be in only one of them
  const others = await otherOpenExtraHoursRequests(studentId);
  const { lineItems, requestedHours, totalCost } = await buildExtraHoursLineItems({
    studentId,
    items,
    blockedCodes: others.requestedCodes,
  });

  // Probation, standard allowance, 34-hour cap and the +3 rule (requirements 59 and 83)
  const { standardAllowance, maxExtraHours, totalHoursAfter, graduatingWithinOneYear } =
    await checkExtraHoursEligibility({ student, studentId, requestedHours, otherPendingHours: others.pendingHours });

  const request = await ExtraHoursRequest.create({
    student: studentId,
    advisor: advisor._id,
    items: lineItems,
    requestedHours,
    totalCost,
    note: String(note || "").trim() || undefined,
    eligibility: {
      probation: false,
      graduatingWithinOneYear,
      standardAllowance,
      maxExtraHours,
      totalHoursAfter,
    },
  });

  // Requirement 120: the Coordinator is told a request is waiting for a decision
  await safelyNotify(() =>
    notifyActiveCoordinators({
      title: "Extra-hours request needs a decision",
      message: `${advisor.fullName} requested ${requestedHours} extra hour(s) (EGP ${totalCost}) for ${student.fullName} (${student.studentId}).`,
      type: "extraHoursRequestSubmitted",
      link: "/extra-hours-requests",
    })
  );

  return { request };
}

/*
 * The requesting advisor changes the courses, hours or note of a request that is still
 * waiting for the Coordinator. The same checks as a new request apply.
 */
export async function updateExtraHoursRequest({ requestId, advisorId, items, note }) {
  if (!advisorId || !mongoose.isValidObjectId(advisorId)) {
    throw new AdvisingError(401, "UNAUTHENTICATED", "You need to be signed in.");
  }
  if (!mongoose.isValidObjectId(requestId)) {
    throw new AdvisingError(400, "INVALID_REQUEST_ID", "Invalid request ID.");
  }

  const existing = await ExtraHoursRequest.findById(requestId).select("student advisor decision");
  if (!existing) {
    throw new AdvisingError(404, "REQUEST_NOT_FOUND", "Extra-hours request was not found.");
  }
  if (String(existing.advisor) !== String(advisorId)) {
    throw new AdvisingError(403, "NOT_REQUESTING_ADVISOR", "Only the advisor who submitted this request can edit it.");
  }
  if (existing.decision !== "pending") {
    throw new AdvisingError(409, "CANNOT_EDIT", "Only a request that is still waiting for the Coordinator can be edited.");
  }

  const studentId = existing.student;
  const student = await User.findOne({ _id: studentId, role: "student", studentType: "advising" })
    .select("fullName studentId assignedAdvisor advisingReason academicStanding gpa currentSemester");
  if (!student) {
    throw new AdvisingError(404, "ADVISING_STUDENT_NOT_FOUND", "Advising student was not found.");
  }
  if (!student.assignedAdvisor || String(student.assignedAdvisor) !== String(advisorId)) {
    throw new AdvisingError(403, "NOT_ASSIGNED_ADVISOR", "Only the student's assigned advisor can edit this request.");
  }

  // The request's own courses and hours do not count against it
  const others = await otherOpenExtraHoursRequests(studentId, existing._id);
  const { lineItems, requestedHours, totalCost } = await buildExtraHoursLineItems({
    studentId,
    items,
    blockedCodes: others.requestedCodes,
  });

  const { standardAllowance, maxExtraHours, totalHoursAfter, graduatingWithinOneYear } =
    await checkExtraHoursEligibility({ student, studentId, requestedHours, otherPendingHours: others.pendingHours });

  // Only while it is still pending, so an edit cannot land after the Coordinator decides
  const updated = await ExtraHoursRequest.findOneAndUpdate(
    { _id: existing._id, decision: "pending" },
    {
      $set: {
        items: lineItems,
        requestedHours,
        totalCost,
        note: String(note || "").trim() || undefined,
        eligibility: { probation: false, graduatingWithinOneYear, standardAllowance, maxExtraHours, totalHoursAfter },
        editedAt: new Date(),
      },
    },
    { new: true, runValidators: true }
  );
  if (!updated) {
    throw new AdvisingError(409, "CANNOT_EDIT", "This request was already decided, so it can no longer be edited.");
  }

  return { request: updated };
}

// The Coordinator may reject an extra-hours request only once the current term's advising deadline has passed
async function advisingDeadlineState(now = new Date()) {
  const term = await AcademicTerm.findOne({ termStart: { $lte: now }, termEnd: { $gte: now } })
    .sort({ termStart: -1 })
    .select("advisingDeadline")
    .lean();
  const advisingDeadline = term?.advisingDeadline ?? null;

  return { advisingDeadline, rejectionAllowed: !advisingDeadline || now > new Date(advisingDeadline) };
}

export async function listStudentExtraHoursRequests(studentId) {
  if (!mongoose.isValidObjectId(studentId)) {
    throw new AdvisingError(400, "INVALID_STUDENT_ID", "Invalid student ID.");
  }

  const requests = await ExtraHoursRequest.find({ student: studentId })
    .populate("advisor", "fullName email")
    .populate("decidedBy", "fullName email")
    .sort({ createdAt: -1 })
    .lean();

  // Requirement 95: every request carries its current status and its decision history
  return { requests: await withHistory(requests) };
}

/*
============================================================
REQUIREMENT 69
Coordinator approves or rejects a mandatory-course removal request.
Approval removes the course from the mandatory list (the list already
ignores approved requests) and from any unprocessed draft schedule.
============================================================
*/
async function removeCourseFromUnprocessedDrafts(studentId, courseCode) {
  const course = await Course.findOne({ code: courseCode }).select("_id").lean();
  if (!course) return 0;

  const processedScheduleExists = await StudentSchedule.exists({
    student: studentId,
    courses: course._id,
    status: "Processed",
  });

  if (processedScheduleExists) {
    return 0;
  }

  const schedules = await StudentSchedule.find({ student: studentId, courses: course._id });
  let updated = 0;

  for (const schedule of schedules) {
    // A processed schedule is final and must not change
    if (normalizeStatus(schedule.status) === normalizeStatus("Processed")) continue;

    const courseSlots = await Slot.find({ _id: { $in: schedule.slots }, course: course._id })
      .select("_id")
      .lean();
    const slotIds = courseSlots.map((s) => String(s._id));

    schedule.courses = schedule.courses.filter((c) => String(c) !== String(course._id));
    schedule.mandatoryCourses = (schedule.mandatoryCourses ?? []).filter(
      (c) => String(c) !== String(course._id)
    );
    schedule.slots = schedule.slots.filter((s) => !slotIds.includes(String(s)));

    if (schedule.mandatoryCourses.length === 0) {
      schedule.mandatorySelectedAt = undefined;
    }

    await schedule.save();

    // Free the seats the removed slots were holding
    if (slotIds.length) {
      await Slot.updateMany(
        { _id: { $in: slotIds }, assignedCount: { $gt: 0 } },
        { $inc: { assignedCount: -1 } }
      );
    }

    updated += 1;
  }

  return updated;
}

export async function decideMandatoryRemovalRequest({ requestId, decision, note, coordinatorId }) {
  if (!coordinatorId || !mongoose.isValidObjectId(coordinatorId)) {
    throw new AdvisingError(401, "UNAUTHENTICATED", "You need to be signed in.");
  }

  const coordinator = await User.findOne({ _id: coordinatorId, role: "coordinator", active: true });
  if (!coordinator) {
    throw new AdvisingError(403, "COORDINATOR_NOT_FOUND", "Only a coordinator can decide removal requests.");
  }

  if (!mongoose.isValidObjectId(requestId)) {
    throw new AdvisingError(400, "INVALID_REQUEST_ID", "Invalid request ID.");
  }
  if (decision !== "approved" && decision !== "rejected") {
    throw new AdvisingError(400, "INVALID_DECISION", "Decision must be approved or rejected.");
  }

  const decisionNote = String(note || "").trim();
  if (!decisionNote) {
    throw new AdvisingError(400, "NOTE_REQUIRED", "Please provide a response note.");
  }

  const existing = await MandatoryRemovalRequest.findById(requestId).select("status");
  if (!existing) {
    throw new AdvisingError(404, "REQUEST_NOT_FOUND", "Removal request was not found.");
  }
  if (existing.status !== "pending") {
    throw new AdvisingError(409, "ALREADY_DECIDED", "This request has already been decided.");
  }

  const updated = await MandatoryRemovalRequest.findOneAndUpdate(
    { _id: requestId, status: "pending" },
    { $set: { status: decision, decisionNote, decidedBy: coordinator._id, decidedAt: new Date() } },
    { new: true }
  );

  if (!updated) {
    throw new AdvisingError(409, "ALREADY_DECIDED", "This request has already been decided.");
  }

  let draftsUpdated = 0;

  if (decision === "approved") {
    try {
      draftsUpdated = await removeCourseFromUnprocessedDrafts(updated.student, updated.courseCode);
    } catch (error) {
      console.error("Failed to remove the course from draft schedules:", error.message);
    }
  }

  try {
    await notifyUser(updated.advisor, {
      title: decision === "approved" ? "Course removal approved" : "Course removal rejected",
      message: `Your request to remove ${updated.courseCode} from the mandatory courses was ${decision}. Coordinator note: ${decisionNote}`,
      type: "advising",
      link: `/students/${updated.student}/advising`,
    });
  } catch (error) {
    console.error("Failed to send removal decision notification:", error.message);
  }

  return { request: updated, draftsUpdated };
}

/*REQUIREMENTS 84, 85, 86
Coordinator views, searches and filters all extra-hours requests.
============================================================
*/
const EXTRA_HOURS_DECISIONS = ["pending", "approved", "rejected", "withdrawn"];
const SETTLEMENT_OPTIONS = ["payNow", "nextInstallment"];

export async function listExtraHoursRequestsForCoordinator({ query, filters = {} }) {
  const match = {};

  // Requirement 85: search by student ID (the business ID, e.g. 64-12345)
  const q = String(query || "").trim();
  if (q) {
    const students = await User.find({
      role: "student",
      studentId: { $regex: escapeRegex(q), $options: "i" },
    })
      .select("_id")
      .lean();
    match.student = { $in: students.map((s) => s._id) };
  }

  // Requirement 86: filters
  if (filters.advisorId) {
    if (!mongoose.isValidObjectId(filters.advisorId)) {
      throw new AdvisingError(400, "INVALID_ADVISOR_FILTER", "Invalid advisor filter.");
    }
    match.advisor = filters.advisorId;
  }

  if (filters.decision) {
    if (!EXTRA_HOURS_DECISIONS.includes(filters.decision)) {
      throw new AdvisingError(400, "INVALID_DECISION_FILTER", "Invalid decision filter.");
    }
    match.decision = filters.decision;
  }

  if (filters.settlementOption) {
    if (filters.settlementOption === "none") {
      match.settlementOption = null; // no option chosen yet
    } else if (SETTLEMENT_OPTIONS.includes(filters.settlementOption)) {
      match.settlementOption = filters.settlementOption;
    } else {
      throw new AdvisingError(400, "INVALID_SETTLEMENT_OPTION", "Invalid settlement option filter.");
    }
  }

  if (filters.settlementStatus) {
    match.settlementStatus = filters.settlementStatus;
  }

  // Requirement 84: every request with its details
  const requests = await ExtraHoursRequest.find(match)
    .populate("student", "fullName studentId email major currentSemester")
    .populate("advisor", "fullName email")
    .populate("decidedBy", "fullName email")
    .sort({ createdAt: -1 })
    .lean();

  // The decision form disables Reject until the advising deadline has passed
  const { advisingDeadline, rejectionAllowed } = await advisingDeadlineState();

  return { requests: await withHistory(requests), advisingDeadline, rejectionAllowed };
}
/*
============================================================
REQUIREMENT 87
Coordinator approves or rejects an extra-hours request with a response note.
============================================================
*/
export async function decideExtraHoursRequest({ requestId, decision, note, coordinatorId }) {
  if (!coordinatorId || !mongoose.isValidObjectId(coordinatorId)) {
    throw new AdvisingError(401, "UNAUTHENTICATED", "You need to be signed in.");
  }

  const coordinator = await User.findOne({ _id: coordinatorId, role: "coordinator", active: true });
  if (!coordinator) {
    throw new AdvisingError(403, "COORDINATOR_NOT_FOUND", "Only a coordinator can decide extra-hours requests.");
  }

  if (!mongoose.isValidObjectId(requestId)) {
    throw new AdvisingError(400, "INVALID_REQUEST_ID", "Invalid request ID.");
  }
  if (decision !== "approved" && decision !== "rejected") {
    throw new AdvisingError(400, "INVALID_DECISION", "Decision must be approved or rejected.");
  }

  const decisionNote = String(note || "").trim();
  if (!decisionNote) {
    throw new AdvisingError(400, "NOTE_REQUIRED", "Please provide a response note.");
  }

  const request = await ExtraHoursRequest.findById(requestId);
  if (!request) {
    throw new AdvisingError(404, "REQUEST_NOT_FOUND", "Extra-hours request was not found.");
  }
  if (request.decision !== "pending") {
    throw new AdvisingError(409, "ALREADY_DECIDED", "This request has already been decided.");
  }

  if (decision === "rejected") {
    const { advisingDeadline, rejectionAllowed } = await advisingDeadlineState();
    if (!rejectionAllowed) {
      const when = new Date(advisingDeadline).toLocaleDateString("en-GB", {
        day: "numeric",
        month: "long",
        year: "numeric",
        timeZone: "Africa/Cairo",
      });
      throw new AdvisingError(
        409,
        "REJECT_BEFORE_DEADLINE",
        `Extra-hours requests can only be rejected after the advising deadline (${when}).`
      );
    }
  }

  // Approval confirms the eligibility rules (req 87); the confirmed values are kept on the request
  let eligibility = null;
  if (decision === "approved") {
    const student = await User.findOne({ _id: request.student, role: "student" })
      .select("advisingReason academicStanding gpa currentSemester");
    const checked = await checkExtraHoursEligibility({
      student,
      studentId: request.student,
      requestedHours: request.requestedHours,
    });
    eligibility = { probation: false, ...checked };

    const recomputedCost = request.items.reduce((sum, i) => sum + i.hours * i.pricePerHour, 0);
    if (recomputedCost !== request.totalCost) {
      throw new AdvisingError(409, "COST_MISMATCH", "The itemized cost does not match the request total.");
    }
  }

  // Update only if it is still pending, so two coordinators cannot both decide it
  const updated = await ExtraHoursRequest.findOneAndUpdate(
    { _id: requestId, decision: "pending" },
    {
      $set: {
        decision,
        decisionNote,
        decidedBy: coordinator._id,
        decidedAt: new Date(),
        // Approved requests wait for the student to choose how to settle (req 90).
        // Approval alone does NOT activate the hours or add courses to the schedule.
        settlementStatus: decision === "approved" ? "awaitingPaymentChoice" : "notAvailable",
        ...(eligibility ? { eligibility } : {}),
      },
    },
    { new: true }
  );

  if (!updated) {
    throw new AdvisingError(409, "ALREADY_DECIDED", "This request has already been decided.");
  }

  // Notify the student and the requesting advisor (decision email/notification failures must not undo it)
  try {
    const approved = decision === "approved";

    await notifyUser(updated.student, {
      title: approved ? "Extra hours approved" : "Extra hours rejected",
      message: approved
        ? `Your request for ${updated.requestedHours} extra hour(s) was approved. Choose how to settle it. Coordinator note: ${decisionNote}`
        : `Your request for ${updated.requestedHours} extra hour(s) was rejected. Coordinator note: ${decisionNote}`,
      type: "advising",
      link: approved ? "/my/extra-hours" : "/",
    });

    await notifyUser(updated.advisor, {
      title: approved ? "Extra-hours request approved" : "Extra-hours request rejected",
      message: `Your extra-hours request for ${updated.requestedHours} hour(s) was ${decision}. Coordinator note: ${decisionNote}`,
      type: "advising",
      link: "/advising",
    });
  } catch (error) {
    console.error("Failed to send extra-hours decision notification:", error.message);
  }

  return { request: updated, eligibility };
}
/*
============================================================
REQUIREMENTS 88 AND 95
Advising student views their extra-hours requests and decision/settlement status.
============================================================
*/
export async function listMyExtraHoursRequests(userId) {
  if (!userId || !mongoose.isValidObjectId(userId)) {
    throw new AdvisingError(401, "UNAUTHENTICATED", "You need to be signed in.");
  }

  const student = await User.findOne({ _id: userId, role: "student", studentType: "advising" })
    .select("_id");
  if (!student) {
    throw new AdvisingError(404, "ADVISING_STUDENT_NOT_FOUND", "Advising student was not found.");
  }

  const stored = await ExtraHoursRequest.find({ student: student._id })
    .select(
      "items requestedHours totalCost note decision decisionNote decidedBy decidedAt withdrawnAt advisor settlementOption settlementStatus paidAt paymentMethod activation deferredConfirmation createdAt gatewayAttempt previousGatewayAttempts settledCapture"
    )
    .populate("decidedBy", "fullName email")
    .populate("advisor", "fullName email")
    .sort({ createdAt: -1 })
    .lean();

  const requests = [];
  for (const request of stored) {
    const retryEligible = await extraHoursGatewayRetryEligible(request);
    requests.push({
      _id: request._id,
      items: request.items,
      requestedHours: request.requestedHours,
      totalCost: request.totalCost,
      decision: request.decision,
      decisionNote: request.decisionNote,
      decidedBy: request.decidedBy,
      decidedAt: request.decidedAt,
      withdrawnAt: request.withdrawnAt,
      settlementOption: request.settlementOption,
      settlementStatus: request.settlementStatus,
      paidAt: request.paidAt,
      paymentMethod: request.paymentMethod,
      activation: request.activation,
      deferredConfirmation: request.deferredConfirmation,
      createdAt: request.createdAt,
      advisor: request.advisor,
      note: request.note,
      retryEligible,
    });
  }

  // Requirement 95: every request carries its current status and its decision history
  return { requests: await withHistory(requests) };
}
/*
============================================================
REQUIREMENT 96
Advisor withdraws an extra-hours request before Coordinator approval.
============================================================
*/
export async function withdrawExtraHoursRequest({ requestId, advisorId }) {
  if (!advisorId || !mongoose.isValidObjectId(advisorId)) {
    throw new AdvisingError(401, "UNAUTHENTICATED", "You need to be signed in.");
  }
  if (!mongoose.isValidObjectId(requestId)) {
    throw new AdvisingError(400, "INVALID_REQUEST_ID", "Invalid request ID.");
  }

  const existing = await ExtraHoursRequest.findById(requestId).select("advisor decision");
  if (!existing) {
    throw new AdvisingError(404, "REQUEST_NOT_FOUND", "Extra-hours request was not found.");
  }
  if (String(existing.advisor) !== String(advisorId)) {
    throw new AdvisingError(403, "NOT_REQUESTING_ADVISOR", "Only the advisor who submitted this request can withdraw it.");
  }
  if (existing.decision !== "pending") {
    throw new AdvisingError(
      409,
      "CANNOT_WITHDRAW",
      "Only a request that is still waiting for the Coordinator can be withdrawn. Approved requests use the cancellation or refund flow."
    );
  }

  // Only update if it is still pending, so it cannot be withdrawn after the Coordinator decides
  const updated = await ExtraHoursRequest.findOneAndUpdate(
    { _id: requestId, decision: "pending" },
    { $set: { decision: "withdrawn", withdrawnAt: new Date(), withdrawnBy: advisorId } },
    { new: true }
  );
  if (!updated) {
    throw new AdvisingError(409, "CANNOT_WITHDRAW", "This request was already decided, so it can no longer be withdrawn.");
  }

  return { request: updated };
}
/*
============================================================
M1 – REQUIREMENT 59
Advising reason, credit-hour allowance, schedule status and
bachelor-project eligibility.
============================================================
*/

const ADVISING_REASON_LABELS = {
  probation: "Probation",
  failedCourses: "More than two failed courses in a season",
  unattendedCourses: "Unattended courses",
  undeclaredMajor: "Undeclared CS or DMET major",
  transfer: "Transfer from another major or university",
};

// GUC scale: 0.7 is the best grade, so a HIGHER GPA is worse
export const PROBATION_GPA = 3.7;

// English courses are identified by their code prefix (AS, SM, CPS, RPW)
const ENGLISH_COURSE = /^(AS|SM|CPS|RPW)\s/;

/*
 * Standard allowance: 34 hours for semesters 3-4, 30 for 5-6, 28 for 7 and
 * 24 from 8 onward. The sheet gives no figure for semesters 1-2, so they get
 * the semester 3-4 allowance. Probation students get 25% fewer hours, rounded
 * up, and cannot receive an increase.
 */
// Probation: GPA 3.70 or above, or already recorded as on probation. The same
// rule the extra-hours flow (Requirements 83 and 91-92) uses.
export function isOnProbation(student) {
  if (!student) return false;
  if (student.advisingReason === "probation" || student.academicStanding === "Probation") return true;
  return typeof student.gpa === "number" && student.gpa >= PROBATION_GPA;
}

export function calculateCreditHourAllowance(student) {
  const semester = student.currentSemester || 1;
  const standardHours = semester <= 4 ? 34 : semester <= 6 ? 30 : semester === 7 ? 28 : 24;
  const onProbation = isOnProbation(student);
  const allowedHours = onProbation ? Math.ceil(standardHours * 0.75) : standardHours;

  return {
    standardHours,
    onProbation,
    reductionHours: standardHours - allowedHours,
    allowedHours,
    canRequestIncrease: !onProbation,
  };
}

/*
 * Eligible when every course from semesters 1-6 and every English course
 * (including RPW) is passed. Up to two FAILED courses from semesters 1-6 are
 * tolerated as long as all English courses are complete; any other missing
 * course (unattended, never taken or still in progress) blocks eligibility.
 */
export async function calculateBachelorEligibility(student) {
  const records = await AcademicRecord.find({ student: student._id })
    .select("courseCode status")
    .lean();

  const passedCodes = new Set(records.filter((r) => r.status === "passed").map((r) => r.courseCode));
  const failedCodes = new Set(records.filter((r) => r.status === "failed").map((r) => r.courseCode));

  const courses = await Course.find({ courseType: { $ne: "elective" }, active: { $ne: false } })
    .select("code name curriculum major recommendedSemester")
    .lean();
  const majorCourses = courses.filter((c) => belongsToMajor(c, student.major));

  const missing = (filter) =>
    majorCourses
      .filter((c) => filter(c) && !passedCodes.has(c.code))
      .map((c) => ({ code: c.code, name: c.name }));

  const missingEnglish = missing((c) => ENGLISH_COURSE.test(c.code));
  const missingCore = missing(
    (c) => !ENGLISH_COURSE.test(c.code) && (semesterForMajor(c, student.major) || 99) <= 6
  );
  const failedCourses = missingCore.filter((c) => failedCodes.has(c.code));
  const otherMissing = missingCore.filter((c) => !failedCodes.has(c.code));

  const reasons = [];
  if (missingEnglish.length) {
    reasons.push(`English courses not complete: ${missingEnglish.map((c) => c.code).join(", ")}`);
  }
  if (otherMissing.length) {
    reasons.push(
      `Semester 1-6 courses not complete: ${otherMissing.map((c) => c.code).join(", ")}`
    );
  }
  if (failedCourses.length > 2) {
    reasons.push(
      `More than two failed semester 1-6 courses: ${failedCourses.map((c) => c.code).join(", ")}`
    );
  }

  return {
    eligible: reasons.length === 0,
    reasons,
    failedCourses,
    missingEnglish,
    otherMissing,
  };
}

export async function getAdvisingOverview(studentId) {
  const student = await loadAdvisingStudent(studentId);

  const schedule = await StudentSchedule.findOne({ student: student._id, studentType: "advising" })
    .sort({ updatedAt: -1 })
    .lean();
  const { workflowStatus, blockingStep, lastUpdateTime } = calculateWorkflow(student, schedule);

  return {
    student: studentSummary(student),
    advisingReason: {
      code: student.advisingReason || null,
      label: ADVISING_REASON_LABELS[student.advisingReason] || "Not recorded",
    },
    creditHourAllowance: calculateCreditHourAllowance(student),
    scheduleStatus: { status: workflowStatus, blockingStep, lastUpdateTime },
    bachelorProject: await calculateBachelorEligibility(student),
  };
}

/*
============================================================
REQUIREMENT 90
Advising student chooses to pay an approved extra-hours request now
or add its amount to the next installment.

Saving the choice does not charge a wallet, call a gateway, create a
deferred charge or financial record, or change the schedule.
============================================================
*/
export async function chooseExtraHoursSettlement({ userId, requestId, option, amountSupplied }) {
  if (!userId || !mongoose.isValidObjectId(userId)) {
    throw new AdvisingError(401, "UNAUTHENTICATED", "You need to be signed in.");
  }

  const student = await User.findOne({
    _id: userId,
    role: "student",
    studentType: "advising",
    active: true,
  }).select("_id");
  if (!student) {
    throw new AdvisingError(
      403,
      "ADVISING_STUDENT_ONLY",
      "Only an advising student can choose how to settle an extra-hours request."
    );
  }

  if (!mongoose.isValidObjectId(requestId)) {
    throw new AdvisingError(400, "INVALID_REQUEST_ID", "Invalid request ID.");
  }
  if (!SETTLEMENT_OPTIONS.includes(option)) {
    throw new AdvisingError(
      400,
      "INVALID_SETTLEMENT_OPTION",
      "Choose pay now or the next installment."
    );
  }
  if (amountSupplied) {
    throw new AdvisingError(
      400,
      "AMOUNT_NOT_ACCEPTED",
      "The approved amount is fixed. Do not send an amount."
    );
  }

  const request = await ExtraHoursRequest.findById(requestId);
  if (!request || String(request.student) !== String(student._id)) {
    throw new AdvisingError(404, "REQUEST_NOT_FOUND", "Extra-hours request was not found.");
  }

  if (request.settlementOption) {
    throw new AdvisingError(
      409,
      "CHOICE_ALREADY_CONFIRMED",
      "A settlement choice was already confirmed for this request."
    );
  }
  if (request.decision !== "approved" || request.settlementStatus !== "awaitingPaymentChoice") {
    throw new AdvisingError(
      409,
      "CHOICE_NOT_AVAILABLE",
      "This request is not waiting for a payment choice."
    );
  }

  const recomputedCost = request.items.reduce((sum, item) => sum + item.hours * item.pricePerHour, 0);
  if (recomputedCost !== request.totalCost) {
    throw new AdvisingError(
      409,
      "COST_MISMATCH",
      "The itemized cost does not match the approved total."
    );
  }

  // Match every precondition in one update so a second choice cannot overwrite the first.
  const updated = await ExtraHoursRequest.findOneAndUpdate(
    {
      _id: requestId,
      student: student._id,
      decision: "approved",
      settlementStatus: "awaitingPaymentChoice",
      settlementOption: null,
    },
    {
      $set: {
        settlementOption: option,
        settlementStatus: "choiceConfirmed",
      },
    },
    { returnDocument: "after" }
  );

  if (!updated) {
    throw new AdvisingError(
      409,
      "CHOICE_ALREADY_CONFIRMED",
      "A settlement choice was already confirmed for this request."
    );
  }

  return { request: updated };
}

