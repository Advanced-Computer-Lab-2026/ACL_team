import mongoose from "mongoose";

import AcademicRecord from "../models/AcademicRecord.js";
import AcademicTerm from "../models/AcademicTerm.js";
import Course from "../models/Course.js";
import StudentSchedule from "../models/StudentSchedule.js";
import TutorProfile from "../models/TutorProfile.js";
import TutoringAssignment from "../models/TutoringAssignment.js";
import TutorInvitation from "../models/TutorInvitation.js";
import TutoringMessage from "../models/TutoringMessage.js";
import TutoringSession from "../models/TutoringSession.js";
import Notification from "../models/Notification.js";
import User from "../models/User.js";
import "../models/Slot.js";
import { cairoDateString, parseCairoDate } from "../utils/cairoTime.js";
import { notifyActiveCoordinators, notifyUser, safelyNotify } from "./inAppNotificationService.js";
import { findCurrentTerm } from "./weeklyScheduleService.js";

/*
| Sprint 3 - Peer tutoring
| Strong students tutor courses they did well in; students who failed or are
| repeating a course book sessions with them; Advisors assign tutoring to their
| students; the Coordinator approves tutors and watches demand and impact.
|
| Part 1 (this file, first section): applying to tutor and the Coordinator's decision.
*/

// GUC scale: lower is better. A tutor needs an A or B in the course ...
export const TUTOR_GRADES = ["A+", "A", "A-", "B+", "B"];
// ... and an overall GPA of 2.5 or better
export const TUTOR_MAX_GPA = 2.5;
export const TUTOR_HOURS = { min: 1, max: 6, default: 3 };
const TEXT_MAX = 600;

export class TutoringError extends Error {
  constructor(status, code, message) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

const fail = (status, code, message) => {
  throw new TutoringError(status, code, message);
};

const isId = (value) => mongoose.isValidObjectId(value);
const gradeRank = (grade) => TUTOR_GRADES.indexOf(grade);

/* ------------------------------------------------------------- helpers */

// Credit-weighted GPA over graded attempts, used when the student record has none
function gpaFromRecords(records) {
  const graded = records.filter((r) => typeof r.gradePoints === "number" && r.creditHours > 0);
  const hours = graded.reduce((sum, r) => sum + r.creditHours, 0);
  if (!hours) return null;
  return Math.round((graded.reduce((sum, r) => sum + r.gradePoints * r.creditHours, 0) / hours) * 100) / 100;
}

// The best passing grade per course, kept only when it is good enough to tutor
function tutorableCourses(records) {
  const best = new Map();
  for (const record of records) {
    if (record.status !== "passed" || !TUTOR_GRADES.includes(record.grade)) continue;
    const current = best.get(record.courseCode);
    if (!current || gradeRank(record.grade) < gradeRank(current.grade)) best.set(record.courseCode, record);
  }
  return best;
}

async function loadTutorEligibility(student) {
  const records = await AcademicRecord.find({ student: student._id })
    .select("course courseCode status grade gradePoints creditHours")
    .lean();

  const gpa = typeof student.gpa === "number" ? student.gpa : gpaFromRecords(records);
  const reasons = [];
  if (student.academicStanding === "Probation") reasons.push("Students on probation cannot tutor.");
  if (gpa === null) reasons.push("You have no graded courses yet.");
  else if (gpa > TUTOR_MAX_GPA) reasons.push(`Your GPA (${gpa.toFixed(2)}) must be ${TUTOR_MAX_GPA.toFixed(2)} or better.`);

  const best = tutorableCourses(records);
  const courses = best.size
    ? await Course.find({ code: { $in: [...best.keys()] } }).select("code name creditHours").lean()
    : [];

  const eligibleCourses = courses
    .map((course) => ({
      courseId: String(course._id),
      code: course.code,
      name: course.name,
      grade: best.get(course.code).grade,
    }))
    .sort((a, b) => a.code.localeCompare(b.code));

  if (!reasons.length && !eligibleCourses.length) {
    reasons.push(`You need a grade of ${TUTOR_GRADES.at(-1)} or better in a course to tutor it.`);
  }

  return { allowed: reasons.length === 0, reasons, gpa, eligibleCourses };
}

function personSummary(user) {
  if (!user) return null;
  return {
    id: String(user._id),
    fullName: user.fullName,
    studentId: user.studentId,
    email: user.email,
    major: user.major,
    currentSemester: user.currentSemester,
    gpa: user.gpa,
  };
}

function serializeProfile(profile, courseNames = new Map()) {
  return {
    id: String(profile._id),
    student: personSummary(profile.student),
    intro: profile.intro,
    requestedHours: profile.requestedHours,
    maxHours: profile.maxHours ?? null,
    followUp: profile.followUp?.sentAt ? { note: profile.followUp.note ?? "", sentAt: profile.followUp.sentAt } : null,
    createdAt: profile.createdAt,
    updatedAt: profile.updatedAt,
    courses: profile.courses
      .map((c) => ({
        code: c.courseCode,
        name: courseNames.get(c.courseCode) ?? c.course?.name ?? "",
        grade: c.grade,
        status: c.status,
        appliedAt: c.appliedAt,
        decidedAt: c.decidedAt ?? null,
        decidedBy: c.decidedBy ? { fullName: c.decidedBy.fullName } : null,
        note: c.note ?? "",
      }))
      .sort((a, b) => a.code.localeCompare(b.code)),
  };
}

async function loadProfile(filter) {
  return TutorProfile.findOne(filter)
    .populate("student", "fullName studentId email major currentSemester gpa")
    .populate("courses.course", "name")
    .populate("courses.decidedBy", "fullName")
    .lean();
}

function ensureStudent(viewer) {
  if (viewer?.role !== "student") fail(403, "FORBIDDEN", "Only students can tutor or book tutoring.");
}

function ensureCoordinator(viewer) {
  if (viewer?.role !== "coordinator") fail(403, "FORBIDDEN", "Only the coordinator can review tutor applications.");
}

function parseHours(value, label = "Hours per week") {
  const hours = Number(value);
  if (!Number.isInteger(hours) || hours < TUTOR_HOURS.min || hours > TUTOR_HOURS.max) {
    fail(400, "INVALID_HOURS", `${label} must be a whole number from ${TUTOR_HOURS.min} to ${TUTOR_HOURS.max}.`);
  }
  return hours;
}

/* ------------------------------------------- Step 1: applying to tutor */

// GET /api/tutoring/me/tutor
export async function getMyTutorContext(viewer) {
  ensureStudent(viewer);
  const student = await User.findById(viewer._id).select("fullName gpa academicStanding").lean();
  const eligibility = await loadTutorEligibility(student);
  const profile = await loadProfile({ student: viewer._id });

  // Flow step 8: courses the Coordinator invited this student to tutor
  const invited = new Set((await TutorInvitation.find({ student: viewer._id }).select("courseCode").lean()).map((i) => i.courseCode));
  for (const course of eligibility.eligibleCourses) course.invited = invited.has(course.code);

  return {
    rules: { grades: TUTOR_GRADES, maxGpa: TUTOR_MAX_GPA, hours: TUTOR_HOURS },
    eligibility,
    profile: profile ? serializeProfile(profile) : null,
    // Flow step 7: hours and ratings once the student has tutored
    record: profile?.courses.some((c) => c.status === "Approved") ? await getTutorRecord(viewer._id) : null,
  };
}

// POST /api/tutoring/me/tutor   { courseCodes: [], intro, weeklyHours }
export async function applyToTutor(viewer, body = {}) {
  ensureStudent(viewer);
  const student = await User.findById(viewer._id).select("fullName studentId gpa academicStanding").lean();
  const eligibility = await loadTutorEligibility(student);
  if (!eligibility.allowed) fail(409, "NOT_ELIGIBLE", eligibility.reasons[0]);

  const codes = [...new Set((Array.isArray(body.courseCodes) ? body.courseCodes : []).map((c) => String(c).trim()))];
  if (!codes.length) fail(400, "NO_COURSES", "Choose at least one course to tutor.");

  const byCode = new Map(eligibility.eligibleCourses.map((c) => [c.code, c]));
  const notAllowed = codes.filter((code) => !byCode.has(code));
  if (notAllowed.length) {
    fail(409, "COURSE_NOT_ELIGIBLE", `You cannot tutor ${notAllowed.join(", ")}: a grade of ${TUTOR_GRADES.at(-1)} or better is needed.`);
  }

  const intro = String(body.intro ?? "").trim();
  if (!intro) fail(400, "INTRO_REQUIRED", "Write a short introduction for learners.");
  if (intro.length > TEXT_MAX) fail(400, "INTRO_TOO_LONG", `The introduction can be at most ${TEXT_MAX} characters.`);
  const requestedHours = parseHours(body.weeklyHours ?? TUTOR_HOURS.default);

  const profile = (await TutorProfile.findOne({ student: viewer._id })) ?? new TutorProfile({ student: viewer._id, requestedHours });
  const existing = new Map(profile.courses.map((c) => [c.courseCode, c]));

  const already = codes.filter((code) => ["Pending", "Approved"].includes(existing.get(code)?.status));
  if (already.length) fail(409, "ALREADY_APPLIED", `You already applied for ${already.join(", ")}.`);

  const now = new Date();
  for (const code of codes) {
    const course = byCode.get(code);
    const entry = existing.get(code);
    if (entry) {
      // Applying again after a rejection
      Object.assign(entry, { grade: course.grade, status: "Pending", appliedAt: now, decidedAt: undefined, decidedBy: undefined, note: undefined });
    } else {
      profile.courses.push({ course: course.courseId, courseCode: code, grade: course.grade, status: "Pending", appliedAt: now });
    }
  }
  profile.intro = intro;
  profile.requestedHours = requestedHours;
  await profile.save();

  await safelyNotify(() =>
    notifyActiveCoordinators({
      title: "New tutor application",
      message: `${student.fullName} (${student.studentId}) applied to tutor ${codes.join(", ")}.`,
      type: "tutorApplication",
      link: "/tutoring/applications",
    })
  );

  return serializeProfile(await loadProfile({ _id: profile._id }));
}

/* -------------------------------------- Step 2: the Coordinator's review */

// GET /api/tutoring/coordinator/applications?status=&q=
export async function listTutorApplications(viewer, { status, q } = {}) {
  ensureCoordinator(viewer);
  const profiles = await TutorProfile.find({ "courses.0": { $exists: true } })
    .populate("student", "fullName studentId email major currentSemester gpa")
    .populate("courses.course", "name")
    .populate("courses.decidedBy", "fullName")
    .sort({ updatedAt: -1 })
    .lean();

  const search = String(q ?? "").trim().toLowerCase();
  return profiles
    .filter((p) => p.student)
    .map((p) => serializeProfile(p))
    .filter((p) => !status || status === "All" || p.courses.some((c) => c.status === status))
    .filter(
      (p) =>
        !search ||
        [p.student.fullName, p.student.studentId, p.student.email, ...p.courses.map((c) => c.code)].some((v) =>
          String(v ?? "").toLowerCase().includes(search)
        )
    );
}

// POST /api/tutoring/coordinator/applications/:profileId/courses/:courseCode/decision
//   { decision: "approve" | "reject", note, maxHours }
export async function decideTutorCourse(viewer, profileId, courseCode, body = {}) {
  ensureCoordinator(viewer);
  if (!isId(profileId)) fail(404, "NOT_FOUND", "Tutor application not found.");

  const profile = await TutorProfile.findById(profileId);
  if (!profile) fail(404, "NOT_FOUND", "Tutor application not found.");
  const entry = profile.courses.find((c) => c.courseCode === courseCode);
  if (!entry) fail(404, "NOT_FOUND", `${courseCode} is not part of this application.`);
  if (entry.status !== "Pending") fail(409, "ALREADY_DECIDED", `${courseCode} was already ${entry.status.toLowerCase()}.`);

  const decision = body.decision;
  if (!["approve", "reject"].includes(decision)) fail(400, "INVALID_DECISION", "Choose approve or reject.");
  const note = String(body.note ?? "").trim();
  if (decision === "reject" && !note) fail(400, "NOTE_REQUIRED", "Write the reason for rejecting.");
  if (note.length > 500) fail(400, "NOTE_TOO_LONG", "The note can be at most 500 characters.");

  if (decision === "approve") {
    // The first approval sets the weekly limit: what the student offered unless the Coordinator lowers it
    const maxHours = body.maxHours === undefined || body.maxHours === "" ? profile.maxHours ?? profile.requestedHours : parseHours(body.maxHours, "Maximum hours");
    if (maxHours > profile.requestedHours) fail(400, "INVALID_HOURS", `The limit cannot be above the ${profile.requestedHours} hours the student offered.`);
    profile.maxHours = maxHours;
  }

  Object.assign(entry, {
    status: decision === "approve" ? "Approved" : "Rejected",
    decidedAt: new Date(),
    decidedBy: viewer._id,
    note: note || undefined,
  });
  await profile.save();

  const approved = decision === "approve";
  await safelyNotify(() =>
    notifyUser(profile.student, {
      title: approved ? "You can now tutor " + courseCode : "Tutor application not approved",
      message: approved
        ? `The coordinator approved you as a tutor for ${courseCode} (up to ${profile.maxHours} hours a week).`
        : `Your application to tutor ${courseCode} was not approved: ${note}`,
      type: "tutorApplicationDecision",
      link: "/tutoring?tab=tutor",
    })
  );

  return serializeProfile(await loadProfile({ _id: profile._id }));
}

// PATCH /api/tutoring/coordinator/applications/:profileId/hours   { maxHours }
export async function setTutorHours(viewer, profileId, body = {}) {
  ensureCoordinator(viewer);
  if (!isId(profileId)) fail(404, "NOT_FOUND", "Tutor application not found.");
  const profile = await TutorProfile.findById(profileId);
  if (!profile) fail(404, "NOT_FOUND", "Tutor application not found.");

  const maxHours = parseHours(body.maxHours, "Maximum hours");
  if (maxHours > profile.requestedHours) fail(400, "INVALID_HOURS", `The limit cannot be above the ${profile.requestedHours} hours the student offered.`);
  profile.maxHours = maxHours;
  await profile.save();

  await safelyNotify(() =>
    notifyUser(profile.student, {
      title: "Tutoring hours updated",
      message: `The coordinator set your tutoring limit to ${maxHours} hours a week.`,
      type: "tutorHoursChanged",
      link: "/tutoring?tab=tutor",
    })
  );

  return serializeProfile(await loadProfile({ _id: profile._id }));
}

/* =======================================================================
| Part 2: finding a tutor (flow step 3) and booking (flow step 5)
======================================================================= */

// The five GUC periods. A tutoring session takes one period (1.5 hours).
export const PERIODS = [
  { period: 1, start: "08:15", end: "09:45" },
  { period: 2, start: "10:00", end: "11:30" },
  { period: 3, start: "11:45", end: "13:15" },
  { period: 4, start: "13:45", end: "15:15" },
  { period: 5, start: "15:45", end: "17:15" },
];
export const SESSION_HOURS = 1.5;
export const BOOKING_DAYS = 14;
export const MIN_NOTICE_HOURS = 2;
const OPEN_STATUSES = ["Requested", "Accepted"];
const WEEKDAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
const HOUR = 60 * 60 * 1000;

// Sessions a tutor may have in one week (Saturday to Friday) for a weekly hour limit
export const sessionsPerWeek = (maxHours) => Math.max(1, Math.floor((maxHours ?? 0) / SESSION_HOURS));

const weekdayOf = (date) => {
  const [y, m, d] = date.split("-").map(Number);
  return WEEKDAYS[new Date(Date.UTC(y, m - 1, d)).getUTCDay()];
};

const addDays = (date, days) => {
  const [y, m, d] = date.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d + days)).toISOString().slice(0, 10);
};

