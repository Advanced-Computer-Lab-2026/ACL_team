
import mongoose from "mongoose";
import User from "../models/User.js";
import AcademicTerm from "../models/AcademicTerm.js";
import SchedulingPreference from "../models/SchedulingPreference.js";

export class SchedulingPreferenceError extends Error {
  constructor(status, code, message) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

const ALLOWED_PREFERENCES = [
  "preferredDays",
  "avoidedDays",
  "desiredDaysOff",
  "preferredTimeRanges",
  "avoidedTimeRanges",
  "preferredGroups",
];

function validateId(id, code, message) {
  if (!mongoose.isValidObjectId(id)) {
    throw new SchedulingPreferenceError(400, code, message);
  }
}

async function findAdvisingStudent(studentId) {
  const student = await User.findOne({
    _id: studentId,
    role: "student",
    studentType: "advising",
  }).select("_id fullName studentId assignedAdvisor");

  if (!student) {
    throw new SchedulingPreferenceError(
      404,
      "ADVISING_STUDENT_NOT_FOUND",
      "Advising student was not found."
    );
  }

  return student;
}

async function findTerm(termId) {
  const term = await AcademicTerm.findById(termId);

  if (!term) {
    throw new SchedulingPreferenceError(
      404,
      "TERM_NOT_FOUND",
      "Academic term was not found."
    );
  }

  return term;
}

function ensureBeforeDeadline(term) {
  // Submission is closed at the deadline itself.
  if (new Date() >= term.advisingDeadline) {
    throw new SchedulingPreferenceError(
      403,
      "ADVISING_DEADLINE_PASSED",
      "The advising deadline has passed. Preferences can no longer be submitted or updated."
    );
  }
}

export async function getMyPreferences(studentId, termId) {
  validateId(studentId, "INVALID_USER_ID", "Invalid user ID.");
  validateId(termId, "INVALID_TERM_ID", "Invalid term ID.");

  await findAdvisingStudent(studentId);
  const term = await findTerm(termId);

  const preferences = await SchedulingPreference.findOne({
    student: studentId,
    term: termId,
  }).lean();

  return {
    term: {
      id: term._id,
      academicYear: term.academicYear,
      season: term.season,
      advisingDeadline: term.advisingDeadline,
    },
    submitted: Boolean(preferences),
    preferences,
  };
}

export async function saveMyPreferences({
  studentId,
  termId,
  body,
}) {
  validateId(studentId, "INVALID_USER_ID", "Invalid user ID.");
  validateId(termId, "INVALID_TERM_ID", "Invalid term ID.");

  await findAdvisingStudent(studentId);
  const term = await findTerm(termId);

  ensureBeforeDeadline(term);

  if (!body || typeof body !== "object" || Array.isArray(body)) {
    throw new SchedulingPreferenceError(
      400,
      "INVALID_PREFERENCES",
      "Provide a valid preferences object."
    );
  }

  const allowedFields = [
    ...ALLOWED_PREFERENCES,
    "priorityOrder",
    "note",
  ];

  const unexpectedFields = Object.keys(body).filter(
    (key) => !allowedFields.includes(key)
  );

  if (unexpectedFields.length) {
    throw new SchedulingPreferenceError(
      400,
      "INVALID_PREFERENCES",
      `Unexpected preference field: ${unexpectedFields[0]}`
    );
  }

  const {
    preferredDays = [],
    avoidedDays = [],
    desiredDaysOff = [],
    preferredTimeRanges = [],
    avoidedTimeRanges = [],
    preferredGroups = [],
    priorityOrder = [],
    note = "",
  } = body;

  if (
    !Array.isArray(priorityOrder) ||
    priorityOrder.some(
      (item) => !ALLOWED_PREFERENCES.includes(item)
    ) ||
    new Set(priorityOrder).size !== priorityOrder.length
  ) {
    throw new SchedulingPreferenceError(
      400,
      "INVALID_PRIORITY_ORDER",
      "Priority order must contain unique, valid preference types."
    );
  }

  if (typeof note !== "string" || note.length > 1000) {
    throw new SchedulingPreferenceError(
      400,
      "INVALID_NOTE",
      "The note must be text with at most 1000 characters."
    );
  }

  const saved = await SchedulingPreference.findOneAndUpdate(
    { student: studentId, term: termId },
    {
      $set: {
        preferredDays,
        avoidedDays,
        desiredDaysOff,
        preferredTimeRanges,
        avoidedTimeRanges,
        preferredGroups,
        priorityOrder,
        note,
      },
    },
    {
      new: true,
      upsert: true,
      runValidators: true,
      setDefaultsOnInsert: true,
    }
  );

  return saved;
}

export async function getStudentPreferences({
  viewer,
  studentId,
  termId,
}) {
  validateId(studentId, "INVALID_STUDENT_ID", "Invalid student ID.");
  validateId(termId, "INVALID_TERM_ID", "Invalid term ID.");

  const student = await findAdvisingStudent(studentId);

  // Coordinators may view any advising student's preferences.
  // Advisors may view only students currently assigned to them.
  if (viewer.role === "advisor") {
    if (
      !student.assignedAdvisor ||
      student.assignedAdvisor.toString() !==
        viewer._id.toString()
    ) {
      throw new SchedulingPreferenceError(
        403,
        "FORBIDDEN",
        "You can only view preferences for students assigned to you."
      );
    }
  } else if (viewer.role !== "coordinator") {
    throw new SchedulingPreferenceError(
      403,
      "FORBIDDEN",
      "Only an advisor or coordinator can view these preferences."
    );
  }

  const term = await findTerm(termId);

  const preferences = await SchedulingPreference.findOne({
    student: studentId,
    term: termId,
  }).lean();

  return {
    student: {
      id: student._id,
      fullName: student.fullName,
      studentId: student.studentId,
    },
    term: {
      id: term._id,
      academicYear: term.academicYear,
      season: term.season,
    },
    submitted: Boolean(preferences),
    preferences: preferences
      ? {
          _id: preferences._id,
          preferredDays: preferences.preferredDays,
          avoidedDays: preferences.avoidedDays,
          desiredDaysOff: preferences.desiredDaysOff,
          preferredTimeRanges: preferences.preferredTimeRanges,
          avoidedTimeRanges: preferences.avoidedTimeRanges,
          preferredGroups: preferences.preferredGroups,
          priorityOrder: preferences.priorityOrder,
          note: preferences.note,
          lastUpdatedAt: preferences.updatedAt,
          updatedAt: preferences.updatedAt,
        }
      : null,
  };
}

