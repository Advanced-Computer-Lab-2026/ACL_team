import mongoose from "mongoose";
import CourseOffering from "../models/CourseOffering.js";
import Slot from "../models/Slot.js";
import StudentSchedule from "../models/StudentSchedule.js";
import User from "../models/User.js";
import "../models/Course.js";
import AcademicTerm from "../models/AcademicTerm.js";
import { findWorkingTerm } from "./dashboardService.js";

/*
| Requirements 75-78 - an Advisor or Coordinator builds an advising student's draft
| schedule one lecture, tutorial or lab group at a time.
|
|   75  see a chosen course's available groups with their remaining seats
|   76  assign a group
|   77  change the assigned group
|   78  remove the assigned group
|
| A "group" is one lecture, tutorial or lab with its group number. It may meet more than
| once a week (several Slot records), so assigning a group takes a seat in every meeting.
|
| Rules that hold for all three actions:
|   - the schedule must still be a draft;
|   - the new group may not overlap another slot of the student's schedule;
|   - seats are taken with ONE atomic update per meeting, so two people can never take the
|     last seat of the same group; if any meeting is full, nothing is taken.
*/

export class AdvisingSlotError extends Error {
  constructor(status, code, message, extra = {}) {
    super(message);
    this.status = status;
    this.code = code;
    this.extra = extra;
  }
}

export const EDITABLE_STATUSES = ["Draft", "Reopened"];
export const TYPES = ["Lecture", "Tutorial", "Lab"];
const STUDENT_ID = /^\d{2}-\d{4,5}$/;

const CAIRO_DAYS = ["Saturday", "Sunday", "Monday", "Tuesday", "Wednesday", "Thursday"];
const dayRank = (day) => CAIRO_DAYS.indexOf(day);

export const overlaps = (a, b) => a.day === b.day && a.startTime < b.endTime && b.startTime < a.endTime;

const meetingView = (slot) => ({
  slotId: String(slot._id),
  day: slot.day,
  startTime: slot.startTime,
  endTime: slot.endTime,
  room: slot.room,
});

export const describe = (slot) => `${slot.course?.code ?? "A course"} ${String(slot.type).toLowerCase()} group ${slot.groupNumber} (${slot.day} ${slot.startTime}–${slot.endTime})`;

/* ------------------------------------------------------------------ loading */

// The advising student, with the Advisor's access rule: only their own students
export async function loadStudent(user, studentId) {
  if (!STUDENT_ID.test(String(studentId))) {
    throw new AdvisingSlotError(400, "INVALID_STUDENT_ID", "The student ID is not valid.");
  }

  const student = await User.findOne({ studentId, role: "student", studentType: "advising" })
    .select("fullName studentId assignedAdvisor")
    .lean();

  const allowed = student && (user.role === "coordinator" || String(student.assignedAdvisor ?? "") === String(user._id));

  // Someone else's student looks exactly like a student who does not exist
  if (!allowed) {
    throw new AdvisingSlotError(404, "STUDENT_NOT_FOUND", "That advising student could not be found.");
  }

  return student;
}

// The student's schedule for the working term (or for the term the page asks for, e.g. a Spring draft),
// with its slots and chosen courses
export async function loadSchedule(student, now = new Date(), termId) {
  const asked = termId && mongoose.isValidObjectId(termId) ? await AcademicTerm.findById(termId).lean() : null;

  if (termId && !asked) {
    throw new AdvisingSlotError(404, "TERM_NOT_FOUND", "That academic term does not exist.");
  }

  const working = asked ? { term: asked } : await findWorkingTerm(now);

  if (!working.term) {
    throw new AdvisingSlotError(404, "NO_TERM", "There is no academic term yet.");
  }

  const schedule = await StudentSchedule.findOne({ student: student._id, term: working.term._id })
    .populate({ path: "slots", select: "type groupNumber lectureGroup day startTime endTime room course offering maxCapacity assignedCount", populate: { path: "course", select: "code name" } })
    .populate("courses", "code name creditHours lectureHours tutorialHours labHours")
    .lean();

  if (!schedule) {
    throw new AdvisingSlotError(404, "NO_SCHEDULE", "This student has no draft schedule yet. Create the draft first.");
  }

  return { term: working.term, schedule };
}

function requireEditable(schedule) {
  if (!EDITABLE_STATUSES.includes(schedule.status)) {
    const why =
      schedule.status === "Processed"
        ? "The schedule is processed. Reopen it to change it."
        : `The schedule is ${schedule.status}, so its slots can only be changed while it is a draft.`;

    throw new AdvisingSlotError(409, "SCHEDULE_LOCKED", why);
  }
}