// The Saturday that starts the GUC week of a date
const weekStartOf = (date) => addDays(date, -((new Date(`${date}T00:00:00Z`).getUTCDay() + 1) % 7));

const at = (date, time) => {
  const [h, min] = time.split(":").map(Number);
  return new Date(parseCairoDate(date).getTime() + h * HOUR + min * 60 * 1000);
};

const overlaps = (aStart, aEnd, bStart, bEnd) => aStart < bEnd && bStart < aEnd;

// The class meetings in a student's schedule for the current term
async function classMeetings(userId, term) {
  if (!term) return [];
  const schedule = await StudentSchedule.findOne({ student: userId, term: term._id })
    .select("slots")
    .populate({ path: "slots", select: "day startTime endTime course", populate: { path: "course", select: "code" } })
    .lean();
  return (schedule?.slots ?? []).filter(Boolean);
}

const hasClass = (meetings, weekday, p) =>
  meetings.find((m) => m.day === weekday && overlaps(m.startTime, m.endTime, p.start, p.end));

async function approvedTutor(tutorUserId, courseCode) {
  if (!isId(tutorUserId)) fail(404, "NOT_FOUND", "Tutor not found.");
  const profile = await TutorProfile.findOne({ student: tutorUserId })
    .populate("student", "fullName studentId email active")
    .lean();
  const entry = profile?.courses.find((c) => c.courseCode === courseCode && c.status === "Approved");
  if (!profile || !entry || profile.student?.active === false) {
    fail(404, "NOT_A_TUTOR", `This student is not an approved tutor for ${courseCode}.`);
  }
  return { profile, entry };
}

// Completed sessions, hours and average rating per tutor
async function tutorStats(tutorIds) {
  const rows = await TutoringSession.aggregate([
    { $match: { tutor: { $in: tutorIds }, status: "Completed" } },
    { $group: { _id: "$tutor", sessions: { $sum: 1 }, rating: { $avg: "$rating" }, ratings: { $sum: { $cond: [{ $ifNull: ["$rating", false] }, 1, 0] } } } },
  ]);
  return new Map(
    rows.map((r) => [
      String(r._id),
      { sessions: r.sessions, hours: r.sessions * SESSION_HOURS, rating: r.rating ? Math.round(r.rating * 10) / 10 : null, ratings: r.ratings },
    ])
  );
}

/* ----------------------------------- Step 3: suggestions and browsing */

// Courses the student failed and has not passed since, or is repeating this term
async function coursesNeedingHelp(studentId) {
  const records = await AcademicRecord.find({ student: studentId }).select("courseCode status").lean();
  const byCode = new Map();
  for (const r of records) {
    const entry = byCode.get(r.courseCode) ?? { failed: false, passed: false, inProgress: false };
    if (r.status === "failed" || r.status === "unattended") entry.failed = true;
    if (r.status === "passed") entry.passed = true;
    if (r.status === "inProgress") entry.inProgress = true;
    byCode.set(r.courseCode, entry);
  }
  return [...byCode.entries()]
    .filter(([, e]) => e.failed && !e.passed)
    .map(([code, e]) => ({ code, reason: e.inProgress ? "Repeating this term" : "Failed" }));
}

// GET /api/tutoring/me/suggestions
export async function getMySuggestions(viewer) {
  ensureStudent(viewer);
  const needs = await coursesNeedingHelp(viewer._id);
  if (!needs.length) return { suggestions: [] };

  const codes = needs.map((n) => n.code);
  const [courses, profiles] = await Promise.all([
    Course.find({ code: { $in: codes } }).select("code name").lean(),
    TutorProfile.find({ student: { $ne: viewer._id }, courses: { $elemMatch: { courseCode: { $in: codes }, status: "Approved" } } })
      .select("courses")
      .lean(),
  ]);
  const names = new Map(courses.map((c) => [c.code, c.name]));

  return {
    suggestions: needs
      .map((n) => ({
        ...n,
        name: names.get(n.code) ?? "",
        tutors: profiles.filter((p) => p.courses.some((c) => c.courseCode === n.code && c.status === "Approved")).length,
      }))
      .sort((a, b) => b.tutors - a.tutors || a.code.localeCompare(b.code)),
  };
}

// GET /api/tutoring/tutors?course=&q=
export async function listTutors(viewer, { course, q } = {}) {
  ensureStudent(viewer);
  const code = String(course ?? "").trim();
  const filter = { student: { $ne: viewer._id }, courses: { $elemMatch: { status: "Approved", ...(code ? { courseCode: code } : {}) } } };
  const profiles = await TutorProfile.find(filter)
    .populate("student", "fullName studentId major currentSemester active")
    .populate("courses.course", "name")
    .lean();

  const active = profiles.filter((p) => p.student && p.student.active !== false);
  const stats = await tutorStats(active.map((p) => p.student._id));
  const search = String(q ?? "").trim().toLowerCase();

  const tutors = active
    .map((p) => ({
      id: String(p.student._id),
      fullName: p.student.fullName,
      studentId: p.student.studentId,
      major: p.student.major,
      currentSemester: p.student.currentSemester,
      intro: p.intro,
      maxHours: p.maxHours,
      sessionsPerWeek: sessionsPerWeek(p.maxHours),
      courses: p.courses
        .filter((c) => c.status === "Approved")
        .map((c) => ({ code: c.courseCode, name: c.course?.name ?? "", grade: c.grade }))
        .sort((a, b) => a.code.localeCompare(b.code)),
      stats: stats.get(String(p.student._id)) ?? { sessions: 0, hours: 0, rating: null, ratings: 0 },
    }))
    .filter((t) => !search || [t.fullName, t.studentId, ...t.courses.map((c) => `${c.code} ${c.name}`)].some((v) => String(v).toLowerCase().includes(search)))
    .sort((a, b) => (b.stats.rating ?? 0) - (a.stats.rating ?? 0) || b.stats.sessions - a.stats.sessions || a.fullName.localeCompare(b.fullName));

  // Every course that has at least one tutor, for the course filter
  const all = await TutorProfile.find({ student: { $ne: viewer._id }, "courses.status": "Approved" }).select("courses").populate("courses.course", "name").lean();
  const courseOptions = new Map();
  for (const p of all) for (const c of p.courses) if (c.status === "Approved") courseOptions.set(c.courseCode, c.course?.name ?? "");

  return {
    tutors,
    courses: [...courseOptions.entries()].map(([code, name]) => ({ code, name })).sort((a, b) => a.code.localeCompare(b.code)),
  };
}

/* ------------------------------------------------ Step 5: availability */

