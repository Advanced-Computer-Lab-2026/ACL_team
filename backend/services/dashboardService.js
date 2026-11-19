import AcademicTerm from "../models/AcademicTerm.js";
import Course from "../models/Course.js";
import CourseOffering from "../models/CourseOffering.js";
import Notification from "../models/Notification.js";
import ScheduleTemplate from "../models/ScheduleTemplate.js";
import SchedulingPreference from "../models/SchedulingPreference.js";
import Slot from "../models/Slot.js";
import StudentSchedule from "../models/StudentSchedule.js";
import User from "../models/User.js";
import { findTermConflicts } from "../controllers/courseOfferingController.js";
import { CAIRO } from "../utils/cairoTime.js";
import { getAdvisingDeadlineReminders } from "./advisingDeadlineReminderService.js";
import { sumScheduleCourseCreditHours } from "../utils/scheduleCreditHours.js";

/*
| The numbers behind each role's dashboard. One function per role; each returns
| only what that role may see. Everything is read-only.
*/

const DAY_MS = 24 * 60 * 60 * 1000;
const WEEK_DAYS = ["Saturday", "Sunday", "Monday", "Tuesday", "Wednesday", "Thursday"];

const termLabel = (term) => `${term.season} ${term.academicYear}`;

// The term a dashboard talks about: the one in progress, else the next one, else the latest past one
export async function findWorkingTerm(now = new Date()) {
  const terms = await AcademicTerm.find()
    .select("academicYear season termStart termEnd advisingDeadline swapDeadline")
    .sort({ termStart: 1 })
    .lean();

  const inProgress = terms.filter((t) => t.termStart <= now && t.termEnd >= now).pop();
  if (inProgress) return { term: inProgress, phase: "in progress" };

  const upcoming = terms.find((t) => t.termStart > now);
  if (upcoming) return { term: upcoming, phase: "upcoming" };

  const latest = terms[terms.length - 1];
  return latest ? { term: latest, phase: "ended" } : { term: null, phase: null };
}

function termSummary({ term, phase }, now) {
  if (!term) return null;

  const total = term.termEnd - term.termStart;
  const done = Math.min(Math.max(now - term.termStart, 0), total);

  return {
    id: String(term._id),
    label: termLabel(term),
    phase,
    start: term.termStart,
    end: term.termEnd,
    progressPercent: phase === "in progress" && total > 0 ? Math.round((done / total) * 100) : phase === "ended" ? 100 : 0,
    daysUntilStart: phase === "upcoming" ? Math.ceil((term.termStart - now) / DAY_MS) : 0,
    daysLeft: phase === "in progress" ? Math.max(Math.ceil((term.termEnd - now) / DAY_MS), 0) : 0,
    swapDeadline: term.swapDeadline ?? null,
    advisingDeadline: term.advisingDeadline ?? null,
  };
}

async function notificationsFor(userId) {
  const [unread, latest] = await Promise.all([
    Notification.countDocuments({ recipient: userId, read: false }),
    Notification.find({ recipient: userId }).sort({ createdAt: -1 }).limit(3).lean(),
  ]);

  return {
    unreadNotifications: unread,
    latestNotifications: latest.map((n) => ({
      id: String(n._id),
      title: n.title,
      message: n.message,
      read: Boolean(n.read),
      createdAt: n.createdAt,
      link: n.link ?? null,
    })),
  };
}

const attentionItem = (key, count, label, to, tone = "warn") => ({ key, count, label, to, tone });

const percent = (part, whole) => (whole > 0 ? Math.round((part / whole) * 100) : 0);

async function seatUtilisation(termId) {
  const rows = await Slot.aggregate([
    { $match: { term: termId } },
    { $group: { _id: "$type", assigned: { $sum: "$assignedCount" }, capacity: { $sum: "$maxCapacity" } } },
  ]);

  const byType = Object.fromEntries(
    ["Lecture", "Tutorial", "Lab"].map((type) => {
      const row = rows.find((r) => r._id === type);
      return [type, { assigned: row?.assigned ?? 0, capacity: row?.capacity ?? 0, percent: percent(row?.assigned ?? 0, row?.capacity ?? 0) }];
    })
  );

  const assigned = rows.reduce((sum, r) => sum + r.assigned, 0);
  const capacity = rows.reduce((sum, r) => sum + r.capacity, 0);

  return { overallPercent: percent(assigned, capacity), assigned, capacity, byType };
}