// A course needs a lecture, tutorial and lab only when the curriculum gives it those hours
export function requiredTypes(course, offeredTypes) {
  const wanted = TYPES.filter((type) => Number(course[`${type.toLowerCase()}Hours`] ?? 0) > 0);

  return wanted.length ? wanted : TYPES.filter((type) => offeredTypes.has(type));
}

// Tutorials and labs are numbered inside their lecture group, so "tutorial 2" of lecture group 1 and
// "tutorial 2" of lecture group 2 are different groups. A lecture is identified by its number alone.
const lectureGroupOfMeeting = (slot) => (slot.type === "Lecture" || slot.lectureGroup == null ? null : Number(slot.lectureGroup));

// All the groups the course offers this term, as { type, groupNumber, lectureGroup, meetings[] }
export async function offeredGroups(courseId, termId) {
  const offerings = await CourseOffering.find({ course: courseId, term: termId, published: true }).select("_id").lean();

  if (offerings.length === 0) return [];

  const slots = await Slot.find({ offering: { $in: offerings.map((o) => o._id) } })
    .populate("course", "code name")
    .lean();

  const groups = new Map();

  for (const slot of slots) {
    const key = `${slot.type}|${lectureGroupOfMeeting(slot) ?? ""}|${slot.groupNumber}`;

    if (!groups.has(key)) groups.set(key, { type: slot.type, groupNumber: slot.groupNumber, lectureGroup: lectureGroupOfMeeting(slot), meetings: [] });

    groups.get(key).meetings.push(slot);
  }

  return [...groups.values()].map((group) => {
    const remaining = Math.min(...group.meetings.map((m) => m.maxCapacity - m.assignedCount));
    const capacity = Math.min(...group.meetings.map((m) => m.maxCapacity));

    return {
      ...group,
      meetings: group.meetings.sort((a, b) => dayRank(a.day) - dayRank(b.day) || a.startTime.localeCompare(b.startTime)),
      remaining,
      capacity,
    };
  });
}

const assignedGroup = (schedule, courseId, type) => {
  const meetings = (schedule.slots ?? []).filter((s) => s && String(s.course?._id ?? s.course) === String(courseId) && s.type === type);

  return meetings.length ? { groupNumber: meetings[0].groupNumber, lectureGroup: lectureGroupOfMeeting(meetings[0]), meetings } : null;
};

// What an overlap with the rest of the schedule looks like, ignoring the slots being replaced
function findClashes(candidateMeetings, schedule, ignore = []) {
  const ignored = new Set(ignore.map((s) => String(s._id)));
  const others = (schedule.slots ?? []).filter((s) => s && !ignored.has(String(s._id)));
  const clashes = [];

  for (const meeting of candidateMeetings) {
    for (const other of others) {
      if (overlaps(meeting, other)) clashes.push({ with: describe(other), day: meeting.day, startTime: meeting.startTime });
    }
  }

  return clashes;
}

/* ------------------------------------------------------------------ Requirement 75 */

// The student's chosen courses and which of their lecture, tutorial and lab groups are assigned
export async function getDraftOverview(user, studentId, now = new Date(), termId) {
  const student = await loadStudent(user, studentId);
  const { term, schedule } = await loadSchedule(student, now, termId);

  const courses = [];

  for (const course of schedule.courses ?? []) {
    const groups = await offeredGroups(course._id, term._id);
    const offered = new Set(groups.map((g) => g.type));

    const components = requiredTypes(course, offered).map((type) => {
      const current = assignedGroup(schedule, course._id, type);

      return {
        type,
        offered: offered.has(type),
        assigned: current ? { groupNumber: current.groupNumber, meetings: current.meetings.map(meetingView) } : null,
      };
    });

    courses.push({
      courseId: String(course._id),
      code: course.code,
      name: course.name,
      creditHours: course.creditHours,
      offered: groups.length > 0,
      components,
      complete: components.length > 0 && components.every((c) => c.assigned),
    });
  }

  return {
    student: { id: String(student._id), studentId: student.studentId, fullName: student.fullName },
    term: { id: String(term._id), label: `${term.season} ${term.academicYear}` },
    schedule: { id: String(schedule._id), status: schedule.status },
    editable: EDITABLE_STATUSES.includes(schedule.status),
    courses,
    progress: { assigned: courses.reduce((n, c) => n + c.components.filter((x) => x.assigned).length, 0), required: courses.reduce((n, c) => n + c.components.length, 0) },
  };
}