/*
| Every period of the next BOOKING_DAYS days (Saturday to Thursday) with whether
| it can be booked. A period is free only when neither the learner nor the tutor
| has a class or another open session then, it is at least MIN_NOTICE_HOURS away,
| and the tutor still has sessions left that week.
*/
async function buildAvailability(learnerId, tutorId, maxHours, now = new Date()) {
  const term = await findCurrentTerm(now);
  const today = cairoDateString(now);
  const lastDay = term ? cairoDateString(term.termEnd) : addDays(today, BOOKING_DAYS);

  const [learnerClasses, tutorClasses, sessions] = await Promise.all([
    classMeetings(learnerId, term),
    classMeetings(tutorId, term),
    TutoringSession.find({
      $or: [{ tutor: { $in: [learnerId, tutorId] } }, { learner: { $in: [learnerId, tutorId] } }],
      date: { $gte: addDays(weekStartOf(today), 0), $lte: addDays(today, BOOKING_DAYS + 7) },
      status: { $in: [...OPEN_STATUSES, "Completed"] },
    })
      .select("tutor learner date period status")
      .lean(),
  ]);

  const involves = (s, id) => String(s.tutor) === String(id) || String(s.learner) === String(id);
  const limit = sessionsPerWeek(maxHours);
  const days = [];

  for (let i = 0; i < BOOKING_DAYS; i += 1) {
    const date = addDays(today, i);
    const weekday = weekdayOf(date);
    if (weekday === "Friday" || date > lastDay) continue;

    const week = weekStartOf(date);
    // Requested, accepted and completed sessions all use up the tutor's week
    const tutorWeekSessions = sessions.filter((s) => String(s.tutor) === String(tutorId) && weekStartOf(s.date) === week).length;

    days.push({
      date,
      weekday,
      periods: PERIODS.map((p) => {
        const startsAt = at(date, p.start);
        let reason = null;
        if (startsAt.getTime() - now.getTime() < MIN_NOTICE_HOURS * HOUR) reason = "Too soon";
        else if (hasClass(learnerClasses, weekday, p)) reason = `You have ${hasClass(learnerClasses, weekday, p).course?.code ?? "a class"}`;
        else if (hasClass(tutorClasses, weekday, p)) reason = "Tutor has a class";
        else if (sessions.some((s) => s.date === date && s.period === p.period && involves(s, learnerId) && s.status !== "Completed")) reason = "You have a session";
        else if (sessions.some((s) => s.date === date && s.period === p.period && involves(s, tutorId) && s.status !== "Completed")) reason = "Tutor is booked";
        else if (tutorWeekSessions >= limit) reason = "Tutor's week is full";
        return { period: p.period, start: p.start, end: p.end, free: !reason, reason };
      }),
    });
  }

  return { days, sessionsPerWeek: limit };
}

// GET /api/tutoring/tutors/:tutorId/availability?course=
export async function getTutorAvailability(viewer, tutorId, courseCode, now = new Date()) {
  ensureStudent(viewer);
  if (String(tutorId) === String(viewer._id)) fail(400, "SELF_BOOKING", "You cannot book yourself.");
  const code = String(courseCode ?? "").trim();
  const { profile, entry } = await approvedTutor(tutorId, code);
  const course = await Course.findById(entry.course).select("code name").lean();

  return {
    tutor: { id: String(profile.student._id), fullName: profile.student.fullName, studentId: profile.student.studentId },
    course: { code: course.code, name: course.name },
    sessionHours: SESSION_HOURS,
    minNoticeHours: MIN_NOTICE_HOURS,
    ...(await buildAvailability(viewer._id, profile.student._id, profile.maxHours, now)),
  };
}

/* ------------------------------------------------------ Step 5: booking */

// The tutor and the learner can message each other from acceptance until this many days after the session
export const MESSAGE_DAYS_AFTER = 3;
export const MESSAGE_MAX = 1000;
const MESSAGE_STATUSES = ["Accepted", "Completed", "No-show"];

function canMessage(session, now = Date.now()) {
  return MESSAGE_STATUSES.includes(session.status) && now <= new Date(session.endsAt).getTime() + MESSAGE_DAYS_AFTER * 24 * HOUR;
}

function serializeSession(session, viewerId, closedAssignments = [], messageCounts = new Map()) {
  const asTutor = String(session.tutor?._id ?? session.tutor) === String(viewerId);
  const other = asTutor ? session.learner : session.tutor;
  const started = session.startsAt.getTime() <= Date.now();
  const ended = session.endsAt.getTime() <= Date.now();
  const open = OPEN_STATUSES.includes(session.status);
  const myConfirmation = (asTutor ? session.tutorConfirmation : session.learnerConfirmation) ?? null;
  const otherConfirmation = (asTutor ? session.learnerConfirmation : session.tutorConfirmation) ?? null;

  return {
    id: String(session._id),
    role: asTutor ? "tutor" : "learner",
    with: other ? { id: String(other._id), fullName: other.fullName, studentId: other.studentId, email: other.email } : null,
    course: { code: session.courseCode, name: session.course?.name ?? "" },
    topic: session.topic,
    date: session.date,
    weekday: weekdayOf(session.date),
    period: session.period,
    start: PERIODS[session.period - 1].start,
    end: PERIODS[session.period - 1].end,
    startsAt: session.startsAt,
    endsAt: session.endsAt,
    ended,
    status: session.status,
    responseNote: session.responseNote ?? "",
    respondedAt: session.respondedAt ?? null,
    cancelledByMe: session.cancelledBy ? String(session.cancelledBy) === String(viewerId) : false,
    tutorConfirmation: session.tutorConfirmation ?? null,
    learnerConfirmation: session.learnerConfirmation ?? null,
    myConfirmation,
    otherConfirmation,
    noShowBy: session.noShowBy ? (String(session.noShowBy) === String(viewerId) ? "me" : "other") : null,
    completedAt: session.completedAt ?? null,
    rating: session.rating ?? null,
    ratingComment: session.ratingComment ?? "",
    ratedAt: session.ratedAt ?? null,
    messages: messageCounts.get(String(session._id)) ?? { total: 0, unread: 0 },
    can: {
      message: canMessage(session),
      respond: asTutor && session.status === "Requested" && !started,
      cancel: open && !started,
      confirm: session.status === "Accepted" && ended && !myConfirmation,
      rate:
        !asTutor &&
        session.status === "Completed" &&
        !session.rating &&
        Date.now() - new Date(session.completedAt ?? session.endsAt).getTime() <= RATING_DAYS * 24 * HOUR,
    },
    // Flow step 4: the Advisor closed the tutoring this session was booked for
    closedTutoring: asTutor ? null : closedTutoringFor(session, closedAssignments),
    createdAt: session.createdAt,
  };
}

function closedTutoringFor(session, closedAssignments) {
  const created = new Date(session.createdAt).getTime();
  const match = closedAssignments.find(
    (a) => a.courseCode === session.courseCode && created >= new Date(a.createdAt).getTime() && created <= new Date(a.closedAt).getTime()
  );
  return match ? { closedAt: match.closedAt, note: match.closeNote ?? "", advisor: match.advisor?.fullName ?? "" } : null;
}

async function loadSession(id) {
  if (!isId(id)) fail(404, "NOT_FOUND", "Session not found.");
  const session = await TutoringSession.findById(id)
    .populate("tutor", "fullName studentId email")
    .populate("learner", "fullName studentId email")
    .populate("course", "name");
  if (!session) fail(404, "NOT_FOUND", "Session not found.");
  return session;
}

// POST /api/tutoring/sessions   { tutorId, courseCode, date, period, topic }
export async function bookSession(viewer, body = {}, now = new Date()) {
  ensureStudent(viewer);
  const code = String(body.courseCode ?? "").trim();
  if (String(body.tutorId) === String(viewer._id)) fail(400, "SELF_BOOKING", "You cannot book yourself.");
  const { profile, entry } = await approvedTutor(body.tutorId, code);

  const topic = String(body.topic ?? "").trim();
  if (!topic) fail(400, "TOPIC_REQUIRED", "Write what you would like help with.");
  if (topic.length > 300) fail(400, "TOPIC_TOO_LONG", "The topic can be at most 300 characters.");

  const date = String(body.date ?? "");
  const period = Number(body.period);
  const { days } = await buildAvailability(viewer._id, profile.student._id, profile.maxHours, now);
  const slot = days.find((d) => d.date === date)?.periods.find((p) => p.period === period);
  if (!slot) fail(400, "INVALID_TIME", "Choose one of the times shown.");
  if (!slot.free) fail(409, "TIME_NOT_FREE", `That time is not available: ${slot.reason.toLowerCase()}.`);

  const session = await TutoringSession.create({
    tutor: profile.student._id,
    learner: viewer._id,
    course: entry.course,
    courseCode: code,
    topic,
    date,
    period,
    startsAt: at(date, slot.start),
    endsAt: at(date, slot.end),
  });

  const learner = await User.findById(viewer._id).select("fullName").lean();
  await safelyNotify(() =>
    notifyUser(profile.student._id, {
      title: "New tutoring request",
      message: `${learner.fullName} asked for a ${code} session on ${weekdayOf(date)} ${date}, ${slot.start}-${slot.end}: "${topic}".`,
      type: "tutoringRequest",
      link: "/tutoring?tab=sessions",
    })
  );

  return serializeSession(await loadSession(session._id), viewer._id);
}

// GET /api/tutoring/me/sessions
export async function listMySessions(viewer) {
  ensureStudent(viewer);
  const sessions = await TutoringSession.find({ $or: [{ tutor: viewer._id }, { learner: viewer._id }] })
    .populate("tutor", "fullName studentId email")
    .populate("learner", "fullName studentId email")
    .populate("course", "name")
    .sort({ startsAt: -1 })
    .lean();
  const closed = await TutoringAssignment.find({ student: viewer._id, closedAt: { $exists: true } })
    .populate("advisor", "fullName")
    .lean();
  const counts = await messageCountsFor(sessions.map((s) => s._id), viewer._id);
  return { sessions: sessions.map((s) => serializeSession(s, viewer._id, closed, counts)) };
}

// For each session: how many messages it has, and how many the viewer has not read
async function messageCountsFor(sessionIds, viewerId) {
  if (!sessionIds.length) return new Map();
  const rows = await TutoringMessage.aggregate([
    { $match: { session: { $in: sessionIds } } },
    {
      $group: {
        _id: "$session",
        total: { $sum: 1 },
        unread: {
          $sum: { $cond: [{ $and: [{ $ne: ["$sender", new mongoose.Types.ObjectId(String(viewerId))] }, { $not: ["$readAt"] }] }, 1, 0] },
        },
      },
    },
  ]);
  return new Map(rows.map((r) => [String(r._id), { total: r.total, unread: r.unread }]));
}

/* ------------------------------------- Step 5: messages within a session */

function serializeMessage(message, viewerId) {
  return {
    id: String(message._id),
    mine: String(message.sender) === String(viewerId),
    body: message.body,
    sentAt: message.createdAt,
    readAt: message.readAt ?? null,
  };
}

async function loadOwnSession(viewer, sessionId) {
  ensureStudent(viewer);
  const session = await loadSession(sessionId);
  const isTutor = String(session.tutor._id) === String(viewer._id);
  const isLearner = String(session.learner._id) === String(viewer._id);
  if (!isTutor && !isLearner) fail(403, "FORBIDDEN", "This is not your session.");
  return { session, isTutor };
}

