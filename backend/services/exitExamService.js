import mongoose from "mongoose";

import AcademicRecord from "../models/AcademicRecord.js";
import Course from "../models/Course.js";
import ExitExamRequest from "../models/ExitExamRequest.js";
import User from "../models/User.js";
import { getStudentAcademicHistory } from "./advisingService.js";
import { notifyRole, notifyStudent } from "./notificationService.js";

/*
| Member 7 - Exit exams
|
|   108  the student's assigned Advisor requests an exit exam for a student who has
|        exactly one remaining failed course that cannot be repeated before
|        graduation, and explains why it cannot be placed in the next terms
|   109  the Coordinator approves or rejects it with a response note. Approval lets
|        the course be represented by an exit exam in the graduation plan;
|        rejection means the Advisor must place it in a valid term.
|   115  the advising student views the status and the Coordinator's response
|
| Agreed rules: only the assigned Advisor may request; the system checks that the
| student has exactly one remaining failed course (the Advisor gives the reason);
| one Pending or Approved request per student; the Coordinator's note is required.
*/

export class ExitExamError extends Error {
  constructor(status, code, message) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

const TEXT_MAX = 1000;
const idOf = (value) => (value == null ? null : String(value._id ?? value));

function escapeRegex(text) {
  return String(text).replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

const POPULATE_REQUEST = [
  { path: "student", select: "fullName email studentId major" },
  { path: "advisor", select: "fullName email" },
  { path: "decidedBy", select: "fullName email" },
  { path: "course", select: "code name creditHours offeringSeason" },
];

const personView = (user) => (user ? { id: idOf(user), fullName: user.fullName, email: user.email } : null);

function requestView(request, { forStudent = false } = {}) {
  return {
    id: idOf(request),
    status: request.status,
    course: request.course
      ? { code: request.course.code, name: request.course.name, creditHours: request.course.creditHours, offeringSeason: request.course.offeringSeason ?? [] }
      : { code: request.courseCode, name: "", creditHours: null, offeringSeason: [] },
    reason: request.reason,
    submittedAt: request.submittedAt,
    decidedAt: request.decidedAt ?? null,
    responseNote: request.responseNote ?? "",
    decidedBy: personView(request.decidedBy),
    advisor: personView(request.advisor),
    student:
      forStudent || !request.student
        ? undefined
        : { id: idOf(request.student), fullName: request.student.fullName, studentId: request.student.studentId, email: request.student.email, major: request.student.major },
  };
}

async function loadAdvisingStudent(studentId) {
  if (!mongoose.isValidObjectId(studentId)) {
    throw new ExitExamError(400, "INVALID_STUDENT_ID", "Invalid student ID.");
  }

  const student = await User.findOne({ _id: studentId, role: "student", studentType: "advising" })
    .select("fullName studentId assignedAdvisor")
    .lean();

  if (!student) {
    throw new ExitExamError(404, "ADVISING_STUDENT_NOT_FOUND", "Advising student was not found.");
  }

  return student;
}

const SESSION_ORDER = ["Winter", "Spring", "Summer", "First Makeup", "Second Makeup"];
const attemptOrder = (record) =>
  (parseInt(String(record.academicYear).split("/")[0], 10) || 0) * 10 + SESSION_ORDER.indexOf(record.season);

/*
| Requirement 108: the student's remaining courses whose latest attempt was
| failed. Counted straight from the academic records, so a failed course still
| counts as failed after an approved mandatory-course removal (Reqs 64-69):
| the removal changes what is mandatory this term, not whether the course was
| passed. `history` is the result of getStudentAcademicHistory; its remaining
| list already leaves out passed and in-progress courses (and electives).
*/
export async function findRemainingFailedCourses(studentId, history) {
  const remainingByCode = new Map((history.remaining ?? []).map((c) => [c.code, c]));
  if (remainingByCode.size === 0) return [];

  const records = await AcademicRecord.find({ student: studentId, courseCode: { $in: [...remainingByCode.keys()] } })
    .select("courseCode academicYear season status grade")
    .lean();

  const lastFailedByCode = new Map();
  for (const record of records.filter((r) => r.status === "failed")) {
    const previous = lastFailedByCode.get(record.courseCode);
    if (!previous || attemptOrder(record) >= attemptOrder(previous)) lastFailedByCode.set(record.courseCode, record);
  }

  return [...lastFailedByCode.values()]
    .map((record) => {
      const course = remainingByCode.get(record.courseCode);
      return {
        code: course.code,
        name: course.name,
        creditHours: course.creditHours,
        offeringSeason: course.offeringSeason ?? [],
        lastGrade: record.grade || "F",
        lastSession: `${record.season} ${record.academicYear}`,
      };
    })
    .sort((a, b) => a.code.localeCompare(b.code));
}

// The student's remaining courses that were failed (not yet passed)
async function remainingFailedCourses(student) {
  const history = await getStudentAcademicHistory(student._id);
  return findRemainingFailedCourses(student._id, history);
}

/* ------------------------------------------------------------------ *
 * Advisor (Requirement 108)
 * ------------------------------------------------------------------ */

// Whether an exit exam can be requested for this student, and their requests so far
export async function getExitExamContext(user, studentId) {
  const student = await loadAdvisingStudent(studentId);
  const failed = await remainingFailedCourses(student);
  const requests = await ExitExamRequest.find({ student: student._id })
    .sort({ submittedAt: -1 })
    .populate(POPULATE_REQUEST)
    .lean();

  const isAssignedAdvisor = idOf(student.assignedAdvisor) === idOf(user._id);
  const active = requests.find((r) => r.status === "Pending" || r.status === "Approved");

  let reason = null;
  if (!isAssignedAdvisor) reason = "Only the student's assigned advisor can request an exit exam.";
  else if (active) reason = `There is already a ${active.status.toLowerCase()} exit-exam request for ${active.courseCode}.`;
  else if (failed.length !== 1) {
    reason =
      failed.length === 0
        ? "The student has no remaining failed course."
        : `An exit exam needs exactly one remaining failed course; this student has ${failed.length}.`;
  }

  return {
    failedCourses: failed,
    eligibleCourse: failed.length === 1 ? failed[0] : null,
    canRequest: reason === null,
    reason,
    requests: requests.map((r) => requestView(r)),
  };
}

export async function requestExitExam(user, { studentId, courseCode, reason } = {}, now = new Date()) {
  const student = await loadAdvisingStudent(studentId);

  if (idOf(student.assignedAdvisor) !== idOf(user._id)) {
    throw new ExitExamError(403, "NOT_ASSIGNED_ADVISOR", "Only the student's assigned advisor can request an exit exam.");
  }

  const cleanReason = typeof reason === "string" ? reason.trim() : "";

  if (!cleanReason) {
    throw new ExitExamError(400, "REASON_REQUIRED", "Explain why the course cannot be placed in the next Winter, Spring or Summer term.");
  }

  if (cleanReason.length > TEXT_MAX) {
    throw new ExitExamError(400, "REASON_TOO_LONG", `The reason can be at most ${TEXT_MAX} characters.`);
  }

  const failed = await remainingFailedCourses(student);

  if (failed.length !== 1) {
    throw new ExitExamError(
      409,
      "NOT_EXACTLY_ONE_FAILED_COURSE",
      failed.length === 0
        ? "The student has no remaining failed course."
        : `An exit exam needs exactly one remaining failed course; this student has ${failed.length}.`
    );
  }

  const code = String(courseCode ?? "").trim();

  if (code !== failed[0].code) {
    throw new ExitExamError(400, "WRONG_COURSE", `The exit exam can only be for the student's remaining failed course, ${failed[0].code}.`);
  }

  if (await ExitExamRequest.exists({ student: student._id, active: true })) {
    throw new ExitExamError(409, "REQUEST_EXISTS", "This student already has a pending or approved exit-exam request.");
  }

  const course = await Course.findOne({ code }).select("_id").lean();

  let request;
  try {
    request = await ExitExamRequest.create({
      student: student._id,
      advisor: user._id,
      course: course._id,
      courseCode: code,
      reason: cleanReason,
      submittedAt: now,
    });
  } catch (error) {
    if (error?.code === 11000) {
      throw new ExitExamError(409, "REQUEST_EXISTS", "This student already has a pending or approved exit-exam request.");
    }
    throw error;
  }

  await notifyRole("coordinator", {
    title: "Exit-exam request requires review",
    message: `${student.fullName} (${student.studentId}) has an exit-exam request for ${code} awaiting a decision.`,
    type: "exitExamSubmitted",
    link: "/exit-exams",
  });

  return requestView(await ExitExamRequest.findById(request._id).populate(POPULATE_REQUEST).lean());
}

/* ------------------------------------------------------------------ *
 * Coordinator (Requirement 109)
 * ------------------------------------------------------------------ */

export async function listExitExamRequests({ status, q } = {}) {
  const filter = {};

  if (status) {
    if (!["Pending", "Approved", "Rejected"].includes(status)) {
      throw new ExitExamError(400, "INVALID_STATUS", "Status must be Pending, Approved or Rejected.");
    }
    filter.status = status;
  }

  const search = String(q ?? "").trim();
  if (search) {
    const rx = { $regex: escapeRegex(search), $options: "i" };
    const [students, advisors] = await Promise.all([
      User.find({ role: "student", $or: [{ studentId: rx }, { fullName: rx }] }).select("_id").lean(),
      User.find({ role: "advisor", $or: [{ fullName: rx }, { email: rx }] }).select("_id").lean(),
    ]);

    filter.$or = [
      { student: { $in: students.map((s) => s._id) } },
      { advisor: { $in: advisors.map((a) => a._id) } },
      { courseCode: rx },
    ];
  }

  const requests = await ExitExamRequest.find(filter).sort({ submittedAt: -1 }).populate(POPULATE_REQUEST).lean();

  // Pending first, newest first within each status
  const order = { Pending: 0, Approved: 1, Rejected: 2 };
  return requests
    .sort((a, b) => order[a.status] - order[b.status] || new Date(b.submittedAt) - new Date(a.submittedAt))
    .map((r) => requestView(r));
}

export async function decideExitExamRequest(user, requestId, { decision, note } = {}, now = new Date()) {
  if (!mongoose.isValidObjectId(requestId)) {
    throw new ExitExamError(404, "REQUEST_NOT_FOUND", "That exit-exam request could not be found.");
  }

  if (!["approve", "reject"].includes(decision)) {
    throw new ExitExamError(400, "INVALID_DECISION", "Choose approve or reject.");
  }

  const cleanNote = typeof note === "string" ? note.trim() : "";

  if (!cleanNote) {
    throw new ExitExamError(400, "NOTE_REQUIRED", "Please write a response note.");
  }

  if (cleanNote.length > TEXT_MAX) {
    throw new ExitExamError(400, "NOTE_TOO_LONG", `The note can be at most ${TEXT_MAX} characters.`);
  }

  const approved = decision === "approve";

  // The Pending check and the write are one step, so a request is decided only once
  const updated = await ExitExamRequest.findOneAndUpdate(
    { _id: requestId, status: "Pending" },
    {
      $set: {
        status: approved ? "Approved" : "Rejected",
        active: approved,
        decidedAt: now,
        decidedBy: user._id,
        responseNote: cleanNote,
      },
    },
    { returnDocument: "after" }
  );

  if (!updated) {
    const existing = await ExitExamRequest.findById(requestId).select("status").lean();

    if (!existing) {
      throw new ExitExamError(404, "REQUEST_NOT_FOUND", "That exit-exam request could not be found.");
    }

    throw new ExitExamError(409, "REQUEST_NOT_PENDING", `This request was already ${existing.status.toLowerCase()}.`);
  }

  await notifyStudent(updated.student, "advising", {
    title: `Your exit-exam request was ${approved ? "approved" : "rejected"}`,
    message: `The coordinator ${approved ? "approved" : "rejected"} your exit-exam request for ${updated.courseCode}.${cleanNote ? ` ${cleanNote}` : ""}`,
    type: approved ? "exitExamApproved" : "exitExamRejected",
    link: "/my/graduation-plan",
  });

  return requestView(await ExitExamRequest.findById(requestId).populate(POPULATE_REQUEST).lean());
}

/* ------------------------------------------------------------------ *
 * Student (Requirement 115)
 * ------------------------------------------------------------------ */

export async function listMyExitExamRequests(user) {
  const requests = await ExitExamRequest.find({ student: user._id })
    .sort({ submittedAt: -1 })
    .populate(POPULATE_REQUEST)
    .lean();

  return requests.map((r) => requestView(r, { forStudent: true }));
}

/* ------------------------------------------------------------------ *
 * Used by the graduation plan (Requirements 103 and 107)
 * ------------------------------------------------------------------ */

export async function findApprovedExitExamCourseCode(studentId) {
  const approved = await ExitExamRequest.findOne({ student: studentId, status: "Approved" }).select("courseCode").lean();
  return approved?.courseCode ?? null;
}