// Requirement 75: the available groups of one chosen course, with remaining seats and clashes
export async function getCourseGroups(user, studentId, courseId, now = new Date(), termId) {
  const student = await loadStudent(user, studentId);
  const { term, schedule } = await loadSchedule(student, now, termId);

  const course = (schedule.courses ?? []).find((c) => String(c._id) === String(courseId));

  if (!course) {
    throw new AdvisingSlotError(404, "COURSE_NOT_CHOSEN", "That course is not in this student's schedule.");
  }

  const groups = await offeredGroups(course._id, term._id);
  const offered = new Set(groups.map((g) => g.type));

  const components = requiredTypes(course, offered).map((type) => {
    const current = assignedGroup(schedule, course._id, type);

    return {
      type,
      assignedGroup: current?.groupNumber ?? null,
      assignedLectureGroup: current?.lectureGroup ?? null,
      groups: groups
        .filter((g) => g.type === type)
        .sort((a, b) => (a.lectureGroup ?? 0) - (b.lectureGroup ?? 0) || a.groupNumber - b.groupNumber)
        .map((group) => {
          // A group that replaces the current one is compared with everything except that current group
          const clashes = findClashes(group.meetings, schedule, current?.meetings ?? []);

          return {
            groupNumber: group.groupNumber,
            lectureGroup: group.lectureGroup,
            meetings: group.meetings.map(meetingView),
            capacity: group.capacity,
            remaining: Math.max(group.remaining, 0),
            full: group.remaining <= 0,
            assigned: current?.groupNumber === group.groupNumber && (current?.lectureGroup ?? null) === group.lectureGroup,
            clashes,
          };
        }),
    };
  });

  return {
    course: { courseId: String(course._id), code: course.code, name: course.name },
    editable: EDITABLE_STATUSES.includes(schedule.status),
    components,
  };
}

/* ------------------------------------------------------------------ taking and giving back seats */

// One atomic update per meeting: a seat is only taken if one is free at that very moment
async function takeSeats(meetings) {
  const taken = [];

  for (const meeting of meetings) {
    const updated = await Slot.findOneAndUpdate(
      { _id: meeting._id, $expr: { $lt: ["$assignedCount", "$maxCapacity"] } },
      { $inc: { assignedCount: 1 } },
      { returnDocument: "after" }
    );

    if (!updated) {
      // Someone took the last seat first: give back what was taken, so nothing is half done
      await Slot.releaseSeats(taken);

      return false;
    }

    taken.push(meeting._id);
  }

  return true;
}

// Looks the group up again, so the numbers used for the decision are the current ones
async function findGroup(courseId, termId, type, groupNumber, lectureGroup) {
  const matches = (await offeredGroups(courseId, termId)).filter((g) => g.type === type && g.groupNumber === Number(groupNumber));
  const wanted = lectureGroup === undefined || lectureGroup === null || lectureGroup === "" ? null : Number(lectureGroup);
  const group = type === "Lecture" || wanted !== null
    ? matches.find((g) => type === "Lecture" || g.lectureGroup === wanted)
    : matches.length === 1 ? matches[0] : null;

  if (!group && matches.length > 1) {
    throw new AdvisingSlotError(
      400,
      "LECTURE_GROUP_REQUIRED",
      `${type} ${groupNumber} exists in several lecture groups. Say which lecture group it belongs to.`
    );
  }

  if (!group) {
    throw new AdvisingSlotError(404, "GROUP_NOT_FOUND", `${type} group ${groupNumber}${wanted !== null ? ` of lecture group ${wanted}` : ""} is not offered for this course this term.`);
  }

  return group;
}

function validateRequest(type, groupNumber) {
  if (!TYPES.includes(type)) {
    throw new AdvisingSlotError(400, "INVALID_TYPE", "The component must be Lecture, Tutorial or Lab.");
  }

  if (!Number.isInteger(Number(groupNumber)) || Number(groupNumber) < 1) {
    throw new AdvisingSlotError(400, "INVALID_GROUP", "Choose a group number.");
  }
}

async function loadEditable(user, studentId, courseId, type, now, termId) {
  const student = await loadStudent(user, studentId);
  const { term, schedule } = await loadSchedule(student, now, termId);

  requireEditable(schedule);

  const course = (schedule.courses ?? []).find((c) => String(c._id) === String(courseId));

  if (!course) {
    throw new AdvisingSlotError(404, "COURSE_NOT_CHOSEN", "That course is not in this student's schedule.");
  }

  const groups = await offeredGroups(course._id, term._id);
  const offered = new Set(groups.map((g) => g.type));

  if (!requiredTypes(course, offered).includes(type)) {
    throw new AdvisingSlotError(400, "COMPONENT_NOT_NEEDED", `${course.code} has no ${type.toLowerCase()} in its curriculum.`);
  }

  return { student, term, schedule, course };
}

// Writes the new slot list, but only if nobody changed the schedule in the meantime
async function saveSlots(schedule, slotIds) {
  const result = await StudentSchedule.updateOne(
    { _id: schedule._id, updatedAt: schedule.updatedAt, status: { $in: EDITABLE_STATUSES } },
    { $set: { slots: slotIds } }
  );

  return result.modifiedCount === 1;
}