// GET /api/tutoring/sessions/:id/messages   (opening the thread marks the other student's messages as read)
export async function listSessionMessages(viewer, sessionId, now = new Date()) {
  const { session } = await loadOwnSession(viewer, sessionId);
  await TutoringMessage.updateMany({ session: session._id, sender: { $ne: viewer._id }, readAt: { $exists: false } }, { $set: { readAt: now } });
  // the bell notification for this thread has been seen too
  await Notification.updateMany(
    { recipient: viewer._id, type: "tutoringMessage", link: messageLink(session._id), read: false },
    { $set: { read: true, readAt: now } }
  );
  const messages = await TutoringMessage.find({ session: session._id }).sort({ createdAt: 1 }).lean();
  return {
    messages: messages.map((m) => serializeMessage(m, viewer._id)),
    canMessage: canMessage(session, now.getTime()),
    closesAt: new Date(session.endsAt.getTime() + MESSAGE_DAYS_AFTER * 24 * HOUR),
  };
}

const messageLink = (sessionId) => `/tutoring?tab=sessions&chat=${sessionId}`;

// POST /api/tutoring/sessions/:id/messages   { body }
export async function sendSessionMessage(viewer, sessionId, body = {}, now = new Date()) {
  const { session, isTutor } = await loadOwnSession(viewer, sessionId);
  if (!canMessage(session, now.getTime())) {
    fail(
      409,
      "MESSAGING_CLOSED",
      MESSAGE_STATUSES.includes(session.status)
        ? `Messages close ${MESSAGE_DAYS_AFTER} days after the session.`
        : "You can message each other once the tutor accepts the session."
    );
  }
  const text = String(body.body ?? "").trim();
  if (!text) fail(400, "MESSAGE_REQUIRED", "Write a message first.");
  if (text.length > MESSAGE_MAX) fail(400, "MESSAGE_TOO_LONG", `A message can be at most ${MESSAGE_MAX} characters.`);

  const message = await TutoringMessage.create({ session: session._id, sender: viewer._id, body: text });

  // One unread notification per thread is enough: it is not repeated for every message
  const me = isTutor ? session.tutor : session.learner;
  const other = isTutor ? session.learner : session.tutor;
  const link = messageLink(session._id);
  const waiting = await Notification.exists({ recipient: other._id, type: "tutoringMessage", link, read: false });
  if (!waiting) {
    await safelyNotify(() =>
      notifyUser(other._id, {
        title: `New message from ${me.fullName}`,
        message: `About your ${session.courseCode} session on ${weekdayOf(session.date)} ${session.date}: "${text.length > 120 ? `${text.slice(0, 117)}...` : text}"`,
        type: "tutoringMessage",
        link,
      })
    );
  }

  return serializeMessage(message, viewer._id);
}

/* ------------- Step 5: the Coordinator reads the messages (read-only) */

// GET /api/tutoring/coordinator/messages?q=   every session with messages, latest first
export async function listMessageThreads(viewer, { q } = {}) {
  ensureCoordinator(viewer);
  const rows = await TutoringMessage.aggregate([
    { $group: { _id: "$session", total: { $sum: 1 }, lastAt: { $max: "$createdAt" } } },
    { $sort: { lastAt: -1 } },
  ]);
  const sessions = await TutoringSession.find({ _id: { $in: rows.map((r) => r._id) } })
    .populate("tutor", "fullName studentId")
    .populate("learner", "fullName studentId")
    .populate("course", "name")
    .lean();
  const byId = new Map(sessions.map((s) => [String(s._id), s]));

  const search = String(q ?? "").trim().toLowerCase();
  const threads = [];
  for (const row of rows) {
    const s = byId.get(String(row._id));
    if (!s) continue;
    const haystack = [s.courseCode, s.tutor?.fullName, s.tutor?.studentId, s.learner?.fullName, s.learner?.studentId].join(" ").toLowerCase();
    if (search && !haystack.includes(search)) continue;
    threads.push({
      sessionId: String(s._id),
      course: { code: s.courseCode, name: s.course?.name ?? "" },
      tutor: personSummary(s.tutor),
      learner: personSummary(s.learner),
      date: s.date,
      start: PERIODS[s.period - 1].start,
      end: PERIODS[s.period - 1].end,
      status: s.status,
      messages: row.total,
      lastMessageAt: row.lastAt,
    });
  }
  return { threads };
}

// GET /api/tutoring/coordinator/messages/:sessionId   one thread; nothing is marked as read
export async function getMessageThread(viewer, sessionId) {
  ensureCoordinator(viewer);
  const session = await loadSession(sessionId);
  const messages = await TutoringMessage.find({ session: session._id }).sort({ createdAt: 1 }).lean();
  const tutorId = String(session.tutor._id);
  return {
    sessionId: String(session._id),
    course: { code: session.courseCode, name: session.course?.name ?? "" },
    tutor: personSummary(session.tutor),
    learner: personSummary(session.learner),
    topic: session.topic,
    date: session.date,
    start: PERIODS[session.period - 1].start,
    end: PERIODS[session.period - 1].end,
    status: session.status,
    messages: messages.map((m) => ({
      id: String(m._id),
      from: String(m.sender) === tutorId ? "tutor" : "learner",
      body: m.body,
      sentAt: m.createdAt,
    })),
  };
}

// POST /api/tutoring/sessions/:id/respond   { decision: "accept" | "decline", note }
export async function respondToSession(viewer, sessionId, body = {}, now = new Date()) {
  ensureStudent(viewer);
  const session = await loadSession(sessionId);
  if (String(session.tutor._id) !== String(viewer._id)) fail(403, "FORBIDDEN", "Only the tutor can answer this request.");
  if (session.status !== "Requested") fail(409, "NOT_REQUESTED", `This session is already ${session.status.toLowerCase()}.`);
  if (session.startsAt <= now) fail(409, "IN_THE_PAST", "This session time has already passed.");

  const decision = body.decision;
  if (!["accept", "decline"].includes(decision)) fail(400, "INVALID_DECISION", "Choose accept or decline.");
  const note = String(body.note ?? "").trim();
  if (note.length > 300) fail(400, "NOTE_TOO_LONG", "The note can be at most 300 characters.");

  if (decision === "accept") {
    // Another request at the same time may have been accepted in the meantime
    const clash = await TutoringSession.findOne({
      _id: { $ne: session._id },
      date: session.date,
      period: session.period,
      status: "Accepted",
      $or: [{ tutor: { $in: [session.tutor._id, session.learner._id] } }, { learner: { $in: [session.tutor._id, session.learner._id] } }],
    }).lean();
    if (clash) fail(409, "TIME_TAKEN", "You or the learner already have an accepted session at this time.");
  }

  session.status = decision === "accept" ? "Accepted" : "Declined";
  session.responseNote = note || undefined;
  session.respondedAt = now;
  await session.save();

  const when = `${weekdayOf(session.date)} ${session.date}, ${PERIODS[session.period - 1].start}`;
  await safelyNotify(() =>
    notifyUser(session.learner._id, {
      title: decision === "accept" ? "Tutoring session confirmed" : "Tutoring request declined",
      message:
        decision === "accept"
          ? `${session.tutor.fullName} accepted your ${session.courseCode} session on ${when}.`
          : `${session.tutor.fullName} declined your ${session.courseCode} session on ${when}${note ? `: ${note}` : "."}`,
      type: "tutoringResponse",
      link: "/tutoring?tab=sessions",
    })
  );

  if (decision === "accept") {
    // The tutor's other requests at the same time can no longer happen
    const others = await TutoringSession.find({ _id: { $ne: session._id }, tutor: session.tutor._id, date: session.date, period: session.period, status: "Requested" });
    for (const other of others) {
      other.status = "Declined";
      other.responseNote = "The tutor accepted another session at this time.";
      other.respondedAt = now;
      await other.save();
      await safelyNotify(() =>
        notifyUser(other.learner, {
          title: "Tutoring request declined",
          message: `${session.tutor.fullName} is no longer free on ${when}. Please choose another time.`,
          type: "tutoringResponse",
          link: "/tutoring?tab=sessions",
        })
      );
    }
  }

  return serializeSession(await loadSession(session._id), viewer._id);
}

// POST /api/tutoring/sessions/:id/cancel   { note }
export async function cancelSession(viewer, sessionId, body = {}, now = new Date()) {
  ensureStudent(viewer);
  const session = await loadSession(sessionId);
  const isTutor = String(session.tutor._id) === String(viewer._id);
  const isLearner = String(session.learner._id) === String(viewer._id);
  if (!isTutor && !isLearner) fail(403, "FORBIDDEN", "This is not your session.");
  if (!OPEN_STATUSES.includes(session.status)) fail(409, "NOT_OPEN", `This session is already ${session.status.toLowerCase()}.`);
  if (session.startsAt <= now) fail(409, "IN_THE_PAST", "A session that has started cannot be cancelled.");

  const note = String(body.note ?? "").trim().slice(0, 300);
  session.status = "Cancelled";
  session.cancelledBy = viewer._id;
  if (note) session.responseNote = note;
  await session.save();

  const other = isTutor ? session.learner : session.tutor;
  const me = isTutor ? session.tutor : session.learner;
  await safelyNotify(() =>
    notifyUser(other._id, {
      title: "Tutoring session cancelled",
      message: `${me.fullName} cancelled the ${session.courseCode} session on ${weekdayOf(session.date)} ${session.date}, ${PERIODS[session.period - 1].start}${note ? `: ${note}` : "."}`,
      type: "tutoringCancelled",
      link: "/tutoring?tab=sessions",
    })
  );

  return serializeSession(await loadSession(session._id), viewer._id);
}

/* ------------------------------------------- Step 5: reminders (a job) */

// Reminds both sides of an accepted session starting within the next 24 hours, once
export async function sendTutoringReminders(now = new Date()) {
  const due = await TutoringSession.find({
    status: "Accepted",
    reminderSentAt: { $exists: false },
    startsAt: { $gt: now, $lte: new Date(now.getTime() + 24 * HOUR) },
  })
    .populate("tutor", "fullName")
    .populate("learner", "fullName");

  for (const session of due) {
    const when = `${weekdayOf(session.date)} ${session.date}, ${PERIODS[session.period - 1].start}-${PERIODS[session.period - 1].end}`;
    for (const [to, other] of [
      [session.tutor, session.learner],
      [session.learner, session.tutor],
    ]) {
      await safelyNotify(() =>
        notifyUser(to._id, {
          title: "Tutoring session tomorrow",
          message: `Reminder: ${session.courseCode} tutoring with ${other.fullName} on ${when}.`,
          type: "tutoringReminder",
          link: "/tutoring?tab=sessions",
        })
      );
    }
    session.reminderSentAt = now;
    await session.save();
  }
  return due.length;
}

/* =======================================================================
| Part 3: did the session happen (flow step 6) and the rating (step 7)
======================================================================= */

// Each side confirms within this time; after it, one answer is enough
export const CONFIRM_HOURS = 48;
// The learner can rate a completed session for this many days
export const RATING_DAYS = 14;
// A student who misses this many sessions is reported to the Coordinator
export const NO_SHOW_LIMIT = 2;
// A tutor is flagged when the average of their last LOW_RATING.last ratings is
// below LOW_RATING.below, once they have at least LOW_RATING.min ratings
export const LOW_RATING = { below: 3, min: 3, last: 5 };

