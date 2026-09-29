import ScheduleTemplate from "../models/ScheduleTemplate.js";
import StudentSchedule, {
  NORMAL_STUDENT_STATUSES,
} from "../models/StudentSchedule.js";
// Populate needs these registered. This service does not query them directly.
import "../models/Course.js";
import "../models/Slot.js";
import {
  findCurrentTerm,
  termLabel,
  toWeeklySchedule,
} from "./weeklyScheduleService.js";

export class EligibleSwapGroupsError extends Error {
  constructor(status, code, message) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

// Distinct course codes. Repeated lecture, tutorial and lab meetings of one
// course count once, and order does not matter.
function courseCodesOf(courses = []) {
  const codes = new Set();

  for (const course of courses) {
    if (course?.code) {
      codes.add(course.code);
    }
  }

  return codes;
}

function courseCodesOfSlots(slots = []) {
  return courseCodesOf(slots.map((slot) => slot?.course));
}

// True only when both sets contain exactly the same codes.
export function sameCourseCodeSet(left, right) {
  if (left.size !== right.size) {
    return false;
  }

  for (const code of left) {
    if (!right.has(code)) {
      return false;
    }
  }

  return true;
}

export async function getEligibleSwapGroups(studentId, now = new Date()) {
  const term = await findCurrentTerm(now);

  if (!term) {
    throw new EligibleSwapGroupsError(
      404,
      "NO_CURRENT_TERM",
      "There is no academic term in progress right now."
    );
  }

  const schedule = await StudentSchedule.findOne({
    student: studentId,
    term: term._id,
  })
    .select("studentType template courses status")
    .populate({ path: "template", select: "groupNumber major semester" })
    .populate({ path: "courses", select: "code" })
    .lean();

  const hasAssignedGroup =
    schedule?.studentType === "normal" &&
    NORMAL_STUDENT_STATUSES.includes(schedule.status) &&
    schedule.template;

  if (!hasAssignedGroup) {
    throw new EligibleSwapGroupsError(
      404,
      "NO_SCHEDULE",
      `You do not have an assigned schedule group for ${termLabel(term)} yet.`
    );
  }

  const subjectCodes = courseCodesOf(schedule.courses);

  const templates = await ScheduleTemplate.find({
    term: term._id,
    published: true,
    _id: { $ne: schedule.template._id },
  })
    .select("groupNumber major semester slots")
    .populate({
      path: "slots",
      select: "course type groupNumber day startTime endTime room",
      populate: { path: "course", select: "code name" },
    })
    .lean();

  const groups = templates
    .filter((template) =>
      sameCourseCodeSet(subjectCodes, courseCodesOfSlots(template.slots))
    )
    .map((template) => ({
      templateId: String(template._id),
      groupNumber: template.groupNumber,
      major: template.major,
      semester: template.semester,
      ...toWeeklySchedule(template.slots),
    }))
    .sort(
      (left, right) =>
        left.groupNumber - right.groupNumber ||
        left.major.localeCompare(right.major) ||
        left.semester - right.semester
    );

  return {
    term: {
      academicYear: term.academicYear,
      season: term.season,
      label: termLabel(term),
    },
    currentGroup: {
      templateId: String(schedule.template._id),
      groupNumber: schedule.template.groupNumber,
      major: schedule.template.major,
      semester: schedule.template.semester,
    },
    courseCodes: [...subjectCodes].sort((left, right) => left.localeCompare(right)),
    groups,
  };
}