const ids = (slots) => slots.map((s) => s._id);

/* ------------------------------------------------------------------ Requirement 76 */

export async function assignGroup(user, studentId, courseId, { type, groupNumber, lectureGroup } = {}, now = new Date(), termId) {
  validateRequest(type, groupNumber);

  const { term, schedule, course } = await loadEditable(user, studentId, courseId, type, now, termId);

  if (assignedGroup(schedule, course._id, type)) {
    throw new AdvisingSlotError(409, "ALREADY_ASSIGNED", `${course.code} already has a ${type.toLowerCase()} group. Change it instead.`);
  }

  const group = await findGroup(course._id, term._id, type, groupNumber, lectureGroup);
  const clashes = findClashes(group.meetings, schedule);

  if (clashes.length) {
    throw new AdvisingSlotError(409, "SLOT_CLASH", `This group overlaps ${clashes[0].with}.`, { clashes });
  }

  if (!(await takeSeats(group.meetings))) {
    throw new AdvisingSlotError(409, "GROUP_FULL", `${type} group ${groupNumber} is full. Choose another group.`);
  }

  const saved = await saveSlots(schedule, [...ids(schedule.slots), ...ids(group.meetings)]);

  if (!saved) {
    await Slot.releaseSeats(ids(group.meetings));
    throw new AdvisingSlotError(409, "SCHEDULE_CHANGED", "The schedule was changed by someone else. Reload and try again.");
  }

  return { message: `${course.code} ${type.toLowerCase()} group ${groupNumber} was assigned.`, groupNumber: group.groupNumber };
}

/* ------------------------------------------------------------------ Requirement 77 */

export async function changeGroup(user, studentId, courseId, type, { groupNumber, lectureGroup } = {}, now = new Date(), termId) {
  validateRequest(type, groupNumber);

  const { term, schedule, course } = await loadEditable(user, studentId, courseId, type, now, termId);
  const current = assignedGroup(schedule, course._id, type);

  if (!current) {
    throw new AdvisingSlotError(409, "NOT_ASSIGNED", `${course.code} has no ${type.toLowerCase()} group to change. Assign one first.`);
  }

  const target = await findGroup(course._id, term._id, type, groupNumber, lectureGroup);

  if (current.groupNumber === target.groupNumber && (current.lectureGroup ?? null) === (target.lectureGroup ?? null)) {
    throw new AdvisingSlotError(409, "SAME_GROUP", `${type} group ${groupNumber} is already assigned.`);
  }

  const group = target;
  const clashes = findClashes(group.meetings, schedule, current.meetings);

  if (clashes.length) {
    throw new AdvisingSlotError(409, "SLOT_CLASH", `This group overlaps ${clashes[0].with}.`, { clashes });
  }

  // The new seats are taken before the old ones are given back, so the student is never without a seat
  if (!(await takeSeats(group.meetings))) {
    throw new AdvisingSlotError(409, "GROUP_FULL", `${type} group ${groupNumber} is full. Choose another group.`);
  }

  const oldIds = new Set(ids(current.meetings).map(String));
  const kept = ids(schedule.slots).filter((id) => !oldIds.has(String(id)));

  if (!(await saveSlots(schedule, [...kept, ...ids(group.meetings)]))) {
    await Slot.releaseSeats(ids(group.meetings));
    throw new AdvisingSlotError(409, "SCHEDULE_CHANGED", "The schedule was changed by someone else. Reload and try again.");
  }

  await Slot.releaseSeats(ids(current.meetings));

  return { message: `${course.code} ${type.toLowerCase()} moved to group ${groupNumber}.`, groupNumber: group.groupNumber };
}

/* ------------------------------------------------------------------ Requirement 78 */

export async function removeGroup(user, studentId, courseId, type, now = new Date(), termId) {
  if (!TYPES.includes(type)) {
    throw new AdvisingSlotError(400, "INVALID_TYPE", "The component must be Lecture, Tutorial or Lab.");
  }

  const { schedule, course } = await loadEditable(user, studentId, courseId, type, now, termId);
  const current = assignedGroup(schedule, course._id, type);

  if (!current) {
    throw new AdvisingSlotError(409, "NOT_ASSIGNED", `${course.code} has no ${type.toLowerCase()} group to remove.`);
  }

  const oldIds = new Set(ids(current.meetings).map(String));

  if (!(await saveSlots(schedule, ids(schedule.slots).filter((id) => !oldIds.has(String(id)))))) {
    throw new AdvisingSlotError(409, "SCHEDULE_CHANGED", "The schedule was changed by someone else. Reload and try again.");
  }

  await Slot.releaseSeats(ids(current.meetings));

  return { message: `${course.code} ${type.toLowerCase()} group ${current.groupNumber} was removed.` };
}