const whenText = (session) =>
  `${weekdayOf(session.date)} ${session.date}, ${PERIODS[session.period - 1].start}-${PERIODS[session.period - 1].end}`;

// Hours, sessions and the average rating of one tutor, from completed sessions
async function tutorRecord(tutorId) {
  const stats = await tutorStats([new mongoose.Types.ObjectId(String(tutorId))]);
  return stats.get(String(tutorId)) ?? { sessions: 0, hours: 0, rating: null, ratings: 0 };
}

// Counts the student's no-shows and tells the Coordinator from the NO_SHOW_LIMIT-th one on
async function reportNoShow(session) {
  const absentId = session.noShowBy;
  if (!absentId) return;
  const count = await TutoringSession.countDocuments({ status: "No-show", noShowBy: absentId });
  const absent = await User.findById(absentId).select("fullName studentId").lean();
  const asTutor = String(absentId) === String(session.tutor._id ?? session.tutor);

  await safelyNotify(() =>
    notifyUser(absentId, {
      title: "Marked absent from a tutoring session",
      message: `You were marked absent from the ${session.courseCode} session on ${whenText(session)}.${
        count >= NO_SHOW_LIMIT ? " The coordinator has been told about your missed sessions." : ` After ${NO_SHOW_LIMIT} missed sessions the coordinator is told.`
      }`,
      type: "tutoringNoShow",
      link: "/tutoring?tab=sessions",
    })
  );

  if (count >= NO_SHOW_LIMIT) {
    await safelyNotify(() =>
      notifyActiveCoordinators({
        title: "Repeated tutoring no-shows",
        message: `${absent.fullName} (${absent.studentId}) has missed ${count} tutoring sessions as a ${asTutor ? "tutor" : "learner"}, most recently ${session.courseCode} on ${session.date}.`,
        type: "tutoringNoShowAlert",
        link: "/tutoring/applications",
      })
    );
  }
}

/*
| Turns the two answers into the outcome. "held" means "it took place";
| "absent" means "the other student did not come".
|   both held                       -> Completed
|   one says the other was absent   -> No-show of the other
|   each says the other was absent  -> No-show, nobody blamed
| With only one answer after CONFIRM_HOURS, that answer decides alone.
*/
async function settleSession(session, now) {
  const tutorId = session.tutor._id ?? session.tutor;
  const learnerId = session.learner._id ?? session.learner;
  const t = session.tutorConfirmation;
  const l = session.learnerConfirmation;

  if ((t === "held" || !t) && (l === "held" || !l)) {
    session.status = "Completed";
    session.completedAt = now;
  } else {
    session.status = "No-show";
    session.completedAt = now;
    if (t === "absent" && l !== "absent") session.noShowBy = learnerId;
    else if (l === "absent" && t !== "absent") session.noShowBy = tutorId;
  }
  await session.save();
  await updateAssignments(session, now);

  if (session.status === "Completed") {
    await safelyNotify(() =>
      notifyUser(learnerId, {
        title: "Rate your tutoring session",
        message: `Your ${session.courseCode} session on ${whenText(session)} is complete. Tell us how it went.`,
        type: "tutoringRate",
        link: "/tutoring?tab=sessions",
      })
    );
    await safelyNotify(() =>
      notifyUser(tutorId, {
        title: "Tutoring hours logged",
        message: `${SESSION_HOURS} hours were added to your tutoring record for ${session.courseCode} on ${session.date}.`,
        type: "tutoringHours",
        link: "/tutoring?tab=tutor",
      })
    );
  } else {
    await reportNoShow(session);
  }
}

// POST /api/tutoring/sessions/:id/confirm   { held: true | false }
export async function confirmSession(viewer, sessionId, body = {}, now = new Date()) {
  ensureStudent(viewer);
  const session = await loadSession(sessionId);
  const isTutor = String(session.tutor._id) === String(viewer._id);
  const isLearner = String(session.learner._id) === String(viewer._id);
  if (!isTutor && !isLearner) fail(403, "FORBIDDEN", "This is not your session.");
  if (session.status !== "Accepted") fail(409, "NOT_CONFIRMABLE", `This session is already ${session.status.toLowerCase()}.`);
  if (session.endsAt > now) fail(409, "NOT_ENDED", "You can confirm the session after it ends.");
  if (typeof body.held !== "boolean") fail(400, "INVALID_ANSWER", "Say whether the session took place.");

  const field = isTutor ? "tutorConfirmation" : "learnerConfirmation";
  if (session[field]) fail(409, "ALREADY_CONFIRMED", "You already answered for this session.");
  session[field] = body.held ? "held" : "absent";

  if (session.tutorConfirmation && session.learnerConfirmation) {
    await settleSession(session, now);
  } else {
    await session.save();
    const me = isTutor ? session.tutor : session.learner;
    const other = isTutor ? session.learner : session.tutor;
    await safelyNotify(() =>
      notifyUser(other._id, {
        title: "Did your tutoring session take place?",
        message: `${me.fullName} answered for the ${session.courseCode} session on ${whenText(session)}. Please confirm too; otherwise their answer counts after ${CONFIRM_HOURS} hours.`,
        type: "tutoringConfirm",
        link: "/tutoring?tab=sessions",
      })
    );
  }

  return serializeSession(await loadSession(session._id), viewer._id);
}

// Flags the tutor for the Coordinator when their recent ratings are low
async function checkLowRatings(tutorId) {
  const recent = await TutoringSession.find({ tutor: tutorId, status: "Completed", rating: { $exists: true } })
    .sort({ ratedAt: -1 })
    .limit(LOW_RATING.last)
    .select("rating")
    .lean();
  if (recent.length < LOW_RATING.min) return false;
  const average = recent.reduce((sum, s) => sum + s.rating, 0) / recent.length;
  if (average >= LOW_RATING.below) return false;

  const profile = await TutorProfile.findOne({ student: tutorId });
  if (!profile || profile.lowRatingFlaggedAt) return false;
  profile.lowRatingFlaggedAt = new Date();
  await profile.save();

  const tutor = await User.findById(tutorId).select("fullName studentId").lean();
  await safelyNotify(() =>
    notifyActiveCoordinators({
      title: "Tutor with low ratings",
      message: `${tutor.fullName} (${tutor.studentId}) has an average of ${average.toFixed(1)} / 5 over their last ${recent.length} rated sessions.`,
      type: "tutorLowRating",
      link: "/tutoring/applications",
    })
  );
  return true;
}

// POST /api/tutoring/sessions/:id/rate   { rating: 1-5, comment }
export async function rateSession(viewer, sessionId, body = {}, now = new Date()) {
  ensureStudent(viewer);
  const session = await loadSession(sessionId);
  if (String(session.learner._id) !== String(viewer._id)) fail(403, "FORBIDDEN", "Only the learner can rate this session.");
  if (session.status !== "Completed") fail(409, "NOT_COMPLETED", "Only completed sessions can be rated.");
  if (session.rating) fail(409, "ALREADY_RATED", "You already rated this session.");
  if (now.getTime() - (session.completedAt ?? session.endsAt).getTime() > RATING_DAYS * 24 * HOUR) {
    fail(409, "RATING_CLOSED", `Sessions can be rated for ${RATING_DAYS} days after they are completed.`);
  }

  const rating = Number(body.rating);
  if (!Number.isInteger(rating) || rating < 1 || rating > 5) fail(400, "INVALID_RATING", "Choose a rating from 1 to 5.");
  const comment = String(body.comment ?? "").trim();
  if (comment.length > 500) fail(400, "COMMENT_TOO_LONG", "The comment can be at most 500 characters.");
  if (rating <= 2 && !comment) fail(400, "COMMENT_REQUIRED", "Please say what went wrong, so the tutor can improve.");

  session.rating = rating;
  session.ratingComment = comment || undefined;
  session.ratedAt = now;
  await session.save();

  await safelyNotify(() =>
    notifyUser(session.tutor._id, {
      title: "New rating for your tutoring",
      message: `${session.learner.fullName} rated the ${session.courseCode} session on ${session.date} ${rating} / 5${comment ? `: "${comment}"` : "."}`,
      type: "tutoringRated",
      link: "/tutoring?tab=sessions",
    })
  );
  await checkLowRatings(session.tutor._id);

  return serializeSession(await loadSession(session._id), viewer._id);
}

// GET /api/tutoring/me/tutor (record part): this tutor's hours, sessions and ratings
export async function getTutorRecord(tutorId) {
  const [record, recent, noShows] = await Promise.all([
    tutorRecord(tutorId),
    TutoringSession.find({ tutor: tutorId, status: "Completed" })
      .populate("learner", "fullName")
      .sort({ startsAt: -1 })
      .limit(5)
      .lean(),
    TutoringSession.countDocuments({ status: "No-show", noShowBy: tutorId }),
  ]);
  return {
    ...record,
    noShows,
    recent: recent.map((s) => ({
      id: String(s._id),
      courseCode: s.courseCode,
      date: s.date,
      learner: s.learner?.fullName ?? "",
      rating: s.rating ?? null,
      comment: s.ratingComment ?? "",
    })),
  };
}

/*
| The tutoring certificate (feature 4, official documents). What a tutor has done, written out for the
| certificate's wording: only completed sessions count, as on the tutor's own record.
*/
export async function hasTutored(tutorId) {
  const [approved, completed] = await Promise.all([
    TutorProfile.exists({ student: tutorId, "courses.status": "Approved" }),
    TutoringSession.exists({ tutor: tutorId, status: "Completed" }),
  ]);
  return Boolean(approved && completed);
}

export async function tutoringCertificateFacts(tutorId) {
  const record = await tutorRecord(tutorId);
  const byCourse = await TutoringSession.aggregate([
    { $match: { tutor: new mongoose.Types.ObjectId(String(tutorId)), status: "Completed" } },
    { $group: { _id: "$courseCode", course: { $first: "$course" } } },
    { $sort: { _id: 1 } },
  ]);
  const names = new Map((await Course.find({ _id: { $in: byCourse.map((c) => c.course) } }).select("name").lean()).map((c) => [String(c._id), c.name]));
  return {
    tutoringCourses: byCourse.map((c) => (names.get(String(c.course)) ? `${c._id} (${names.get(String(c.course))})` : c._id)).join(", "),
    tutoringSessions: String(record.sessions),
    tutoringHours: String(record.hours),
    tutoringRating: record.rating ? `${record.rating} out of 5 from ${record.ratings} ${record.ratings === 1 ? "rating" : "ratings"}` : "not rated yet",
  };
}

/* ---------------------------------------- Step 6-7: the Coordinator's view */

