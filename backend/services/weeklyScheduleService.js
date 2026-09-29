import AcademicTerm from "../models/AcademicTerm.js";
import Slot from "../models/Slot.js";
import StudentSchedule from "../models/StudentSchedule.js";
import User from "../models/User.js";
// Populate needs these registered. This service does not query them directly.
import "../models/ScheduleTemplate.js";
import "../models/Course.js";

// Saturday to Thursday, in the order defined by the Slot model
export const WEEK_DAYS = Slot.schema.path("day").enumValues;

const SLOT_TYPE_ORDER = ["Lecture", "Tutorial", "Lab"];

export async function findCurrentTerm(now = new Date()) {
  return AcademicTerm.findOne({
    termStart: { $lte: now },
    termEnd: { $gte: now },
  })
    .sort({ termStart: -1 })
    .select("academicYear season termStart termEnd")
    .lean();
}

export async function findStudentByStudentId(studentId) {
  return User.findOne({ studentId, role: "student" })
    .select("fullName studentId role studentType major currentSemester")
    .lean();
}

export async function findStudentSchedule(studentUserId, termId) {
  return StudentSchedule.findOne({ student: studentUserId, term: termId })
    .select(
      "student term studentType template courses slots status version processedAt updatedAt"
    )
    .populate({ path: "template", select: "groupNumber major semester" })
    .populate({ path: "courses", select: "code name" })
    .populate({
      path: "slots",
      select: "course type groupNumber day startTime endTime room",
      populate: { path: "course", select: "code name" },
    })
    .lean();
}

function compareMeetings(a, b) {
  return (
    WEEK_DAYS.indexOf(a.day) - WEEK_DAYS.indexOf(b.day) ||
    a.startTime.localeCompare(b.startTime) ||
    a.courseCode.localeCompare(b.courseCode) ||
    SLOT_TYPE_ORDER.indexOf(a.type) - SLOT_TYPE_ORDER.indexOf(b.type)
  );
}

// Turns populated Slot documents into the weekly view used by every
// schedule screen. Slots whose course no longer exists are skipped.
export function toWeeklySchedule(slots = []) {
  const meetings = slots
    .filter((slot) => slot && slot.course && WEEK_DAYS.includes(slot.day))
    .map((slot) => ({
      id: String(slot._id),
      courseCode: slot.course.code,
      courseName: slot.course.name,
      type: slot.type,
      groupNumber: slot.groupNumber,
      day: slot.day,
      startTime: slot.startTime,
      endTime: slot.endTime,
      room: slot.room,
    }))
    .sort(compareMeetings);

  const busyDays = new Set(meetings.map((meeting) => meeting.day));
  const daysOff =
    meetings.length > 0 ? WEEK_DAYS.filter((day) => !busyDays.has(day)) : [];

  return { days: [...WEEK_DAYS], meetings, daysOff };
}

// Chosen courses that do not have any assigned slot yet
function findUnscheduledCourses(courses = [], slots = []) {
  const scheduledCourseIds = new Set(
    slots
      .filter((slot) => slot && slot.course)
      .map((slot) => String(slot.course._id))
  );

  return courses
    .filter((course) => course && !scheduledCourseIds.has(String(course._id)))
    .map((course) => ({ code: course.code, name: course.name }))
    .sort((a, b) => a.code.localeCompare(b.code));
}

export function termLabel(term) {
  return `${term.season} ${term.academicYear}`;
}

export function toScheduleResponse({ student, term, schedule }) {
  return {
    student: {
      studentId: student.studentId,
      fullName: student.fullName,
      studentType: student.studentType,
      major: student.major,
      currentSemester: student.currentSemester,
    },
    term: {
      academicYear: term.academicYear,
      season: term.season,
      label: termLabel(term),
    },
    status: schedule.status,
    groupNumber: schedule.template?.groupNumber ?? null,
    version: schedule.version,
    processedAt: schedule.processedAt ?? null,
    updatedAt: schedule.updatedAt ?? null,
    ...toWeeklySchedule(schedule.slots),
    unscheduledCourses: findUnscheduledCourses(schedule.courses, schedule.slots),
  };
}
