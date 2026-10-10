import mongoose from "mongoose";

import CourseOffering from "../models/CourseOffering.js";
import ScheduleTemplate from "../models/ScheduleTemplate.js";
import Slot from "../models/Slot.js";
import StudentSchedule from "../models/StudentSchedule.js";
import User from "../models/User.js";
// Populate on template slots needs Course registered.
import "../models/Course.js";
import { findCurrentTerm, termLabel } from "./weeklyScheduleService.js";

const STUDENT_ID_PATTERN = /^\d{2}-\d{4,5}$/;

export class AssignStandardGroupError extends Error {
  constructor(status, code, message) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

function refId(value) {
  if (value == null) {
    return null;
  }

  return String(value._id ?? value);
}

function isDuplicateKey(error) {
  return error?.code === 11000;
}

// First occurrence wins, so a lecture and a tutorial of one course count once.
export function distinctCourseIds(slots = []) {
  const ids = [];
  const seen = new Set();

  for (const slot of slots) {
    const id = refId(slot?.course);

    if (!id || seen.has(id)) {
      continue;
    }

    seen.add(id);
    ids.push(slot.course._id ?? slot.course);
  }

  return ids;
}

export function slotIdDifference(source = [], excluded = []) {
  const excludedIds = new Set(excluded.map((id) => refId(id)));
  return source.filter((id) => !excludedIds.has(refId(id)));
}

function courseCodesFromSlots(slots = []) {
  const codes = [];
  const seen = new Set();

  for (const slot of slots) {
    const code = slot?.course?.code;

    if (!code || seen.has(code)) {
      continue;
    }

    seen.add(code);
    codes.push(code);
  }

  return codes.sort((left, right) => left.localeCompare(right));
}

function courseCodesFromCourses(courses = []) {
  return courses
    .map((course) => course?.code)
    .filter(Boolean)
    .sort((left, right) => left.localeCompare(right));
}

function termPayload(term) {
  return {
    academicYear: term.academicYear,
    season: term.season,
    label: termLabel(term),
  };
}

async function loadNormalStudent(studentId) {
  if (!STUDENT_ID_PATTERN.test(studentId ?? "")) {
    throw new AssignStandardGroupError(
      400,
      "INVALID_STUDENT_ID",
      "Student IDs look like 64-12345."
    );
  }

  const student = await User.findOne({ studentId, role: "student" })
    .select("fullName studentId role studentType major currentSemester studyGroup")
    .lean();

  if (!student) {
    throw new AssignStandardGroupError(
      404,
      "STUDENT_NOT_FOUND",
      `No student with ID ${studentId} was found.`
    );
  }

  if (student.studentType !== "normal") {
    throw new AssignStandardGroupError(
      403,
      "NOT_NORMAL_STUDENT",
      "Only normal students can be assigned to a standard schedule group."
    );
  }

  return student;
}

async function loadCurrentTerm(now) {
//   const term={
  
//   academicYear: "2027/2028",
//   season: "Winter",
//   termStart: new Date('2027-09-20T00:00:00.000+00:00'),
//   termEnd: new Date('2028-01-31T00:00:00.000+00:00'),
//   teachingStart: new Date('2027-10-04T00:00:00.000+00:00'),
//   teachingEnd: new Date('2028-01-14T00:00:00.000+00:00'),
//   advisingDeadline: new Date('2027-10-15T00:00:00.000+00:00'),
//   swappingDeadline: new Date('2027-10-20T00:00:00.000+00:00'),
  
// };
  const term = await findCurrentTerm(now);

  if (!term) {
    throw new AssignStandardGroupError(
      404,
      "NO_CURRENT_TERM",
      "There is no academic term in progress right now."
    );
  }

  return term;
}

function assertTemplateId(templateId) {
  if (typeof templateId !== "string" || !mongoose.isValidObjectId(templateId)) {
    throw new AssignStandardGroupError(
      400,
      "INVALID_TEMPLATE_ID",
      "The schedule group id is not valid."
    );
  }
}

async function loadTemplate(templateId) {
  const template = await ScheduleTemplate.findById(templateId)
    .populate({
      path: "slots",
      select: "course offering assignedCount maxCapacity",
      populate: { path: "course", select: "code" },
    })
    .lean();

  if (!template) {
    throw new AssignStandardGroupError(
      404,
      "TEMPLATE_NOT_FOUND",
      "That standard schedule group was not found."
    );
  }

  return template;
}

async function loadSchedule(studentUserId, termId) {
  return StudentSchedule.findOne({ student: studentUserId, term: termId })
    .populate({ path: "template", select: "groupNumber major semester" })
    .populate({ path: "courses", select: "code" })
    .lean();
}

function offeringKey(slot) {
  return refId(slot?.offering);
}

function assertTemplateRules(template, term, student) {
  if (!template.published) {
    throw new AssignStandardGroupError(
      409,
      "TEMPLATE_UNPUBLISHED",
      "Only a published standard schedule group can be assigned."
    );
  }

  if (refId(template.term) !== refId(term)) {
    throw new AssignStandardGroupError(
      409,
      "TEMPLATE_WRONG_TERM",
      "That schedule group belongs to a different academic term."
    );
  }

  if (template.major !== student.major || template.semester !== student.currentSemester) {
    throw new AssignStandardGroupError(
      409,
      "TEMPLATE_MISMATCH",
      "That schedule group is for a different major or semester."
    );
  }

  if (template.slots.some((slot) => !slot?.course)) {
    throw new AssignStandardGroupError(
      409,
      "TEMPLATE_INCOMPLETE",
      "This schedule group is missing a course."
    );
  }
}

async function assertOfferingsPublished(slots) {
  const offeringIds = [...new Set(slots.map(offeringKey).filter(Boolean))];

  if (offeringIds.length === 0) {
    return;
  }

  const offerings = await CourseOffering.find({ _id: { $in: offeringIds } })
    .select("published")
    .lean();
  const published = new Set(
    offerings.filter((offering) => offering.published).map((offering) => String(offering._id))
  );

  if (offeringIds.some((id) => !published.has(id))) {
    throw new AssignStandardGroupError(
      409,
      "OFFERING_UNPUBLISHED",
      "This schedule group uses a course offering that is not published."
    );
  }
}

function assertCapacity(slots, toClaim) {
  const claimIds = new Set(toClaim.map((id) => refId(id)));
  const full = slots.find(
    (slot) => claimIds.has(refId(slot)) && slot.assignedCount >= slot.maxCapacity
  );

  if (full) {
    throw new AssignStandardGroupError(
      409,
      "GROUP_FULL",
      "A destination slot has no remaining seats."
    );
  }
}

// The lecture group a template belongs to: its lectures' group number, else
// the lecture group stored on its tutorials and labs, else its own number.
function templateLectureGroup(template, slots) {
  const lecture = slots.find((slot) => slot?.type === "Lecture");

  if (lecture) {
    return lecture.groupNumber;
  }

  const child = slots.find((slot) => slot?.lectureGroup != null);
  return child ? child.lectureGroup : template.groupNumber;
}

function groupSummary(template, slots = template.slots ?? []) {
  const tutorialNumbers = [
    ...new Set(slots.filter((slot) => slot?.type === "Tutorial").map((slot) => slot.groupNumber)),
  ].sort((left, right) => left - right);

  return {
    templateId: String(template._id),
    groupNumber: template.groupNumber,
    major: template.major,
    semester: template.semester,
    courseCodes: courseCodesFromSlots(slots),
    slotCount: slots.length,
    lectureGroup: templateLectureGroup(template, slots),
    tutorialNumbers,
    // The template's real timetable, so the page can draw it
    slots: slots.map((slot) => ({
      id: String(slot._id),
      courseCode: slot.course?.code ?? "",
      courseName: slot.course?.name ?? "",
      type: slot.type,
      groupNumber: slot.groupNumber,
      lectureGroup: slot.lectureGroup ?? null,
      day: slot.day,
      startTime: slot.startTime,
      endTime: slot.endTime,
      room: slot.room,
      maxCapacity: slot.maxCapacity,
      assignedCount: slot.assignedCount ?? 0,
    })),
  };
}

function assignmentPayload({ student, term, template, schedule, courseCodes, slotIds }) {
  return {
    studentId: student.studentId,
    term: termPayload(term),
    status: schedule.status,
    templateId: String(template._id),
    groupNumber: template.groupNumber,
    major: template.major,
    semester: template.semester,
    courseCodes,
    slotIds: slotIds.map((id) => refId(id)),
    processedAt: schedule.processedAt ? new Date(schedule.processedAt).toISOString() : null,
  };
}

// Undo releases first, then claims, so a failed request keeps the previous counts.
export async function rollbackSlotCounts(claimed = [], released = []) {
  for (const id of [...released].reverse()) {
    await Slot.updateOne({ _id: id }, { $inc: { assignedCount: 1 } });
  }

  for (const id of [...claimed].reverse()) {
    await Slot.updateOne(
      { _id: id, assignedCount: { $gt: 0 } },
      { $inc: { assignedCount: -1 } }
    );
  }
}

// Conditional updates. A slot that lost its last seat between validation and
// the write is rejected, and any counts already changed are put back.
export async function changeSlotCounts(toClaim = [], toRelease = []) {
  const claimed = [];
  const released = [];

  try {
    for (const id of toClaim) {
      const updated = await Slot.findOneAndUpdate(
        { _id: id, $expr: { $lt: ["$assignedCount", "$maxCapacity"] } },
        { $inc: { assignedCount: 1 } }
      );

      if (!updated) {
        throw new AssignStandardGroupError(
          409,
          "GROUP_FULL",
          "A destination slot has no remaining seats."
        );
      }

      claimed.push(id);
    }

    for (const id of toRelease) {
      const updated = await Slot.findOneAndUpdate(
        { _id: id, assignedCount: { $gt: 0 } },
        { $inc: { assignedCount: -1 } }
      );

      if (!updated) {
        throw new AssignStandardGroupError(
          500,
          "COUNT_RELEASE_FAILED",
          "The assignment could not be completed."
        );
      }

      released.push(id);
    }

    return { claimed, released };
  } catch (error) {
    try {
      await rollbackSlotCounts(claimed, released);
    } catch (rollbackError) {
      console.error("Failed to roll back slot counts:", rollbackError);
    }

    throw error;
  }
}

async function defaultWriteSchedule({
  student,
  term,
  template,
  courseIds,
  slotIds,
  coordinatorId,
  now,
  existing,
}) {
  const fields = {
    student: student._id,
    term: term._id,
    studentType: "normal",
    template: template._id,
    courses: courseIds,
    slots: slotIds,
    status: "Schedule Assigned",
    processedAt: now,
    processedBy: coordinatorId,
    blockingStep: null,
  };

  if (!existing) {
    return StudentSchedule.create(fields);
  }

  const updated = await StudentSchedule.findOneAndUpdate(
    { _id: existing._id, status: "Schedule Assigned" },
    { $set: fields },
    { returnDocument: "after", runValidators: true }
  );

  if (!updated) {
    throw new AssignStandardGroupError(
      409,
      "SCHEDULE_NOT_REASSIGNABLE",
      "This student's group can no longer be reassigned."
    );
  }

  return updated;
}

async function publishedOfferingIds(templates) {
  const offeringIds = [
    ...new Set(
      templates.flatMap((template) => (template.slots ?? []).map(offeringKey).filter(Boolean))
    ),
  ];
  const offerings = await CourseOffering.find({
    _id: { $in: offeringIds },
    published: true,
  })
    .select("_id")
    .lean();

  return new Set(offerings.map((offering) => String(offering._id)));
}

function isListedGroup(template, term, student, publishedOfferings) {
  return (
    template.published &&
    refId(template.term) === refId(term) &&
    template.major === student.major &&
    template.semester === student.currentSemester &&
    template.slots.every(
      (slot) => slot?.course && publishedOfferings.has(offeringKey(slot))
    )
  );
}

export async function getStandardGroupAssignment(studentId, now = new Date()) {
  const student = await loadNormalStudent(studentId);
  const term = await loadCurrentTerm(now);
  const schedule = await StudentSchedule.findOne({
    student: student._id,
    term: term._id,
  })
    .select("template")
    .populate({ path: "template", select: "groupNumber major semester" })
    .lean();

  const templates = await ScheduleTemplate.find({
    term: term._id,
    major: student.major,
    semester: student.currentSemester,
  })
    .populate({
      path: "slots",
      select:
        "course offering type groupNumber lectureGroup day startTime endTime room maxCapacity assignedCount",
      populate: { path: "course", select: "code name" },
    })
    .lean();

  const publishedOfferings = await publishedOfferingIds(templates);
  const groups = templates
    .filter((template) => isListedGroup(template, term, student, publishedOfferings))
    .map((template) => groupSummary(template))
    .sort((left, right) => left.groupNumber - right.groupNumber);

  const current = schedule?.template;

  return {
    student: {
      studentId: student.studentId,
      fullName: student.fullName,
      major: student.major,
      currentSemester: student.currentSemester,
    },
    term: termPayload(term),
    currentGroup: current
      ? {
          templateId: String(current._id),
          groupNumber: current.groupNumber,
          major: current.major,
          semester: current.semester,
        }
      : null,
    groups,
  };
}

export async function assignStandardGroup({
  studentId,
  templateId,
  coordinatorId,
  now = new Date(),
  writeSchedule = defaultWriteSchedule,
}) {
  const student = await loadNormalStudent(studentId);
  const term = await loadCurrentTerm(now);
  assertTemplateId(templateId);

  const template = await loadTemplate(templateId);
  const schedule = await loadSchedule(student._id, term._id);

  if (schedule && schedule.status !== "Schedule Assigned") {
    throw new AssignStandardGroupError(
      409,
      "SCHEDULE_NOT_REASSIGNABLE",
      "This student's schedule is in a swap status, so their group cannot be reassigned."
    );
  }

  if (schedule && refId(schedule.template) === String(template._id)) {
    return assignmentPayload({
      student,
      term,
      template,
      schedule,
      courseCodes: courseCodesFromCourses(schedule.courses),
      slotIds: schedule.slots ?? [],
    });
  }

  assertTemplateRules(template, term, student);
  await assertOfferingsPublished(template.slots);

  const destinationSlotIds = template.slots.map((slot) => slot._id);
  const currentSlotIds = schedule?.slots ?? [];
  const toClaim = slotIdDifference(destinationSlotIds, currentSlotIds);
  const toRelease = slotIdDifference(currentSlotIds, destinationSlotIds);

  assertCapacity(template.slots, toClaim);

  let counts = null;

  try {
    counts = await changeSlotCounts(toClaim, toRelease);
    const saved = await writeSchedule({
      student,
      term,
      template,
      courseIds: distinctCourseIds(template.slots),
      slotIds: destinationSlotIds,
      coordinatorId,
      now,
      existing: schedule,
    });

    return assignmentPayload({
      student,
      term,
      template,
      schedule: saved,
      courseCodes: courseCodesFromSlots(template.slots),
      slotIds: destinationSlotIds,
    });
  } catch (error) {
    if (counts) {
      try {
        await rollbackSlotCounts(counts.claimed, counts.released);
      } catch (rollbackError) {
        console.error("Failed to roll back slot counts after assignment:", rollbackError);
      }
    }

    if (isDuplicateKey(error)) {
      throw new AssignStandardGroupError(
        409,
        "SCHEDULE_NOT_REASSIGNABLE",
        "This student's group can no longer be reassigned."
      );
    }

    throw error;
  }
}
