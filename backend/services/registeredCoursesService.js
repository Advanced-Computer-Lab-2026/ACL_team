import AcademicTerm from "../models/AcademicTerm.js";
import StudentSchedule, {
  NORMAL_STUDENT_STATUSES,
} from "../models/StudentSchedule.js";
// Populate on courses needs Course registered. This service does not query it.
import "../models/Course.js";

// Advising students can see their courses once the schedule is ready for
// review, and they keep seeing them through processing. Drafts and reopened
// schedules stay hidden.
export const VISIBLE_ADVISING_STATUSES = [
  "Ready for Student Review",
  "Change Request Pending",
  "Pending Approval",
  "Awaiting Payment Choice",
  "Deferred to Next Installment",
  "Ready to Process",
  "Processed",
];

export class RegisteredCoursesError extends Error {
  constructor(status, code, message) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

export function isRegisteredScheduleVisible(schedule) {
  if (!schedule) {
    return false;
  }

  if (schedule.studentType === "normal") {
    return NORMAL_STUDENT_STATUSES.includes(schedule.status);
  }

  if (schedule.studentType === "advising") {
    return VISIBLE_ADVISING_STATUSES.includes(schedule.status);
  }

  return false;
}

function toRegisteredCourse(course) {
  return {
    id: String(course._id),
    code: course.code,
    name: course.name,
    creditHours: course.creditHours,
  };
}

function coursesOnSchedule(schedule) {
  const seen = new Set();
  const courses = [];

  for (const course of schedule.courses ?? []) {
    if (!course?._id) {
      continue;
    }

    const id = String(course._id);

    if (seen.has(id)) {
      continue;
    }

    seen.add(id);
    courses.push(toRegisteredCourse(course));
  }

  courses.sort((left, right) => left.code.localeCompare(right.code));
  return courses;
}

function sumCreditHours(courses) {
  return courses.reduce((total, course) => total + course.creditHours, 0);
}

export async function getRegisteredCourses(studentId, now = new Date()) {
  const term = await AcademicTerm.findOne({
    termStart: { $lte: now },
    termEnd: { $gte: now },
  })
    .sort({ termStart: -1 })
    .lean();

  if (!term) {
    throw new RegisteredCoursesError(
      404,
      "NO_CURRENT_TERM",
      "There is no academic term in progress."
    );
  }

  const schedule = await StudentSchedule.findOne({
    student: studentId,
    term: term._id,
  })
    .populate({ path: "courses", select: "code name creditHours" })
    .lean();

  const termPayload = {
    academicYear: term.academicYear,
    season: term.season,
  };

  if (!isRegisteredScheduleVisible(schedule)) {
    return {
      term: termPayload,
      courses: [],
      totalCreditHours: 0,
    };
  }

  const courses = coursesOnSchedule(schedule);

  return {
    term: termPayload,
    courses,
    totalCreditHours: sumCreditHours(courses),
  };
}