async function statusDistribution(termId, filter = {}) {
  const rows = await StudentSchedule.aggregate([
    { $match: { term: termId, ...filter } },
    { $group: { _id: "$status", count: { $sum: 1 } } },
    { $sort: { count: -1 } },
  ]);

  return rows.map((r) => ({ status: r._id, count: r.count }));
}

/* ---------------------------------------------------------------- coordinator */

async function coordinatorDashboard(user, working, now) {
  const termId = working.term?._id;

  const [normals, advisingCount, notifications] = await Promise.all([
    User.find({ role: "student", studentType: "normal", active: true }).select("studentId fullName").lean(),
    User.countDocuments({ role: "student", studentType: "advising" }),
    notificationsFor(user._id),
  ]);

  const scheduled = termId
    ? new Set((await StudentSchedule.distinct("student", { term: termId, studentType: "normal" })).map(String))
    : new Set();
  const unscheduled = normals.filter((s) => !scheduled.has(String(s._id)));

  const [published, drafts, distribution, seats] = termId
    ? await Promise.all([
        ScheduleTemplate.countDocuments({ term: termId, published: true }),
        ScheduleTemplate.countDocuments({ term: termId, published: false }),
        statusDistribution(termId),
        seatUtilisation(termId),
      ])
    : [0, 0, [], { overallPercent: 0, assigned: 0, capacity: 0, byType: {} }];

  return {
    ...notifications,
    stats: {
      students: normals.length + advisingCount,
      normalStudents: normals.length,
      advisingStudents: advisingCount,
      unscheduledStudents: unscheduled.length,
      templatesPublished: published,
      templatesDraft: drafts,
      seatsUsedPercent: seats.overallPercent,
    },
    unscheduledPreview: unscheduled.slice(0, 5).map((s) => ({ studentId: s.studentId, fullName: s.fullName })),
    charts: { statusDistribution: distribution, seats },
    attention: [
      ...(await getAdvisingDeadlineReminders(user, now)),
      attentionItem("unscheduled", unscheduled.length, `${unscheduled.length} student${unscheduled.length === 1 ? " has" : "s have"} no schedule yet`, "/assign-group"),
      attentionItem("draft-templates", drafts, `${drafts} template${drafts === 1 ? " is" : "s are"} still a draft`, "/schedule-templates"),
      attentionItem("unread", notifications.unreadNotifications, `${notifications.unreadNotifications} unread notification${notifications.unreadNotifications === 1 ? "" : "s"}`, "/notifications", "info"),
    ].filter((item) => item.count > 0),
  };
}

/* ---------------------------------------------------------------- administrator */

async function administratorDashboard(user, working) {
  const termId = working.term?._id;

  const [offeringCounts, courseTotal, courseActive, accounts, inactiveAccounts, notifications] = await Promise.all([
    termId
      ? Promise.all([
          CourseOffering.countDocuments({ term: termId }),
          CourseOffering.countDocuments({ term: termId, published: true }),
        ])
      : [0, 0],
    Course.countDocuments(),
    Course.countDocuments({ active: { $ne: false } }),
    User.countDocuments(),
    User.countDocuments({ active: false }),
    notificationsFor(user._id),
  ]);

  const [offeringTotal, offeringPublished] = offeringCounts;
  const conflicts = termId ? await findTermConflicts(termId) : [];
  const seats = termId ? await seatUtilisation(termId) : { overallPercent: 0, assigned: 0, capacity: 0, byType: {} };
  const unpublished = offeringTotal - offeringPublished;

  return {
    ...notifications,
    stats: {
      offerings: offeringTotal,
      offeringsPublished: offeringPublished,
      offeringsUnpublished: unpublished,
      conflicts: conflicts.length,
      courses: courseTotal,
      coursesActive: courseActive,
      accounts,
      accountsDeactivated: inactiveAccounts,
      seatsUsedPercent: seats.overallPercent,
    },
    charts: { seats },
    attention: [
      attentionItem("conflicts", conflicts.length, `${conflicts.length} schedule clash${conflicts.length === 1 ? "" : "es"} in this term`, "/offerings", "danger"),
      attentionItem("unpublished", unpublished, `${unpublished} offering${unpublished === 1 ? " is" : "s are"} not published`, "/offerings"),
      attentionItem("unread", notifications.unreadNotifications, `${notifications.unreadNotifications} unread notification${notifications.unreadNotifications === 1 ? "" : "s"}`, "/notifications", "info"),
    ].filter((item) => item.count > 0),
  };
}