// GET /api/tutoring/coordinator/attention
// Tutors flagged for low ratings and students with repeated no-shows
export async function listTutoringAttention(viewer) {
  ensureCoordinator(viewer);

  const flagged = await TutorProfile.find({ lowRatingFlaggedAt: { $exists: true, $ne: null } })
    .populate("student", "fullName studentId email major currentSemester gpa")
    .lean();
  const lowRated = await Promise.all(
    flagged
      .filter((p) => p.student)
      .map(async (p) => {
        const ratings = await TutoringSession.find({ tutor: p.student._id, status: "Completed", rating: { $exists: true } })
          .populate("learner", "fullName")
          .sort({ ratedAt: -1 })
          .limit(LOW_RATING.last)
          .lean();
        return {
          profileId: String(p._id),
          student: personSummary(p.student),
          flaggedAt: p.lowRatingFlaggedAt,
          record: await tutorRecord(p.student._id),
          recentAverage: ratings.length ? Math.round((ratings.reduce((s, r) => s + r.rating, 0) / ratings.length) * 10) / 10 : null,
          ratings: ratings.map((r) => ({
            id: String(r._id),
            courseCode: r.courseCode,
            date: r.date,
            learner: r.learner?.fullName ?? "",
            rating: r.rating,
            comment: r.ratingComment ?? "",
          })),
        };
      })
  );

  const missed = await TutoringSession.aggregate([
    { $match: { status: "No-show", noShowBy: { $ne: null } } },
    { $sort: { startsAt: -1 } },
    { $group: { _id: "$noShowBy", count: { $sum: 1 }, sessions: { $push: { id: "$_id", tutor: "$tutor", courseCode: "$courseCode", date: "$date" } } } },
    { $match: { count: { $gte: NO_SHOW_LIMIT } } },
  ]);
  const users = await User.find({ _id: { $in: missed.map((m) => m._id) } }).select("fullName studentId email major currentSemester gpa").lean();
  const byId = new Map(users.map((u) => [String(u._id), u]));
  const noShows = missed
    .filter((m) => byId.has(String(m._id)))
    .map((m) => ({
      student: personSummary(byId.get(String(m._id))),
      count: m.count,
      sessions: m.sessions.slice(0, 5).map((s) => ({
        id: String(s.id),
        courseCode: s.courseCode,
        date: s.date,
        role: String(s.tutor) === String(m._id) ? "tutor" : "learner",
      })),
    }))
    .sort((a, b) => b.count - a.count);

  return { lowRated, noShows, rules: { noShowLimit: NO_SHOW_LIMIT, lowRating: LOW_RATING } };
}

const FOLLOW_UP_DEFAULT = "The coordinator reviewed your recent ratings. Please keep working on your sessions.";

// POST /api/tutoring/coordinator/applications/:profileId/clear-flag   { note }
// The Coordinator has followed up with the tutor; the flag comes back if ratings stay low
export async function clearLowRatingFlag(viewer, profileId, body = {}) {
  ensureCoordinator(viewer);
  if (!isId(profileId)) fail(404, "NOT_FOUND", "Tutor not found.");
  const profile = await TutorProfile.findById(profileId);
  if (!profile) fail(404, "NOT_FOUND", "Tutor not found.");
  if (!profile.lowRatingFlaggedAt) fail(409, "NOT_FLAGGED", "This tutor is not flagged.");

  const note = String(body.note ?? "").trim().slice(0, 500) || FOLLOW_UP_DEFAULT;
  profile.lowRatingFlaggedAt = undefined;
  profile.followUp = { note, sentAt: new Date() };
  await profile.save();

  await safelyNotify(() =>
    notifyUser(profile.student, {
      title: "Message from the coordinator about your tutoring",
      message: note,
      type: "tutorLowRatingReviewed",
      link: "/tutoring?tab=tutor",
    })
  );
  return { profileId: String(profile._id) };
}

/* ---------------------------------------------- Step 6: after sessions (a job) */

/*
| Runs with the reminders:
|  - requests nobody answered before the start time are closed;
|  - both sides of an accepted session that just ended are asked to confirm it;
|  - a session with one answer after CONFIRM_HOURS is settled on that answer.
*/
export async function closeTutoringSessions(now = new Date()) {
  const expired = await TutoringSession.find({ status: "Requested", startsAt: { $lte: now } });
  for (const session of expired) {
    session.status = "Declined";
    session.responseNote = "The tutor did not answer before the session time.";
    session.respondedAt = now;
    await session.save();
    await safelyNotify(() =>
      notifyUser(session.learner, {
        title: "Tutoring request expired",
        message: `Your ${session.courseCode} request for ${whenText(session)} was not answered in time. Please book another time.`,
        type: "tutoringResponse",
        link: "/tutoring?tab=find",
      })
    );
  }

  const ended = await TutoringSession.find({ status: "Accepted", endsAt: { $lte: now }, confirmRequestSentAt: { $exists: false } })
    .populate("tutor", "fullName")
    .populate("learner", "fullName");
  for (const session of ended) {
    for (const [to, other, answered] of [
      [session.tutor, session.learner, session.tutorConfirmation],
      [session.learner, session.tutor, session.learnerConfirmation],
    ]) {
      if (answered) continue;
      await safelyNotify(() =>
        notifyUser(to._id, {
          title: "Did your tutoring session take place?",
          message: `Please confirm your ${session.courseCode} session with ${other.fullName} on ${whenText(session)}.`,
          type: "tutoringConfirm",
          link: "/tutoring?tab=sessions",
        })
      );
    }
    session.confirmRequestSentAt = now;
    await session.save();
  }

  const overdue = await TutoringSession.find({
    status: "Accepted",
    endsAt: { $lte: new Date(now.getTime() - CONFIRM_HOURS * HOUR) },
    $or: [{ tutorConfirmation: { $exists: true } }, { learnerConfirmation: { $exists: true } }],
  });
  for (const session of overdue) await settleSession(session, now);
  await notifyOverdueAssignments(now);

  return { expired: expired.length, asked: ended.length, settled: overdue.length };
}

/* =======================================================================
| Part 4: the Advisor assigns tutoring and follows progress (flow step 4)
======================================================================= */

export const ASSIGNMENT_SESSIONS = { min: 1, max: 10 };

// The student's sessions in the course since the assignment was made
async function assignmentProgress(assignment) {
  const sessions = await TutoringSession.find({
    learner: assignment.student._id ?? assignment.student,
    courseCode: assignment.courseCode,
    createdAt: { $gte: assignment.createdAt },
  })
    .populate("tutor", "fullName")
    .sort({ startsAt: 1 })
    .lean();
  const count = (status) => sessions.filter((s) => s.status === status).length;
  const missed = sessions.filter((s) => s.status === "No-show" && String(s.noShowBy) === String(assignment.student._id ?? assignment.student)).length;
  const now = Date.now();
  const awaiting = (s) => s.status === "Accepted" && s.endsAt.getTime() <= now;
  return {
    completed: count("Completed"),
    booked: sessions.filter((s) => OPEN_STATUSES.includes(s.status) && !awaiting(s)).length,
    awaiting: sessions.filter(awaiting).length,
    missed,
    sessions: sessions
      .filter((s) => ["Requested", "Accepted", "Completed", "No-show"].includes(s.status))
      .map((s) => ({
        id: String(s._id),
        date: s.date,
        start: PERIODS[s.period - 1].start,
        tutor: s.tutor?.fullName ?? "",
        status: awaiting(s) ? "Awaiting confirmation" : s.status,
        rating: s.rating ?? null,
      })),
  };
}

async function serializeAssignment(assignment, now = new Date()) {
  const progress = await assignmentProgress(assignment);
  const done = Boolean(assignment.completedAt) || progress.completed >= assignment.targetSessions;
  const state = !assignment.active && !done ? "Closed" : done ? "Completed" : assignment.dueDate && assignment.dueDate < now ? "Overdue" : "In progress";
  return {
    id: String(assignment._id),
    course: { code: assignment.courseCode, name: assignment.course?.name ?? "" },
    targetSessions: assignment.targetSessions,
    note: assignment.note ?? "",
    dueDate: assignment.dueDate ?? null,
    advisor: assignment.advisor?.fullName ? { fullName: assignment.advisor.fullName, email: assignment.advisor.email } : null,
    createdAt: assignment.createdAt,
    completedAt: assignment.completedAt ?? null,
    closedAt: assignment.closedAt ?? null,
    closeNote: assignment.closeNote ?? "",
    active: assignment.active,
    state,
    progress,
  };
}

function loadAssignments(filter) {
  return TutoringAssignment.find(filter)
    .populate("course", "name")
    .populate("advisor", "fullName email")
    .sort({ active: -1, createdAt: -1 })
    .lean();
}

// The Advisor of the student may change assignments; the Coordinator may look
async function loadAdvisedStudent(viewer, studentId, { write = false } = {}) {
  if (!["advisor", "coordinator"].includes(viewer?.role)) fail(403, "FORBIDDEN", "Only advisors and the coordinator can see tutoring assignments.");
  if (write && viewer.role !== "advisor") fail(403, "FORBIDDEN", "Only the student's advisor can assign tutoring.");
  if (!isId(studentId)) fail(404, "NOT_FOUND", "Student not found.");
  const student = await User.findOne({ _id: studentId, role: "student" }).select("fullName studentId email assignedAdvisor").lean();
  if (!student) fail(404, "NOT_FOUND", "Student not found.");
  if (viewer.role === "advisor" && String(student.assignedAdvisor) !== String(viewer._id)) {
    fail(403, "NOT_YOUR_STUDENT", "You can only assign tutoring to your own students.");
  }
  return student;
}

// GET /api/tutoring/students/:studentId/assignments
export async function getStudentTutoring(viewer, studentId, now = new Date()) {
  const student = await loadAdvisedStudent(viewer, studentId);
  const [assignments, needs, profiles] = await Promise.all([
    loadAssignments({ student: student._id }),
    coursesNeedingHelp(student._id),
    TutorProfile.find({ student: { $ne: student._id }, "courses.status": "Approved" }).select("student courses").populate("courses.course", "name").lean(),
  ]);

  // Every course with at least one approved tutor, marking the ones the student needs help in
  const reasons = new Map(needs.map((n) => [n.code, n.reason]));
  const options = new Map();
  for (const p of profiles) {
    for (const c of p.courses) {
      if (c.status !== "Approved") continue;
      const entry = options.get(c.courseCode) ?? { code: c.courseCode, name: c.course?.name ?? "", tutors: 0, reason: reasons.get(c.courseCode) ?? null };
      entry.tutors += 1;
      options.set(c.courseCode, entry);
    }
  }
  const noTutors = needs.filter((n) => !options.has(n.code)).map((n) => n.code);

  return {
    student: { id: String(student._id), fullName: student.fullName, studentId: student.studentId },
    canAssign: viewer.role === "advisor",
    rules: { sessions: ASSIGNMENT_SESSIONS },
    assignments: await Promise.all(assignments.map((a) => serializeAssignment(a, now))),
    courses: [...options.values()].sort((a, b) => Boolean(b.reason) - Boolean(a.reason) || a.code.localeCompare(b.code)),
    noTutors,
  };
}

