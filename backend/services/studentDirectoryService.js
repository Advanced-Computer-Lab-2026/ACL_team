import mongoose from "mongoose";

import AcademicTerm from "../models/AcademicTerm.js";
import StudentSchedule from "../models/StudentSchedule.js";
import User from "../models/User.js";

export class StudentDirectoryError extends Error {
  constructor(status, code, message) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

function cleanText(value) {
  return typeof value === "string" ? value.trim() : "";
}

function escapeRegex(value) {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function getSemester(value) {
  const text = cleanText(value);

  if (!text) {
    return null;
  }

  const semester = Number(text);

  if (!Number.isInteger(semester) || semester < 1 || semester > 10) {
    throw new StudentDirectoryError(
      400,
      "INVALID_SEMESTER",
      "Current semester must be a whole number from 1 to 10."
    );
  }

  return semester;
}

function getAccountStatus(active) {
  return active ? "active" : "inactive";
}

function advisorPayload(advisor) {
  if (!advisor) {
    return null;
  }

  return {
    id: String(advisor._id),
    fullName: advisor.fullName,
    email: advisor.email,
  };
}

function getWorkflowData(student, schedule) {
  if (schedule) {
    return {
      workflowStatus: schedule.status,
      blockingStep: schedule.blockingStep || null,
      lastUpdateTime: schedule.updatedAt || null,
    };
  }

  // Advising students without a schedule are explicitly "Not Started".
  if (student.studentType === "advising") {
    return {
      workflowStatus: "Not Started",
      blockingStep: null,
      lastUpdateTime: null,
    };
  }

  // The current seed contains a normal student who has not yet been
  // assigned to a standard schedule group.
  return {
    workflowStatus: "Not Assigned",
    blockingStep: null,
    lastUpdateTime: null,
  };
}

function studentSummary(student, schedule) {
  const workflow = getWorkflowData(student, schedule);

  return {
    id: String(student._id),
    fullName: student.fullName,
    email: student.email,
    studentId: student.studentId,
    studentType: student.studentType,
    major: student.major,
    currentSemester: student.currentSemester,
    ...(student.studentType === "advising"
    ? { academicStanding: student.academicStanding || null }
    : {}),
    
    assignedAdvisor: advisorPayload(student.assignedAdvisor),
    accountStatus: getAccountStatus(student.active),
    ...workflow,
  };
}

function matchesFilters(student, filters) {
  if (filters.studentType && student.studentType !== filters.studentType) {
    return false;
  }

  if (filters.major && student.major !== filters.major) {
    return false;
  }

  if (
    filters.currentSemester &&
    student.currentSemester !== filters.currentSemester
  ) {
    return false;
  }

  if (filters.academicStanding) {
  // Academic standing only applies to advising students.
  if (student.studentType !== "advising") {
    return false;
  }

  if (student.academicStanding !== filters.academicStanding) {
    return false;
  }
}

  if (
    filters.workflowStatus &&
    student.workflowStatus !== filters.workflowStatus
  ) {
    return false;
  }

  if (
    filters.blockingStep &&
    student.blockingStep !== filters.blockingStep
  ) {
    return false;
  }

  if (
    filters.accountStatus &&
    student.accountStatus !== filters.accountStatus
  ) {
    return false;
  }

  if (filters.advisorId === "unassigned" && student.assignedAdvisor) {
    return false;
  }

  if (
    filters.advisorId &&
    filters.advisorId !== "unassigned" &&
    student.assignedAdvisor?.id !== filters.advisorId
  ) {
    return false;
  }

  return true;
}

async function findCurrentTerm(now = new Date()) {
  return AcademicTerm.findOne({
    termStart: { $lte: now },
    termEnd: { $gte: now },
  })
    .sort({ termStart: -1 })
    .select("academicYear season")
    .lean();
}

async function findSchedulesByStudent(studentIds, termId) {
  if (!termId || studentIds.length === 0) {
    return new Map();
  }

  const schedules = await StudentSchedule.find({
    student: { $in: studentIds },
    term: termId,
  })
    .select("student status blockingStep updatedAt")
    .lean();

  return new Map(
    schedules.map((schedule) => [String(schedule.student), schedule])
  );
}

function termPayload(term) {
  if (!term) {
    return null;
  }

  return {
    academicYear: term.academicYear,
    season: term.season,
    label: `${term.season} ${term.academicYear}`,
  };
}

export async function getDirectoryStudents(query = {}, now = new Date()) {
  const search = cleanText(query.q);

  const filters = {
    studentType: cleanText(query.studentType),
    advisorId: cleanText(query.advisorId),
    major: cleanText(query.major),
    currentSemester: getSemester(query.currentSemester),
    academicStanding: cleanText(query.academicStanding),
    workflowStatus: cleanText(query.workflowStatus),
    blockingStep: cleanText(query.blockingStep),
    accountStatus: cleanText(query.accountStatus),
  };

  if (
    filters.accountStatus &&
    !["active", "inactive"].includes(filters.accountStatus)
  ) {
    throw new StudentDirectoryError(
      400,
      "INVALID_ACCOUNT_STATUS",
      "Account status must be active or inactive."
    );
  }

  const userQuery = { role: "student" };

  if (search) {
    const searchPattern = new RegExp(escapeRegex(search), "i");

    userQuery.$or = [
      { studentId: searchPattern },
      { fullName: searchPattern },
      { email: searchPattern },
    ];
  }

  const students = await User.find(userQuery)
    .select(
      "fullName email studentId studentType major currentSemester academicStanding active assignedAdvisor"
    )
    .populate({
      path: "assignedAdvisor",
      select: "fullName email",
    })
    .sort({ fullName: 1 })
    .lean();

  const term = await findCurrentTerm(now);

  const scheduleByStudent = await findSchedulesByStudent(
    students.map((student) => student._id),
    term?._id
  );

  const directoryStudents = students
    .map((student) =>
      studentSummary(student, scheduleByStudent.get(String(student._id)))
    )
    .filter((student) => matchesFilters(student, filters));

  return {
    term: termPayload(term),
    total: directoryStudents.length,
    students: directoryStudents,
  };
}

// viewer (optional): an advisor may open any advising student, including one assigned to another advisor (Req 50 and 53),
// but a normal student is not part of the advising system, so to an advisor that student does not exist
export async function getStudentDirectoryDetails(studentId, now = new Date(), viewer = null) {
  const cleanStudentId = cleanText(studentId);

  if (!cleanStudentId) {
    throw new StudentDirectoryError(
      400,
      "INVALID_STUDENT_ID",
      "A student ID is required."
    );
  }

  const student = await User.findOne({
    role: "student",
    studentId: cleanStudentId,
  })
    .select(
      "fullName email studentId studentType faculty major currentSemester studyGroup gpa academicStanding enrollmentStatus active assignedAdvisor advisorHistory"
    )
    .populate({
      path: "assignedAdvisor",
      select: "fullName email",
    })
    .populate({
      path: "advisorHistory.advisor",
      select: "fullName email",
    })
    .populate({
      path: "advisorHistory.assignedBy",
      select: "fullName email",
    })
    .lean();

  if (!student) {
    throw new StudentDirectoryError(
      404,
      "STUDENT_NOT_FOUND",
      `No student with ID ${cleanStudentId} was found.`
    );
  }

  if (viewer?.role === "advisor" && student.studentType !== "advising") {
    throw new StudentDirectoryError(404, "STUDENT_NOT_FOUND", `No student with ID ${cleanStudentId} was found.`);
  }

  const term = await findCurrentTerm(now);

  const schedule = term
    ? await StudentSchedule.findOne({
        student: student._id,
        term: term._id,
      })
        .select("status blockingStep updatedAt")
        .lean()
    : null;

  return {
    term: termPayload(term),
    student: {
      ...studentSummary(student, schedule),
      faculty: student.faculty || null,
      studyGroup: student.studyGroup || null,
      gpa: student.gpa ?? null,
      enrollmentStatus: student.enrollmentStatus || null,
      advisorHistory: (student.advisorHistory || []).map((entry) => ({
        advisor: advisorPayload(entry.advisor),
        assignedBy: advisorPayload(entry.assignedBy),
        assignedAt: entry.assignedAt || null,
        unassignedAt: entry.unassignedAt || null,
      })),
    },
  };
}

export async function updateAccountStatus({ userId, active }) {
  if (!mongoose.isValidObjectId(userId)) {
    throw new StudentDirectoryError(
      400,
      "INVALID_USER_ID",
      "The user ID is not valid."
    );
  }

  if (typeof active !== "boolean") {
    throw new StudentDirectoryError(
      400,
      "INVALID_ACCOUNT_STATUS",
      "active must be true or false."
    );
  }

  const user = await User.findByIdAndUpdate(
    userId,
    { $set: { active } },
    {
      new: true,
      runValidators: true,
    }
  )
    .select("fullName email role active")
    .lean();

  if (!user) {
    throw new StudentDirectoryError(
      404,
      "USER_NOT_FOUND",
      "The user account was not found."
    );
  }

  return {
    id: String(user._id),
    fullName: user.fullName,
    email: user.email,
    role: user.role,
    active: user.active,
    accountStatus: getAccountStatus(user.active),
  };
}