/* ---------------------------------------------------------------- advisor */

async function advisorDashboard(user, working, now = new Date()) {
  const termId = working.term?._id;

  const [all, mine, withoutAdvisor, notifications, myStudents] = await Promise.all([
    User.countDocuments({ role: "student", studentType: "advising" }),
    User.countDocuments({ role: "student", studentType: "advising", assignedAdvisor: user._id }),
    User.countDocuments({ role: "student", studentType: "advising", assignedAdvisor: { $in: [null, undefined] } }),
    notificationsFor(user._id),
    User.find({ role: "student", studentType: "advising", assignedAdvisor: user._id })
      .select("studentId fullName major currentSemester")
      .limit(5)
      .lean(),
  ]);

  const distribution = termId ? await statusDistribution(termId, { studentType: "advising" }) : [];

  return {
    ...notifications,
    stats: { advisingStudents: all, myStudents: mine, studentsWithoutAdvisor: withoutAdvisor },
    myStudentsPreview: myStudents.map((s) => ({
      studentId: s.studentId,
      fullName: s.fullName,
      major: s.major,
      semester: s.currentSemester,
    })),
    charts: { statusDistribution: distribution },
    attention: [
      ...(await getAdvisingDeadlineReminders(user, now)),
      attentionItem("unread", notifications.unreadNotifications, `${notifications.unreadNotifications} unread notification${notifications.unreadNotifications === 1 ? "" : "s"}`, "/notifications", "info"),
    ].filter((item) => item.count > 0),
  };
}

/* ---------------------------------------------------------------- students */

// The weekday name in Cairo for an instant
const cairoWeekday = (date) => new Date(date).toLocaleDateString("en-US", { weekday: "long", timeZone: CAIRO });
const cairoClock = (date) =>
  new Date(date).toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit", hour12: false, timeZone: CAIRO });

async function studentSchedulePart(user, working, now) {
  // Only a term in progress has a visible schedule
  if (working.phase !== "in progress") {
    return { schedule: null, today: [], next: null, creditHours: 0, courseCount: 0, classesPerWeek: 0, daysOff: [] };
  }

  const schedule = await StudentSchedule.findOne({ student: user._id, term: working.term._id })
    .populate({ path: "slots", select: "type groupNumber day startTime endTime room course", populate: { path: "course", select: "code name" } })
    .populate({ path: "courses", select: "creditHours" })
    .populate({ path: "template", select: "groupNumber tutorialNumber" })
    .lean();

  if (!schedule) {
    return { schedule: null, today: [], next: null, creditHours: 0, courseCount: 0, classesPerWeek: 0, daysOff: [] };
  }

  const slots = (schedule.slots ?? []).filter(Boolean);
  const view = (slot) => ({
    type: slot.type,
    groupNumber: slot.groupNumber,
    day: slot.day,
    startTime: slot.startTime,
    endTime: slot.endTime,
    room: slot.room,
    courseCode: slot.course?.code ?? "",
    courseName: slot.course?.name ?? "",
  });
  const byTime = (a, b) => a.startTime.localeCompare(b.startTime);

  const todayName = cairoWeekday(now);
  const nowClock = cairoClock(now);
  const today = slots.filter((s) => s.day === todayName).sort(byTime).map(view);

  // The next class: later today, else the first class of the next day that has one
  let next = today.find((s) => s.startTime > nowClock) ?? null;

  if (!next) {
    const startIndex = WEEK_DAYS.indexOf(todayName);
    for (let step = 1; step <= WEEK_DAYS.length && !next; step++) {
      const name = WEEK_DAYS[(startIndex + step + WEEK_DAYS.length) % WEEK_DAYS.length];
      next = slots.filter((s) => s.day === name).sort(byTime).map(view)[0] ?? null;
    }
  }

  return {
    schedule: {
      status: schedule.status,
      groupNumber: schedule.template?.groupNumber ?? null,
      tutorialNumber: schedule.template?.tutorialNumber ?? null,
    },
    today,
    next,
    creditHours: sumScheduleCourseCreditHours(schedule.courses),
    courseCount: (schedule.courses ?? []).length,
    classesPerWeek: slots.length,
    daysOff: WEEK_DAYS.filter((day) => !slots.some((s) => s.day === day)),
  };
}