// POST /api/tutoring/students/:studentId/assignments   { courseCode, targetSessions, dueDate, note }
export async function assignTutoring(viewer, studentId, body = {}, now = new Date()) {
  const student = await loadAdvisedStudent(viewer, studentId, { write: true });
  const code = String(body.courseCode ?? "").trim();
  if (!code) fail(400, "COURSE_REQUIRED", "Choose a course.");
  const course = await Course.findOne({ code }).select("_id code name").lean();
  if (!course) fail(404, "NOT_FOUND", `${code} was not found.`);
  const hasTutor = await TutorProfile.exists({ student: { $ne: student._id }, courses: { $elemMatch: { courseCode: code, status: "Approved" } } });
  if (!hasTutor) fail(409, "NO_TUTORS", `There are no approved tutors for ${code} yet.`);

  const target = Number(body.targetSessions);
  if (!Number.isInteger(target) || target < ASSIGNMENT_SESSIONS.min || target > ASSIGNMENT_SESSIONS.max) {
    fail(400, "INVALID_TARGET", `The number of sessions must be from ${ASSIGNMENT_SESSIONS.min} to ${ASSIGNMENT_SESSIONS.max}.`);
  }

  let dueDate;
  if (body.dueDate) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(String(body.dueDate))) fail(400, "INVALID_DATE", "Choose a valid due date.");
    // The end of that day in Cairo
    dueDate = new Date(parseCairoDate(String(body.dueDate)).getTime() + 24 * HOUR - 1);
    if (dueDate <= now) fail(400, "INVALID_DATE", "The due date must be in the future.");
  }

  const note = String(body.note ?? "").trim();
  if (note.length > 500) fail(400, "NOTE_TOO_LONG", "The note can be at most 500 characters.");

  if (await TutoringAssignment.exists({ student: student._id, courseCode: code, active: true })) {
    fail(409, "ALREADY_ASSIGNED", `${student.fullName} already has open tutoring for ${code}.`);
  }

  const assignment = await TutoringAssignment.create({
    student: student._id,
    advisor: viewer._id,
    course: course._id,
    courseCode: code,
    targetSessions: target,
    note: note || undefined,
    dueDate,
  });

  const advisor = await User.findById(viewer._id).select("fullName").lean();
  await safelyNotify(() =>
    notifyUser(student._id, {
      title: "Your advisor recommends tutoring",
      message: `${advisor.fullName} asked you to attend ${target} tutoring ${target === 1 ? "session" : "sessions"} in ${code}${
        dueDate ? ` by ${cairoDateString(dueDate)}` : ""
      }${note ? `: ${note}` : "."}`,
      type: "tutoringAssigned",
      link: "/tutoring?tab=find",
    })
  );

  const [saved] = await loadAssignments({ _id: assignment._id });
  return serializeAssignment(saved, now);
}

// POST /api/tutoring/assignments/:id/close   { note }
export async function closeAssignment(viewer, assignmentId, body = {}, now = new Date()) {
  if (viewer?.role !== "advisor") fail(403, "FORBIDDEN", "Only the student's advisor can close tutoring.");
  if (!isId(assignmentId)) fail(404, "NOT_FOUND", "Assignment not found.");
  const assignment = await TutoringAssignment.findById(assignmentId);
  if (!assignment) fail(404, "NOT_FOUND", "Assignment not found.");
  await loadAdvisedStudent(viewer, assignment.student, { write: true });
  if (!assignment.active) fail(409, "NOT_ACTIVE", "This assignment is already closed.");

  assignment.active = false;
  assignment.closedAt = now;
  assignment.closedBy = viewer._id;
  const note = String(body.note ?? "").trim().slice(0, 300);
  if (note) assignment.closeNote = note;
  await assignment.save();

  await safelyNotify(() =>
    notifyUser(assignment.student, {
      title: "Tutoring no longer required",
      message: `Your advisor closed the ${assignment.courseCode} tutoring${note ? `: ${note}` : "."}`,
      type: "tutoringAssignmentClosed",
      link: "/tutoring?tab=find",
    })
  );

  const [saved] = await loadAssignments({ _id: assignment._id });
  return serializeAssignment(saved, now);
}

// GET /api/tutoring/me/assignments
export async function listMyAssignments(viewer, now = new Date()) {
  ensureStudent(viewer);
  const assignments = await loadAssignments({ student: viewer._id, $or: [{ active: true }, { completedAt: { $exists: true } }] });
  return { assignments: await Promise.all(assignments.map((a) => serializeAssignment(a, now))) };
}

/*
| Called when a session is settled: completing the target tells the Advisor (once),
| and a session the student missed in an assigned course tells the Advisor too.
*/
async function updateAssignments(session, now) {
  const learnerId = session.learner._id ?? session.learner;
  const assignment = await TutoringAssignment.findOne({ student: learnerId, courseCode: session.courseCode, active: true, createdAt: { $lte: session.createdAt } });
  if (!assignment) return;
  const learner = await User.findById(learnerId).select("fullName studentId").lean();

  if (session.status === "No-show" && String(session.noShowBy) === String(learnerId)) {
    await safelyNotify(() =>
      notifyUser(assignment.advisor, {
        title: "Student missed assigned tutoring",
        message: `${learner.fullName} (${learner.studentId}) missed a ${session.courseCode} tutoring session on ${session.date}.`,
        type: "tutoringAssignmentMissed",
        link: `/students/${learner.studentId}?tab=tutoring`,
      })
    );
    return;
  }

  if (session.status !== "Completed" || assignment.completedAt) return;
  const { completed } = await assignmentProgress(assignment);
  if (completed < assignment.targetSessions) return;

  assignment.completedAt = now;
  assignment.active = false;
  await assignment.save();
  await safelyNotify(() =>
    notifyUser(assignment.advisor, {
      title: "Assigned tutoring completed",
      message: `${learner.fullName} (${learner.studentId}) attended all ${assignment.targetSessions} ${session.courseCode} tutoring sessions you assigned.`,
      type: "tutoringAssignmentDone",
      link: `/students/${learner.studentId}?tab=tutoring`,
    })
  );
}

// Part of the sessions job: tells the Advisor once when an assignment's due date passed unmet
export async function notifyOverdueAssignments(now = new Date()) {
  const due = await TutoringAssignment.find({ active: true, dueDate: { $lt: now }, overdueNotifiedAt: { $exists: false } }).populate(
    "student",
    "fullName studentId"
  );
  for (const assignment of due) {
    const { completed } = await assignmentProgress(assignment);
    await safelyNotify(() =>
      notifyUser(assignment.advisor, {
        title: "Assigned tutoring is overdue",
        message: `${assignment.student.fullName} (${assignment.student.studentId}) attended ${completed} of ${assignment.targetSessions} ${assignment.courseCode} tutoring sessions by the due date.`,
        type: "tutoringAssignmentOverdue",
        link: `/students/${assignment.student.studentId}?tab=tutoring`,
      })
    );
    assignment.overdueNotifiedAt = now;
    await assignment.save();
  }
  return due.length;
}

/* =======================================================================
| Part 5: the Coordinator's overview (flow step 8)
======================================================================= */

// A course is short of tutors above this many students needing help per tutor
export const STUDENTS_PER_TUTOR = 5;
const SEASON_ORDER = { Winter: 0, "First Makeup": 1, Spring: 2, "Second Makeup": 3, Summer: 4 };
const termRank = (academicYear, season) => Number(String(academicYear).slice(0, 4)) * 10 + (SEASON_ORDER[season] ?? 0);
const average = (values) => (values.length ? Math.round((values.reduce((s, v) => s + v, 0) / values.length) * 100) / 100 : null);
const percent = (part, whole) => (whole ? Math.round((part / whole) * 100) : null);

// Per course: students who failed it and have not passed since (and whether they are repeating now)
async function demandByCourse() {
  const rows = await AcademicRecord.aggregate([
    { $group: { _id: { student: "$student", code: "$courseCode" }, statuses: { $addToSet: "$status" } } },
    { $match: { statuses: { $in: ["failed", "unattended"] }, "statuses.0": { $exists: true } } },
    { $match: { statuses: { $ne: "passed" } } },
    {
      $group: {
        _id: "$_id.code",
        needing: { $sum: 1 },
        repeating: { $sum: { $cond: [{ $in: ["inProgress", "$statuses"] }, 1, 0] } },
      },
    },
  ]);
  return new Map(rows.map((r) => [r._id, { needing: r.needing, repeating: r.repeating }]));
}

/*
| Impact: students who failed a course and later got a grade in it again. Those who
| completed a tutoring session in that course between the two attempts are compared
| with those who did not: how many passed, and the average grade points (lower is better).
*/
async function tutoringImpact() {
  const [records, terms, sessions] = await Promise.all([
    AcademicRecord.find({ status: { $in: ["failed", "unattended", "passed"] } })
      .select("student courseCode academicYear season status gradePoints")
      .lean(),
    AcademicTerm.find().select("academicYear season termStart termEnd").lean(),
    TutoringSession.find({ status: "Completed" }).select("learner courseCode startsAt").lean(),
  ]);
  const termOf = new Map(terms.map((t) => [`${t.academicYear}|${t.season}`, t]));

  const attempts = new Map();
  for (const r of records) {
    const key = `${r.student}|${r.courseCode}`;
    if (!attempts.has(key)) attempts.set(key, []);
    attempts.get(key).push(r);
  }
  const tutoredAt = new Map();
  for (const s of sessions) {
    const key = `${s.learner}|${s.courseCode}`;
    if (!tutoredAt.has(key)) tutoredAt.set(key, []);
    tutoredAt.get(key).push(s.startsAt);
  }

  const groups = { attended: [], notAttended: [] };
  const courses = new Map();
  for (const [key, list] of attempts) {
    list.sort((a, b) => termRank(a.academicYear, a.season) - termRank(b.academicYear, b.season));
    const failIndex = list.findIndex((r) => r.status !== "passed");
    if (failIndex < 0) continue;
    const fail = list[failIndex];
    const retake = list.slice(failIndex + 1).find((r) => termRank(r.academicYear, r.season) > termRank(fail.academicYear, fail.season) && typeof r.gradePoints === "number");
    if (!retake) continue;

    const from = termOf.get(`${fail.academicYear}|${fail.season}`)?.termStart;
    const to = termOf.get(`${retake.academicYear}|${retake.season}`)?.termEnd;
    const attended = Boolean(from && to && (tutoredAt.get(key) ?? []).some((d) => d >= from && d <= to));
    const outcome = { passed: retake.status === "passed", gradePoints: retake.gradePoints };
    groups[attended ? "attended" : "notAttended"].push(outcome);

    const code = key.split("|")[1];
    if (!courses.has(code)) courses.set(code, { attended: [], notAttended: [] });
    courses.get(code)[attended ? "attended" : "notAttended"].push(outcome);
  }

  const summarise = (list) => ({
    students: list.length,
    passRate: percent(list.filter((o) => o.passed).length, list.length),
    averageGradePoints: average(list.map((o) => o.gradePoints)),
  });

  return {
    attended: summarise(groups.attended),
    notAttended: summarise(groups.notAttended),
    courses: [...courses.entries()]
      .filter(([, g]) => g.attended.length > 0)
      .map(([code, g]) => ({ code, attended: summarise(g.attended), notAttended: summarise(g.notAttended) }))
      .sort((a, b) => b.attended.students - a.attended.students || a.code.localeCompare(b.code)),
  };
}

