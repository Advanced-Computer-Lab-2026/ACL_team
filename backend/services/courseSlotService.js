import mongoose from "mongoose";
import AcademicTerm from "../models/AcademicTerm.js";
// Registers the Course model. Populate on StudentSchedule.courses needs it
// even though this service never queries the Course collection directly.
import "../models/Course.js";
import Slot from "../models/Slot.js";
import StudentSchedule, {
  NORMAL_STUDENT_STATUSES,
} from "../models/StudentSchedule.js";

// Student visibility matches the registered-course lifecycle. Every normal
// status is a processed standard schedule. Advising students see a schedule
// from Ready for Student Review through Processed. Drafts and reopened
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

const COMPONENT_HOURS = {
  Lecture: "lectureHours",
  Tutorial: "tutorialHours",
  Lab: "labHours",
};

const WEEK_DAYS = Slot.schema.path("day").enumValues;

export class CourseSlotError extends Error {
  constructor(status, code, message) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

export function isCourseSlotScheduleVisible(schedule) {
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

function slotCourseId(slot) {
  if (!slot?.course) {
    return "";
  }

  return String(slot.course._id ?? slot.course);
}

function toAssignedSlot(slot) {
  return {
    id: String(slot._id),
    type: slot.type,
    groupNumber: slot.groupNumber,
    day: slot.day,
    startTime: slot.startTime,
    endTime: slot.endTime,
    room: slot.room,
  };
}

function compareSlots(left, right) {
  return (
    WEEK_DAYS.indexOf(left.day) - WEEK_DAYS.indexOf(right.day) ||
    left.startTime.localeCompare(right.startTime) ||
    left.groupNumber - right.groupNumber
  );
}

export async function getAssignedCourseSlots(studentId, courseId, now = new Date()) {
  if (!mongoose.isValidObjectId(courseId)) {
    throw new CourseSlotError(
      400,
      "INVALID_COURSE_ID",
      "The course id is not valid."
    );
  }

  const term = await AcademicTerm.findOne({
    termStart: { $lte: now },
    termEnd: { $gte: now },
  })
    .sort({ termStart: -1 })
    .lean();

  if (!term) {
    throw new CourseSlotError(
      404,
      "NO_CURRENT_TERM",
      "There is no academic term in progress."
    );
  }

  const schedule = await StudentSchedule.findOne({
    student: studentId,
    term: term._id,
  })
    .populate({
      path: "courses",
      select: "code name lectureHours tutorialHours labHours",
    })
    .populate({
      path: "slots",
      select: "course type groupNumber day startTime endTime room",
    })
    .lean();

  const courseIdText = String(courseId);
  const registeredCourse = isCourseSlotScheduleVisible(schedule)
    ? (schedule.courses ?? []).find(
        (course) => course?._id && String(course._id) === courseIdText
      )
    : null;

  if (!registeredCourse) {
    throw new CourseSlotError(
      404,
      "COURSE_NOT_REGISTERED",
      "This course is not on your registered schedule."
    );
  }

  const assigned = (schedule.slots ?? [])
    .filter((slot) => slot && slotCourseId(slot) === courseIdText)
    .map(toAssignedSlot)
    .sort(compareSlots);

  const components = {};

  for (const type of Object.keys(COMPONENT_HOURS)) {
    const hours = registeredCourse[COMPONENT_HOURS[type]] ?? 0;

    components[type] = {
      expected: hours > 0,
      slots: assigned.filter((slot) => slot.type === type),
    };
  }

  return {
    term: {
      academicYear: term.academicYear,
      season: term.season,
    },
    course: {
      id: courseIdText,
      code: registeredCourse.code,
      name: registeredCourse.name,
    },
    components,
  };
}