async function normalStudentDashboard(user, working, now) {
  const [part, notifications] = await Promise.all([studentSchedulePart(user, working, now), notificationsFor(user._id)]);
  const hasSchedule = Boolean(part.schedule);

  return {
    ...notifications,
    stats: {
      scheduleStatus: part.schedule?.status ?? null,
      groupNumber: part.schedule?.groupNumber ?? null,
      tutorialNumber: part.schedule?.tutorialNumber ?? null,
      creditHours: part.creditHours,
      courses: part.courseCount,
      classesPerWeek: part.classesPerWeek,
      daysOff: part.daysOff,
    },
    today: part.today,
    nextClass: part.next,
    todayName: cairoWeekday(now),
    attention: [
      working.phase === "in progress" && !hasSchedule
        ? attentionItem("no-schedule", 1, "You have no schedule yet. Your coordinator assigns it.", "/", "warn")
        : null,
      attentionItem("unread", notifications.unreadNotifications, `${notifications.unreadNotifications} unread notification${notifications.unreadNotifications === 1 ? "" : "s"}`, "/notifications", "info"),
    ].filter((item) => item && item.count > 0),
  };
}

async function advisingStudentDashboard(user, working, now) {
  const termId = working.term?._id;

  const [notifications, scheduleRow, account, preferences] = await Promise.all([
    notificationsFor(user._id),
    termId ? StudentSchedule.findOne({ student: user._id, term: termId }).select("status").lean() : null,
    // The login only loads a few fields into req.user, so the advisor and the wallet balance
    // are read from the database here (the wallet transactions are the history of the balance)
    User.findById(user._id).select("walletBalance assignedAdvisor").populate("assignedAdvisor", "fullName email").lean(),
    termId ? SchedulingPreference.findOne({ student: user._id, term: termId }).select("updatedAt").lean() : null,
  ]);

  const advisor = account?.assignedAdvisor ?? null;

  return {
    ...notifications,
    stats: {
      scheduleStatus: scheduleRow?.status ?? "Not Started",
      advisor: advisor ? { fullName: advisor.fullName, email: advisor.email } : null,
      walletBalance: account?.walletBalance ?? 0,
      preferencesSubmitted: Boolean(preferences),
      preferencesUpdatedAt: preferences?.updatedAt ?? null,
      advisingDeadline: working.term?.advisingDeadline ?? null,
      gpa: user.gpa ?? null,
      academicStanding: user.academicStanding ?? null,
    },
    attention: [
      !preferences && working.phase !== "ended"
        ? attentionItem("preferences", 1, "You have not submitted your scheduling preferences", "/preferences", "warn")
        : null,
      !advisor ? attentionItem("advisor", 1, "No advisor is assigned to you yet", "/profile", "info") : null,
      attentionItem("unread", notifications.unreadNotifications, `${notifications.unreadNotifications} unread notification${notifications.unreadNotifications === 1 ? "" : "s"}`, "/notifications", "info"),
    ].filter((item) => item && item.count > 0),
  };
}

/* ---------------------------------------------------------------- entry point */

export async function getDashboard(user, now = new Date()) {
  const working = await findWorkingTerm(now);

  let body;

  if (user.role === "coordinator") body = await coordinatorDashboard(user, working, now);
  else if (user.role === "administrator") body = await administratorDashboard(user, working);
  else if (user.role === "advisor") body = await advisorDashboard(user, working, now);
  else if (user.role === "student" && user.studentType === "advising") body = await advisingStudentDashboard(user, working, now);
  else body = await normalStudentDashboard(user, working, now);

  return {
    role: user.role,
    studentType: user.studentType ?? null,
    fullName: user.fullName,
    term: termSummary(working, now),
    ...body,
  };
}