// GET /api/tutoring/coordinator/overview
export async function getTutoringOverview(viewer, now = new Date()) {
  ensureCoordinator(viewer);

  const [profiles, demand, sessionCounts, assignments, noShowsByTutor, completedByTutor] = await Promise.all([
    TutorProfile.find({ "courses.0": { $exists: true } }).populate("student", "fullName studentId active").lean(),
    demandByCourse(),
    TutoringSession.aggregate([{ $group: { _id: "$status", count: { $sum: 1 }, rating: { $avg: "$rating" } } }]),
    TutoringAssignment.aggregate([{ $group: { _id: { code: "$courseCode", active: "$active" }, count: { $sum: 1 } } }]),
    TutoringSession.aggregate([
      { $match: { status: "No-show", $expr: { $eq: ["$noShowBy", "$tutor"] } } },
      { $group: { _id: "$tutor", count: { $sum: 1 } } },
    ]),
    TutoringSession.aggregate([
      { $match: { status: "Completed" } },
      { $group: { _id: "$tutor", sessions: { $sum: 1 }, rating: { $avg: "$rating" }, ratings: { $sum: { $cond: [{ $ifNull: ["$rating", false] }, 1, 0] } }, learners: { $addToSet: "$learner" } } },
    ]),
  ]);

  const active = profiles.filter((p) => p.student && p.student.active !== false);
  const status = Object.fromEntries(sessionCounts.map((r) => [r._id, r]));
  const completed = status.Completed?.count ?? 0;
  const noShows = status["No-show"]?.count ?? 0;
  const ratingRow = await TutoringSession.aggregate([
    { $match: { status: "Completed", rating: { $exists: true } } },
    { $group: { _id: null, rating: { $avg: "$rating" }, count: { $sum: 1 } } },
  ]);

  // Demand vs supply per course
  const supply = new Map();
  for (const p of active) {
    for (const c of p.courses) {
      const entry = supply.get(c.courseCode) ?? { tutors: 0, pending: 0 };
      if (c.status === "Approved") entry.tutors += 1;
      if (c.status === "Pending") entry.pending += 1;
      supply.set(c.courseCode, entry);
    }
  }
  const openAssignments = new Map(assignments.filter((a) => a._id.active).map((a) => [a._id.code, a.count]));
  const codes = [...new Set([...demand.keys(), ...supply.keys()])];
  const names = new Map((await Course.find({ code: { $in: codes } }).select("code name").lean()).map((c) => [c.code, c.name]));

  const courses = codes
    .map((code) => {
      const d = demand.get(code) ?? { needing: 0, repeating: 0 };
      const s = supply.get(code) ?? { tutors: 0, pending: 0 };
      const perTutor = s.tutors ? Math.round((d.needing / s.tutors) * 10) / 10 : null;
      const state = !d.needing ? "No demand" : !s.tutors ? "No tutors" : perTutor > STUDENTS_PER_TUTOR ? "Short" : "Covered";
      return {
        code,
        name: names.get(code) ?? "",
        needing: d.needing,
        repeating: d.repeating,
        assignments: openAssignments.get(code) ?? 0,
        tutors: s.tutors,
        pending: s.pending,
        perTutor,
        state,
      };
    })
    .sort((a, b) => {
      const order = { "No tutors": 0, Short: 1, Covered: 2, "No demand": 3 };
      return order[a.state] - order[b.state] || b.needing - a.needing || a.code.localeCompare(b.code);
    });

  // Top tutors by hours, then rating
  const byId = new Map(active.map((p) => [String(p.student._id), p]));
  const missed = new Map(noShowsByTutor.map((r) => [String(r._id), r.count]));
  const topTutors = completedByTutor
    .filter((r) => byId.has(String(r._id)))
    .map((r) => {
      const p = byId.get(String(r._id));
      return {
        id: String(r._id),
        fullName: p.student.fullName,
        studentId: p.student.studentId,
        courses: p.courses.filter((c) => c.status === "Approved").map((c) => c.courseCode).sort(),
        sessions: r.sessions,
        hours: r.sessions * SESSION_HOURS,
        rating: r.rating ? Math.round(r.rating * 10) / 10 : null,
        ratings: r.ratings,
        learners: r.learners.length,
        missed: missed.get(String(r._id)) ?? 0,
        flagged: Boolean(p.lowRatingFlaggedAt),
      };
    })
    .sort((a, b) => b.hours - a.hours || (b.rating ?? 0) - (a.rating ?? 0))
    .slice(0, 10);

  return {
    rules: { studentsPerTutor: STUDENTS_PER_TUTOR, sessionHours: SESSION_HOURS },
    totals: {
      tutors: active.filter((p) => p.courses.some((c) => c.status === "Approved")).length,
      pendingApplications: active.filter((p) => p.courses.some((c) => c.status === "Pending")).length,
      completedSessions: completed,
      hours: completed * SESSION_HOURS,
      rating: ratingRow[0] ? Math.round(ratingRow[0].rating * 10) / 10 : null,
      ratings: ratingRow[0]?.count ?? 0,
      noShowRate: percent(noShows, completed + noShows),
      openRequests: status.Requested?.count ?? 0,
      activeAssignments: assignments.filter((a) => a._id.active).reduce((s, a) => s + a.count, 0),
      coursesWithoutTutors: courses.filter((c) => c.state === "No tutors").length,
    },
    courses,
    topTutors,
    impact: await tutoringImpact(),
  };
}

// GET /api/tutoring/coordinator/candidates?course=
// Strong students who could tutor the course and have not applied for it yet
export async function listTutorCandidates(viewer, courseCode) {
  ensureCoordinator(viewer);
  const code = String(courseCode ?? "").trim();
  if (!code) fail(400, "COURSE_REQUIRED", "Choose a course.");

  const records = await AcademicRecord.find({ courseCode: code, status: "passed", grade: { $in: TUTOR_GRADES } })
    .select("student grade")
    .lean();
  const best = new Map();
  for (const r of records) {
    const current = best.get(String(r.student));
    if (!current || gradeRank(r.grade) < gradeRank(current)) best.set(String(r.student), r.grade);
  }

  const [users, profiles, invitations] = await Promise.all([
    User.find({ _id: { $in: [...best.keys()] }, role: "student", active: { $ne: false }, academicStanding: { $ne: "Probation" } })
      .select("fullName studentId email major currentSemester gpa")
      .lean(),
    TutorProfile.find({ student: { $in: [...best.keys()] } }).select("student courses").lean(),
    TutorInvitation.find({ courseCode: code, student: { $in: [...best.keys()] } }).select("student createdAt").lean(),
  ]);
  const applied = new Set(
    profiles.filter((p) => p.courses.some((c) => c.courseCode === code && c.status !== "Rejected")).map((p) => String(p.student))
  );
  const invitedAt = new Map(invitations.map((i) => [String(i.student), i.createdAt]));

  const candidates = users
    .filter((u) => typeof u.gpa === "number" && u.gpa <= TUTOR_MAX_GPA && !applied.has(String(u._id)))
    .map((u) => ({ ...personSummary(u), grade: best.get(String(u._id)), invitedAt: invitedAt.get(String(u._id)) ?? null }))
    .sort((a, b) => gradeRank(a.grade) - gradeRank(b.grade) || a.gpa - b.gpa || a.fullName.localeCompare(b.fullName))
    .slice(0, 10);

  const course = await Course.findOne({ code }).select("code name").lean();
  return { course: { code, name: course?.name ?? "" }, candidates };
}

// POST /api/tutoring/coordinator/invitations   { studentId, courseCode, note }
export async function inviteTutor(viewer, body = {}) {
  ensureCoordinator(viewer);
  const code = String(body.courseCode ?? "").trim();
  const { candidates, course } = await listTutorCandidates(viewer, code);
  const candidate = candidates.find((c) => c.id === String(body.studentId));
  if (!candidate) fail(409, "NOT_A_CANDIDATE", `This student cannot be invited to tutor ${code}.`);
  if (candidate.invitedAt) fail(409, "ALREADY_INVITED", `${candidate.fullName} was already invited to tutor ${code}.`);

  const note = String(body.note ?? "").trim().slice(0, 300);
  await TutorInvitation.create({ student: candidate.id, courseCode: code, invitedBy: viewer._id, note: note || undefined });
  await safelyNotify(() =>
    notifyUser(candidate.id, {
      title: `You are invited to tutor ${code}`,
      message: `The coordinator invites you to become a peer tutor for ${code}${course.name ? ` (${course.name})` : ""}, since you got ${candidate.grade} in it.${note ? ` ${note}` : ""}`,
      type: "tutorInvitation",
      link: "/tutoring?tab=tutor",
    })
  );
  return { studentId: candidate.id, courseCode: code };
}

/*
| Assign tutors (Advisor sidebar): the Advisor's own students, those who need help first.
| For each: the courses they failed and have not passed since (marking which have tutors)
| and their open tutoring assignments.
*/
// GET /api/tutoring/advisor/students
export async function listAdvisorTutoringStudents(viewer) {
  if (viewer?.role !== "advisor") fail(403, "FORBIDDEN", "Only advisors can assign tutoring.");
  const students = await User.find({ role: "student", assignedAdvisor: viewer._id, active: { $ne: false } })
    .select("fullName studentId email major currentSemester gpa academicStanding")
    .lean();
  const ids = students.map((s) => s._id);

  const [records, profiles, assignments] = await Promise.all([
    AcademicRecord.find({ student: { $in: ids } }).select("student courseCode status").lean(),
    TutorProfile.find({ "courses.status": "Approved" }).select("student courses").lean(),
    TutoringAssignment.find({ student: { $in: ids }, active: true }).select("student courseCode").lean(),
  ]);

  // Approved tutors per course (a student never counts as their own tutor)
  const tutorsByCourse = new Map();
  for (const p of profiles) {
    for (const c of p.courses) {
      if (c.status !== "Approved") continue;
      if (!tutorsByCourse.has(c.courseCode)) tutorsByCourse.set(c.courseCode, new Set());
      tutorsByCourse.get(c.courseCode).add(String(p.student));
    }
  }

  // Failed and not passed since, per student (same rule as coursesNeedingHelp)
  const perStudent = new Map();
  for (const r of records) {
    const key = String(r.student);
    if (!perStudent.has(key)) perStudent.set(key, new Map());
    const byCode = perStudent.get(key);
    const entry = byCode.get(r.courseCode) ?? { failed: false, passed: false, inProgress: false };
    if (r.status === "failed" || r.status === "unattended") entry.failed = true;
    if (r.status === "passed") entry.passed = true;
    if (r.status === "inProgress") entry.inProgress = true;
    byCode.set(r.courseCode, entry);
  }

  const openByStudent = new Map();
  for (const a of assignments) {
    const key = String(a.student);
    openByStudent.set(key, [...(openByStudent.get(key) ?? []), a.courseCode]);
  }

  const rows = students.map((s) => {
    const key = String(s._id);
    const needs = [...(perStudent.get(key) ?? new Map()).entries()]
      .filter(([, e]) => e.failed && !e.passed)
      .map(([code, e]) => {
        const tutors = tutorsByCourse.get(code) ?? new Set();
        return { code, reason: e.inProgress ? "Repeating this term" : "Failed", tutors: tutors.size - (tutors.has(key) ? 1 : 0) };
      })
      .sort((a, b) => a.code.localeCompare(b.code));
    const open = (openByStudent.get(key) ?? []).sort();
    // Courses that could still be assigned: needed, have a tutor, and not already open
    const assignable = needs.filter((n) => n.tutors > 0 && !open.includes(n.code)).length;
    return { ...personSummary(s), academicStanding: s.academicStanding ?? null, needs, openAssignments: open, assignable };
  });

  rows.sort((a, b) => b.assignable - a.assignable || b.needs.length - a.needs.length || a.fullName.localeCompare(b.fullName));
  return { students: rows };
}
