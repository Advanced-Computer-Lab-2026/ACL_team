import mongoose from "mongoose";

import Course from "../models/Course.js";
import AcademicTerm from "../models/AcademicTerm.js";
import CourseOffering from "../models/CourseOffering.js";
import Slot, { DEFAULT_CAPACITY } from "../models/Slot.js";
import StudentSchedule from "../models/StudentSchedule.js";

// If your instructors live in their own model file and nothing else imports
// it, uncomment the next line so the model is registered with Mongoose:
// import "../models/Instructor.js";

/* ------------------------------------------------------------------ *
 * CONFIGURATION
 * ------------------------------------------------------------------ */

const OFFICIAL_TIME_SLOTS = [
  { id: 1, startTime: "08:15", endTime: "09:45" },
  { id: 2, startTime: "10:00", endTime: "11:30" },
  { id: 3, startTime: "11:45", endTime: "13:15" },
  { id: 4, startTime: "13:45", endTime: "15:15" },
  { id: 5, startTime: "15:45", endTime: "17:15" },
];

const VALID_SLOT_TYPES = ["Lecture", "Tutorial", "Lab"];

// Must match the enum in models/Slot.js (GUC week: Saturday - Thursday)
const VALID_DAYS = [
  "Saturday",
  "Sunday",
  "Monday",
  "Tuesday",
  "Wednesday",
  "Thursday",
];

// Every schedule that still holds the offering's slots. Only schedules that
// have not started (Not Started, Draft, Reopened) are left out.
const ACTIVE_SCHEDULE_STATUSES = [
  "Schedule Assigned",
  "Swap Request Open",
  "Swap Completed",
  "Swap Withdrawn",
  "Swap Expired",
  "Ready for Student Review",
  "Change Request Pending",
  "Pending Approval",
  "Awaiting Payment Choice",
  "Deferred to Next Installment",
  "Ready to Process",
  "Processed",
];

// Winter runs the odd semesters and Spring the even ones. Summer is open.
const SEASON_SEMESTER_PARITY = { Winter: 1, Spring: 0 };

// Set to false if two slots may share a room at the same time
const ENFORCE_ROOM_CLASH = true;

/*
 * Where instructors are stored. The first registered model in this list
 * is used. When it is the User model, only users whose role contains
 * "instructor" are offered in the picker.
 */
const INSTRUCTOR_MODEL_NAMES = ["Instructor"];
const INSTRUCTOR_ID_FIELDS = [
  "instructorId",
  "universityId",
  "staffId",
  "employeeId",
  "userId",
];
const INSTRUCTOR_NAME_FIELDS = ["name", "fullName", "displayName"];

const HEX24 = /^[a-f0-9]{24}$/i;

/* ------------------------------------------------------------------ *
 * GENERAL HELPERS
 * ------------------------------------------------------------------ */

function isAdmin(req) {
  return req.user?.role === "administrator";
}

function isOfficialTimeSlot(startTime, endTime) {
  return OFFICIAL_TIME_SLOTS.some(
    (s) => s.startTime === startTime && s.endTime === endTime
  );
}

function sendError(res, error, label, fallback) {
  console.error(`${label}:`, error);

  if (error?.code === 11000) {
    const duplicateKey = Object.keys(error.keyValue || {});
    const conflictFields = duplicateKey.join(", ");
    return res.status(409).json({
      message: `Database conflict: The combination of ${conflictFields} already exists. If you are adding a second slot for the same group, ensure the day or time is different.`,
    });
  }

  if (error?.name === "ValidationError") {
    return res.status(400).json({ message: error.message });
  }

  if (error?.name === "CastError") {
    return res.status(400).json({ message: "Invalid ID supplied." });
  }

  return res.status(500).json({ message: error.message || fallback });
}

function courseLabel(course) {
  return (
    course?.code ||
    course?.courseCode ||
    course?.courseId ||
    String(course?._id || course || "course")
  );
}

export { courseLabel };

function isSpecialCourse(course) {
  const code = courseLabel(course);
  const specialPrefixes = ["DE", "AS", "SM", "CPS", "RPW"];
  return specialPrefixes.some((prefix) => code.startsWith(prefix));
}

/* 2 hours = 1 lecture, tutorial or lab: required slots per week = ceil(hours / 2) */
const requiredMeetings = (hours) => Math.ceil(Number(hours || 0) / 2);

function requiredComponents(course) {
  return {
    Lecture: requiredMeetings(course?.lectureHours),
    Tutorial: requiredMeetings(course?.tutorialHours),
    Lab: requiredMeetings(course?.labHours),
  };
}

// A course can only have the kinds of slot it has hours for
function checkSlotAllowedForCourse(course, slot) {
  const required = requiredComponents(course);
  if (Object.values(required).every((n) => n === 0)) return null; // hours unknown
  if (required[slot.type] === 0) {
    return `${courseLabel(course)} has no ${String(slot.type).toLowerCase()} hours in the curriculum.`;
  }
  return null;
}
/* ------------------------------------------------------------------ *
 * INSTRUCTOR HELPERS (names instead of raw IDs)
 * ------------------------------------------------------------------ */

function instructorModel() {
  for (const name of INSTRUCTOR_MODEL_NAMES) {
    if (mongoose.models[name]) return mongoose.models[name];
  }
  return null;
}

function instructorIdFields(Model) {
  // Only String fields can be matched against typed IDs like "61-12666"
  return INSTRUCTOR_ID_FIELDS.filter(
    (field) => Model.schema.path(field)?.instance === "String"
  );
}

const rawInstructorValue = (value) =>
  String(value?._id ?? value ?? "").trim();

function toInstructorView(doc) {
  const name =
    INSTRUCTOR_NAME_FIELDS.map((f) => doc[f]).find(Boolean) ||
    [doc.firstName, doc.lastName].filter(Boolean).join(" ") ||
    doc.email ||
    String(doc._id);

  const instructorId =
    INSTRUCTOR_ID_FIELDS.map((f) => doc[f]).find(Boolean) || "";

  return {
    _id: String(doc._id),
    name,
    instructorId: String(instructorId),
    email: doc.email || "",
  };
}

/** Map every known raw value (ObjectId or staff ID) to an instructor view. */
async function lookupInstructors(raws) {
  const Model = instructorModel();
  const map = new Map();

  if (!Model || raws.length === 0) return map;

  const idFields = instructorIdFields(Model);
  const hex = raws.filter((r) => HEX24.test(r));
  const or = [];

  if (hex.length) or.push({ _id: { $in: hex } });
  for (const field of idFields) or.push({ [field]: { $in: raws } });

  if (or.length === 0) return map;

  const docs = await Model.find({ $or: or })
    .select("-password -passwordHash")
    .lean();

  for (const doc of docs) {
    const view = toInstructorView(doc);
    map.set(view._id, view);

    for (const field of idFields) {
      if (doc[field] !== undefined && doc[field] !== null) {
        map.set(String(doc[field]), view);
      }
    }
  }

  return map;
}

/** Turn whatever the client sent into stored instructor IDs. */
async function resolveInstructors(input) {
  const raws = [...new Set(input.map(rawInstructorValue).filter(Boolean))];

  // No instructor model found: keep the values exactly as typed
  if (!instructorModel()) return { ids: raws };

  const map = await lookupInstructors(raws);
  const ids = [];

  for (const raw of raws) {
    const view = map.get(raw);

    if (!view) {
      return { error: `Instructor "${raw}" was not found.` };
    }

    if (!ids.includes(view._id)) ids.push(view._id);
  }

  return { ids };
}

/** Replace raw instructor values with { _id, name, instructorId }. */
async function decorateInstructors(offerings) {
  const raws = new Set();

  for (const offering of offerings) {
    for (const value of offering.instructors || []) {
      const raw = rawInstructorValue(value);
      if (raw) raws.add(raw);
    }
  }

  const map = await lookupInstructors([...raws]);

  return offerings.map((offering) => ({
    ...offering,
    instructors: (offering.instructors || []).map((value) => {
      const raw = rawInstructorValue(value);

      return (
        map.get(raw) || { _id: raw, name: raw, instructorId: raw, email: "" }
      );
    }),
  }));
}

/* ------------------------------------------------------------------ *
 * VALIDATION HELPERS
 * ------------------------------------------------------------------ */

function validateEligibleGroups(groups, courseDoc) {
  if (!Array.isArray(groups)) {
    return { error: "Eligible groups must be an array." };
  }

  const clean = [];

  for (const group of groups) {
    const major = String(group?.major || "").trim();
    const semester = Number(group?.semester);

    if (!major || !Number.isInteger(semester) || semester < 1) {
      return {
        error:
          "Each eligible group needs a major and a semester of at least 1.",
      };
    }

    if (!clean.some((g) => g.major === major && g.semester === semester)) {
      clean.push({ major, semester });
    }
  }

  if (clean.length === 0) {
    if (isSpecialCourse(courseDoc)) {
      return { groups: [] };
    } else {
      return { error: "Select at least one eligible major/semester group." };
    }
  }

  // Special courses: Ignore major, but keep semester constant
  if (isSpecialCourse(courseDoc)) {
    const curriculum = Array.isArray(courseDoc?.curriculum) ? courseDoc.curriculum : [];
    for (const group of clean) {
      const inCurriculum = curriculum.some(
        (c) => Number(c.semester) === group.semester
      );

      if (!inCurriculum) {
        return {
          error: `Semester ${group.semester} is not valid for this special course.`,
        };
      }
    }
    return { groups: clean };
  }

  const curriculum = Array.isArray(courseDoc?.curriculum)
    ? courseDoc.curriculum
    : [];

  if (curriculum.length > 0) {
    for (const group of clean) {
      const inCurriculum = curriculum.some(
        (c) =>
          String(c.major || "").trim() === group.major &&
          Number(c.semester) === group.semester
      );

      if (!inCurriculum) {
        return {
          error: `${group.major} semester ${group.semester} is not in this course's curriculum.`,
        };
      }
    }
  }

  return { groups: clean };
}

function checkSlot(slot, courseDoc) {
  if (!VALID_SLOT_TYPES.includes(slot.type)) {
    return "Slot type must be Lecture, Tutorial, or Lab.";
  }

  if (!VALID_DAYS.includes(slot.day)) {
    return "Invalid teaching day.";
  }

  if (!isOfficialTimeSlot(slot.startTime, slot.endTime)) {
    return "Invalid time slot. Please use one of the official university teaching periods.";
  }

  if (
    !Number.isInteger(Number(slot.groupNumber)) ||
    Number(slot.groupNumber) < 1
  ) {
    return "Group number must be a whole number of at least 1.";
  }

  // A tutorial or lab belongs to a lecture group
  // Exception: Special courses do not require a lecture group for tutorials/labs
  const hasNoLectureHours =
  Number(courseDoc?.lectureHours ?? 0) === 0;

if (
  !isSpecialCourse(courseDoc) &&
  !hasNoLectureHours &&
  slot.type !== "Lecture" &&
  (!Number.isInteger(Number(slot.lectureGroup)) ||
    Number(slot.lectureGroup) < 1)
) {
  return `A ${String(slot.type).toLowerCase()} needs the lecture group it belongs to (a whole number of at least 1).`;
}

  if (!slot.room || !String(slot.room).trim()) {
    return "Room is required.";
  }

  if (
    !Number.isInteger(Number(slot.maxCapacity)) ||
    Number(slot.maxCapacity) < 1
  ) {
    return "Maximum capacity must be a whole number of at least 1.";
  }

  return null;
}

async function findRoomClash({ term, day, room, startTime, endTime, excludeSlotId }) {
  if (!ENFORCE_ROOM_CLASH) return null;

  // Overlapping times clash, not only identical ones
  const query = {
    term,
    day,
    startTime: { $lt: endTime },
    endTime: { $gt: startTime },
    room: String(room).trim(),
  };

  if (excludeSlotId) query._id = { $ne: excludeSlotId };

  return Slot.findOne(query)
    .collation({ locale: "en", strength: 2 })
    .lean();
}

/* An instructor cannot teach two overlapping slots in the same term */
async function findInstructorClash({ term, day, startTime, endTime, instructors, excludeSlotId, excludeOfferingId }) {
  const names = (instructors || []).map((i) => String(i).trim().toLowerCase()).filter(Boolean);
  if (names.length === 0) return null;

  const query = {
    term,
    day,
    startTime: { $lt: endTime },
    endTime: { $gt: startTime },
  };

  if (excludeSlotId) query._id = { $ne: excludeSlotId };

  const candidates = await Slot.find(query).populate("offering", "instructors").populate("course", "code").lean();

  for (const other of candidates) {
    if (excludeOfferingId && String(other.offering?._id) === String(excludeOfferingId)) continue;

    const shared = (other.offering?.instructors || []).find((i) => names.includes(String(i).trim().toLowerCase()));
    if (shared) return { slot: other, instructor: shared };
  }

  return null;
}

const instructorClashMessage = ({ slot, instructor }) =>
  `Instructor ${instructor} already teaches ${slot.course?.code || "another course"} on ${slot.day} ${slot.startTime}-${slot.endTime}.`;

/* Same type + group number cannot meet twice at overlapping times in one offering */
async function findGroupDuplicate({ offering, type, groupNumber, day, startTime, endTime, excludeSlotId }) {
  const query = {
    offering,
    type,
    groupNumber: Number(groupNumber),
    day,
    startTime: { $lt: endTime },
    endTime: { $gt: startTime },
  };

  if (excludeSlotId) query._id = { $ne: excludeSlotId };

  return Slot.findOne(query).lean();
}

/* Offerings can only be created for a term that has not started */
function checkTermNotStarted(termDoc, now = new Date()) {
  if (new Date(termDoc.termStart) <= now) {
    return `${termDoc.season} ${termDoc.academicYear} has already started, so offerings can no longer be created for it.`;
  }
  return null;
}

/* The course must be taught in this season, and in matching odd/even semesters */
function checkCourseFitsTerm(courseDoc, termDoc, groups) {
  const seasons = courseDoc?.offeringSeason || [];

  if (seasons.length > 0 && !seasons.includes(termDoc.season)) {
    return `${courseLabel(courseDoc)} is only taught in ${seasons.join(" / ")}, not in the ${termDoc.season} term.`;
  }

  const parity = SEASON_SEMESTER_PARITY[termDoc.season];

  if (parity !== undefined) {
    const wrong = (groups || []).find((g) => Number(g.semester) % 2 !== parity);

    if (wrong) {
      return `${termDoc.season} term runs ${parity ? "odd" : "even"} semesters, so ${wrong.major} semester ${wrong.semester} cannot be eligible.`;
    }
  }

  return null;
}

/* A missing capacity falls back to the default for the slot type */
function withDefaultCapacity(slot) {
  const missing = slot.maxCapacity === undefined || slot.maxCapacity === null || slot.maxCapacity === "";
  return missing ? { ...slot, maxCapacity: DEFAULT_CAPACITY[slot.type] } : slot;
}

/* Only tutorials and labs carry a lecture group */
const lectureGroupOf = (slot) =>
  slot.type === "Lecture" ? undefined : Number(slot.lectureGroup);

/*
 * Any number of tutorial (or lab) numbers may be created for a lecture group,
 * as long as their seats together do not exceed that lecture group's
 * maximum capacity. Takes every slot of the offering after the change.
 * Slots without a lecture group (older data) are not checked.
 */
function checkSectionCapacity(allSlots, courseDoc) {
  // Special courses: Bypass lecture capacity check since there might be no lecture
  if (
    isSpecialCourse(courseDoc) ||
    Number(courseDoc?.lectureHours ?? 0) === 0
  ) {
    return null;
  }

  const lectureCapacity = new Map();

  for (const s of allSlots) {
    if (s.type !== "Lecture") continue;
    const g = Number(s.groupNumber);
    lectureCapacity.set(g, Math.max(lectureCapacity.get(g) || 0, Number(s.maxCapacity)));
  }

  for (const type of ["Tutorial", "Lab"]) {
    const sections = new Map(); // `${lectureGroup}|${number}` -> capacity
    const parentOf = new Map(); // number -> lecture group

    for (const s of allSlots) {
      if (s.type !== type || !s.lectureGroup) continue;
      const number = Number(s.groupNumber);
      const parent = Number(s.lectureGroup);

      if (parentOf.has(number) && parentOf.get(number) !== parent) {
        return `${type} ${number} cannot belong to lecture groups ${parentOf.get(number)} and ${parent} at once.`;
      }

      parentOf.set(number, parent);
      const key = `${parent}|${number}`;
      sections.set(key, Math.max(sections.get(key) || 0, Number(s.maxCapacity)));
    }

    const totals = new Map();

    for (const [key, capacity] of sections) {
      const parent = Number(key.split("|")[0]);
      totals.set(parent, (totals.get(parent) || 0) + capacity);
    }

    for (const [parent, total] of totals) {
      if (!lectureCapacity.has(parent)) {
        return `Lecture group ${parent} does not exist yet. Create it before adding ${type.toLowerCase()}s to it.`;
      }

      if (total > lectureCapacity.get(parent)) {
        return `${type}s of lecture group ${parent} would total ${total} seats, more than the lecture group's maximum capacity (${lectureCapacity.get(parent)}).`;
      }
    }
  }

  return null;
}

/* Another group of the same type may not exceed the slots the course hours allow */
async function checkGroupSlotLimit({ offering, courseDoc, merged, excludeSlotId }) {
  const limit = requiredComponents(courseDoc)[merged.type];
  if (!(limit > 0)) return null;

  const query = { offering, type: merged.type, groupNumber: Number(merged.groupNumber) };
  if (excludeSlotId) query._id = { $ne: excludeSlotId };

  const currentCount = await Slot.countDocuments(query);

  return currentCount >= limit
    ? `Group ${merged.groupNumber} already has the maximum allowed ${merged.type} slots (${limit}) for this course.`
    : null;
}

const roomClashMessage = (slot) =>
  `Room ${slot.room} is already booked on ${slot.day} ${slot.startTime}-${slot.endTime}.`;

/* ------------------------------------------------------------------ *
 * VIEW BUILDERS
 * ------------------------------------------------------------------ */

/** Add slots (with remaining capacity) and instructor names. */
async function buildOfferingViews(offerings) {
  const ids = offerings.map((o) => o._id);

  const slots = ids.length
    ? await Slot.find({ offering: { $in: ids } })
        .sort({ type: 1, groupNumber: 1 })
        .lean()
    : [];

  const byOffering = {};

  for (const slot of slots) {
    const key = String(slot.offering);
    const assignedCount = Number(slot.assignedCount || 0);

    (byOffering[key] ||= []).push({
      ...slot,
      assignedCount,
      remainingCapacity: Math.max(
        0,
        Number(slot.maxCapacity || 0) - assignedCount
      ),
    });
  }

  const withSlots = offerings.map((o) => ({
    ...o,
    slots: byOffering[String(o._id)] || [],
  }));

  return decorateInstructors(withSlots);
}

async function loadOfferingView(id) {
  const offering = await CourseOffering.findById(id)
    .populate("course")
    .populate("term")
    .lean();

  if (!offering) return null;

  const [view] = await buildOfferingViews([offering]);
  return view;
}

/* ------------------------------------------------------------------ *
 * SCHEDULE / PUBLISH HELPERS
 * ------------------------------------------------------------------ */

async function usedByActiveSchedule(offeringId) {
  const slotIds = await Slot.find({ offering: offeringId }).distinct("_id");
  if (slotIds.length === 0) return false;

  return Boolean(
    await StudentSchedule.exists({
      slots: { $in: slotIds },
      status: { $in: ACTIVE_SCHEDULE_STATUSES },
    })
  );
}

async function publishBlockers(offering) {
  const issues = [];

  const slots = await Slot.find({ offering: offering._id }).select("type").lean();
  const course =
    offering.course?.lectureHours !== undefined
      ? offering.course
      : await Course.findById(offering.course).lean();

  if (isSpecialCourse(course)) {
    // Special courses (English/German) bypass these specific publishing requirements:
    // 1. They don't need explicitly listed eligible groups (they are open to all).
    // 2. They don't require a lecture slot.

    // We still check if they have AT LEAST one slot (of any type) and at least one instructor.
    if (slots.length === 0) issues.push("it has no slots");
    if (!offering.instructors || offering.instructors.length === 0) {
      issues.push("it has no instructors");
    }

    return issues;
  }

  // Standard Course Logic
  if (slots.length === 0) issues.push("it has no slots");
  if (!offering.instructors || offering.instructors.length === 0) {
    issues.push("it has no instructors");
  }
  if (!offering.eligibleGroups || offering.eligibleGroups.length === 0) {
    issues.push("it has no eligible major/semester groups");
  }

  const required = requiredComponents(course);

  for (const type of VALID_SLOT_TYPES) {
    const have = slots.filter((s) => s.type === type).length;
    if (have < required[type]) {
      issues.push(`it needs at least ${required[type]} ${type.toLowerCase()} slot(s) but has ${have}`);
    }
  }

  return issues;
}

/* ------------------------------------------------------------------ *
 * INSTRUCTOR LIST (for the picker)
 * ------------------------------------------------------------------ */

export async function listInstructors(req, res) {
  try {
    const Model = instructorModel();

    if (!Model) {
      return res.status(200).json({ instructors: [] });
    }

    const filter = Model.schema.path("role") ? { role: /instructor/i } : {};

    const docs = await Model.find(filter)
      .select("-password -passwordHash")
      .lean();

    const instructors = docs
      .map(toInstructorView)
      .sort((a, b) => a.name.localeCompare(b.name));

    return res.status(200).json({ instructors });
  } catch (error) {
    return sendError(
      res,
      error,
      "listInstructors",
      "Failed to load instructors."
    );
  }
}

/* ------------------------------------------------------------------ *
 * CREATE OFFERING  (Req. 22)
 * ------------------------------------------------------------------ */

export async function createCourseOffering(req, res) {
  try {
    const {
      course,
      term,
      instructors = [],
      eligibleGroups = [],
      slots: rawSlots = [],
    } = req.body;

    // A missing capacity falls back to the default for the slot type
    const slots = Array.isArray(rawSlots) ? rawSlots.map(withDefaultCapacity) : rawSlots;

    if (!course) {
      return res.status(400).json({ message: "Course is required." });
    }
    if (!term) {
      return res.status(400).json({ message: "Academic term is required." });
    }
    if (!Array.isArray(instructors)) {
      return res
        .status(400)
        .json({ message: "Instructors must be an array." });
    }
    if (!Array.isArray(slots) || slots.length === 0) {
      return res.status(400).json({
        message: "At least one lecture, tutorial, or lab slot is required.",
      });
    }

    const courseDoc = await Course.findById(course);
    if (!courseDoc) {
      return res.status(404).json({ message: "Course not found." });
    }

    const termDoc = await AcademicTerm.findById(term);
    if (!termDoc) {
      return res.status(404).json({ message: "Academic term not found." });
    }

    const termStarted = checkTermNotStarted(termDoc);
    if (termStarted) {
      return res.status(400).json({ message: termStarted });
    }

    const existing = await CourseOffering.findOne({ course, term });
    if (existing) {
      return res.status(409).json({
        message:
          "A course offering for this course already exists in this academic term.",
      });
    }

    const groupResult = validateEligibleGroups(eligibleGroups, courseDoc);
    if (groupResult.error) {
      return res.status(400).json({ message: groupResult.error });
    }

    const wrongSeason = checkCourseFitsTerm(courseDoc, termDoc, groupResult.groups);
    if (wrongSeason) {
      return res.status(400).json({ message: wrongSeason });
    }

    const instructorResult = await resolveInstructors(instructors);
    if (instructorResult.error) {
      return res.status(400).json({ message: instructorResult.error });
    }

    const typeGroupKeys = new Set();
    const roomKeys = new Set();

    for (let i = 0; i < slots.length; i++) {
      const slot = slots[i];
      const problem = checkSlot(slot, courseDoc);

      if (problem) {
        return res.status(400).json({ message: `Slot ${i + 1}: ${problem}` });
      }
      const notAllowed = checkSlotAllowedForCourse(courseDoc, slot);
      if (notAllowed) {
        return res.status(400).json({ message: `Slot ${i + 1}: ${notAllowed}` });
      }
      const typeKey = `${slot.type}-${Number(slot.groupNumber)}-${slot.day}-${slot.startTime}`;
      if (typeGroupKeys.has(typeKey)) {
        return res.status(400).json({
          message: `Duplicate ${slot.type} group ${slot.groupNumber} in this offering.`,
        });
      }
      typeGroupKeys.add(typeKey);

      // Earlier slots of this same request: same group may not overlap itself,
      // and one room cannot hold two overlapping slots
      for (let k = 0; k < i; k++) {
        const prev = slots[k];
        const overlaps =
          prev.day === slot.day &&
          prev.startTime < slot.endTime &&
          slot.startTime < prev.endTime;

        if (!overlaps) continue;

        if (prev.type === slot.type && Number(prev.groupNumber) === Number(slot.groupNumber)) {
          return res.status(400).json({
            message: `Slot ${i + 1}: ${slot.type} group ${slot.groupNumber} is already scheduled at ${slot.day} ${prev.startTime}-${prev.endTime} in this offering.`,
          });
        }

        if (ENFORCE_ROOM_CLASH && String(prev.room).trim().toLowerCase() === String(slot.room).trim().toLowerCase()) {
          return res.status(409).json({
            message: `Slot ${i + 1}: room ${slot.room} is used twice on ${slot.day} ${slot.startTime}-${slot.endTime} in this offering.`,
          });
        }
      }

      const sameGroupCount = slots.filter(
        (x) => x.type === slot.type && Number(x.groupNumber) === Number(slot.groupNumber)
      ).length;
      const groupLimit = requiredComponents(courseDoc)[slot.type];

      if (groupLimit > 0 && sameGroupCount > groupLimit) {
        return res.status(400).json({
          message: `Slot ${i + 1}: group ${slot.groupNumber} has more than the ${groupLimit} ${slot.type} slot(s) this course allows.`,
        });
      }

      const instructorClash = await findInstructorClash({
        term,
        day: slot.day,
        startTime: slot.startTime,
        endTime: slot.endTime,
        instructors: instructorResult.ids,
      });

      if (instructorClash) {
        return res.status(409).json({ message: `Slot ${i + 1}: ${instructorClashMessage(instructorClash)}` });
      }

      if (ENFORCE_ROOM_CLASH) {
        const roomKey = `${slot.day}|${slot.startTime}|${String(slot.room)
          .trim()
          .toLowerCase()}`;

        if (roomKeys.has(roomKey)) {
          return res.status(409).json({
            message: `Slot ${i + 1}: room ${slot.room} is used twice on ${slot.day} ${slot.startTime}-${slot.endTime} in this offering.`,
          });
        }
        roomKeys.add(roomKey);

        const clash = await findRoomClash({
          term,
          day: slot.day,
          room: slot.room,
          startTime: slot.startTime,
          endTime: slot.endTime,
        });

        if (clash) {
          return res
            .status(409)
            .json({ message: `Slot ${i + 1}: ${roomClashMessage(clash)}` });
        }
      }
    }

    const sectionProblem = checkSectionCapacity(slots, courseDoc);
    if (sectionProblem) {
      return res.status(400).json({ message: sectionProblem });
    }

    const offering = await CourseOffering.create({
      course,
      term,
      instructors: instructorResult.ids,
      eligibleGroups: groupResult.groups,
      published: false,
    });

    try {
      const createdSlots = await Slot.insertMany(
        slots.map((slot) => ({
          offering: offering._id,
          course: offering.course,
          term: offering.term,
          type: slot.type,
          groupNumber: Number(slot.groupNumber),
          lectureGroup: lectureGroupOf(slot),
          day: slot.day,
          startTime: slot.startTime,
          endTime: slot.endTime,
          room: String(slot.room).trim(),
          maxCapacity: Number(slot.maxCapacity),
        }))
      );

      return res.status(201).json({
        message: "Course offering created successfully.",
        offering: await loadOfferingView(offering._id),
        slots: createdSlots,
      });
    } catch (slotError) {
      await Slot.deleteMany({ offering: offering._id });
      await CourseOffering.deleteOne({ _id: offering._id });
      throw slotError;
    }
  } catch (error) {
    return sendError(
      res,
      error,
      "createCourseOffering",
      "Failed to create course offering."
    );
  }
}

/* ------------------------------------------------------------------ *
 * VIEW OFFERINGS  (Req. 23)
 * ------------------------------------------------------------------ */

export async function getCourseOfferingsByTerm(req, res) {
  try {
    const { term, publishedOnly } = req.query;

    if (!term) {
      return res.status(400).json({ message: "Academic term is required." });
    }

    const filter = { term };

    if (!isAdmin(req) || publishedOnly === true || publishedOnly === "true") {
      filter.published = true;
    }

    const offerings = await CourseOffering.find(filter)
      .populate("course")
      .populate("term")
      .lean();

    const result = await buildOfferingViews(offerings);

    return res.status(200).json({
      term,
      count: result.length,
      offerings: result,
    });
  } catch (error) {
    return sendError(
      res,
      error,
      "getCourseOfferingsByTerm",
      "Failed to retrieve course offerings."
    );
  }
}

export async function getCourseOfferingById(req, res) {
  try {
    const offering = await loadOfferingView(req.params.id);

    if (!offering || (!isAdmin(req) && !offering.published)) {
      return res.status(404).json({ message: "Course offering not found." });
    }

    return res.status(200).json({ offering, slots: offering.slots });
  } catch (error) {
    return sendError(
      res,
      error,
      "getCourseOfferingById",
      "Failed to retrieve course offering."
    );
  }
}

export async function getCourseOfferingsByAcademicTerm(req, res) {
  try {
    const { season, academicYear } = req.body;

    if (!season || !academicYear) {
      return res.status(400).json({
        message: "Season and academic year are required.",
      });
    }

    const term = await AcademicTerm.findOne({ season, academicYear });
    if (!term) {
      return res.status(404).json({ message: "Academic term not found." });
    }

    const offerings = await CourseOffering.find({ term: term._id })
      .populate("course")
      .populate("term")
      .lean();

    const result = await buildOfferingViews(offerings);

    return res.status(200).json({ term, count: result.length, offerings: result });
  } catch (error) {
    return sendError(
      res,
      error,
      "getCourseOfferingsByAcademicTerm",
      "Failed to retrieve course offerings."
    );
  }
}

/* ------------------------------------------------------------------ *
 * UPDATE OFFERING  (Req. 25)
 * ------------------------------------------------------------------ */

export async function updateCourseOffering(req, res) {
  try {
    const { id } = req.params;

    const offering = await CourseOffering.findById(id);
    if (!offering) {
      return res.status(404).json({ message: "Course offering not found." });
    }

    const { instructors, eligibleGroups } = req.body;

    if (instructors !== undefined) {
      if (!Array.isArray(instructors)) {
        return res
          .status(400)
          .json({ message: "Instructors must be an array." });
      }

      const result = await resolveInstructors(instructors);
      if (result.error) {
        return res.status(400).json({ message: result.error });
      }

      if (offering.published && result.ids.length === 0) {
        return res.status(400).json({
          message:
            "A published offering must keep at least one instructor. Unpublish it first.",
        });
      }

      // New instructors must be free during every slot of this offering
      const ownSlots = await Slot.find({ offering: offering._id }).lean();

      for (const ownSlot of ownSlots) {
        const instructorClash = await findInstructorClash({
          term: offering.term,
          day: ownSlot.day,
          startTime: ownSlot.startTime,
          endTime: ownSlot.endTime,
          instructors: result.ids,
          excludeOfferingId: offering._id,
        });

        if (instructorClash) {
          return res.status(409).json({ message: instructorClashMessage(instructorClash) });
        }
      }

      offering.instructors = result.ids;
    }

    if (eligibleGroups !== undefined) {
      const courseDoc = await Course.findById(offering.course);
      const groupResult = validateEligibleGroups(eligibleGroups, courseDoc);

      if (groupResult.error) {
        return res.status(400).json({ message: groupResult.error });
      }

      const termDoc = await AcademicTerm.findById(offering.term);
      const wrongSeason = checkCourseFitsTerm(courseDoc, termDoc, groupResult.groups);

      if (wrongSeason) {
        return res.status(400).json({ message: wrongSeason });
      }

      offering.eligibleGroups = groupResult.groups;
    }

    await offering.save();

    return res.status(200).json({
      message: "Course offering updated successfully.",
      offering: await loadOfferingView(id),
    });
  } catch (error) {
    return sendError(
      res,
      error,
      "updateCourseOffering",
      "Failed to update course offering."
    );
  }
}

/* ------------------------------------------------------------------ *
 * ADD A SLOT  (Req. 25)
 * ------------------------------------------------------------------ */

export async function addCourseOfferingSlot(req, res) {
  try {
    const offering = await CourseOffering.findById(req.params.id);

    if (!offering) {
      return res.status(404).json({ message: "Course offering not found." });
    }

    const data = withDefaultCapacity(req.body);
    // "merged" was never defined in this handler; a new slot is just the request data
    const merged = data;
    const courseDoc = await Course.findById(offering.course);
    const problem = checkSlot(data, courseDoc);

    if (problem) {
      return res.status(400).json({ message: problem });
    }
    const notAllowed = checkSlotAllowedForCourse(courseDoc, merged);
    if (notAllowed) return res.status(400).json({ message: notAllowed });

    // VALIDATE SLOT LIMIT PER GROUP
    const overLimit = await checkGroupSlotLimit({ offering: offering._id, courseDoc, merged });
    if (overLimit) return res.status(400).json({ message: overLimit });

    const duplicate = await findGroupDuplicate({
      offering: offering._id,
      type: data.type,
      groupNumber: data.groupNumber,
      day: data.day,
      startTime: data.startTime,
      endTime: data.endTime,
    });

    if (duplicate) {
      return res.status(409).json({
        message: `${data.type} group ${data.groupNumber} already meets on ${duplicate.day} ${duplicate.startTime}-${duplicate.endTime}.`,
      });
    }

    // Tutorial / lab seats of a lecture group cannot exceed its lecture capacity
    const existingSlots = await Slot.find({ offering: offering._id }).lean();
    const sectionProblem = checkSectionCapacity([...existingSlots, data], courseDoc);
    if (sectionProblem) return res.status(400).json({ message: sectionProblem });

    const instructorClash = await findInstructorClash({
      term: offering.term,
      day: data.day,
      startTime: data.startTime,
      endTime: data.endTime,
      instructors: offering.instructors,
      excludeOfferingId: offering._id,
    });

    if (instructorClash) {
      return res.status(409).json({ message: instructorClashMessage(instructorClash) });
    }

    const clash = await findRoomClash({
      term: offering.term,
      day: data.day,
      room: data.room,
      startTime: data.startTime,
      endTime: data.endTime,
    });

    if (clash) {
      return res.status(409).json({ message: roomClashMessage(clash) });
    }

    const slot = await Slot.create({
      offering: offering._id,
      course: offering.course,
      term: offering.term,
      type: data.type,
      groupNumber: Number(data.groupNumber),
      lectureGroup: lectureGroupOf(data),
      day: data.day,
      startTime: data.startTime,
      endTime: data.endTime,
      room: String(data.room).trim(),
      maxCapacity: Number(data.maxCapacity),
    });

    return res.status(201).json({ message: "Slot added successfully.", slot });
  } catch (error) {
    return sendError(res, error, "addCourseOfferingSlot", "Failed to add slot.");
  }
}

/* ------------------------------------------------------------------ *
 * UPDATE ONE SLOT  (Req. 25)
 * ------------------------------------------------------------------ */

export async function updateCourseOfferingSlot(req, res) {
  try {
    const { offeringId, slotId } = req.params;

    const offering = await CourseOffering.findById(offeringId);
    if (!offering) {
      return res.status(404).json({ message: "Course offering not found." });
    }

    const slot = await Slot.findOne({ _id: slotId, offering: offeringId });
    if (!slot) {
      return res.status(404).json({ message: "Slot not found." });
    }

    const body = req.body;

    const merged = {
      type: body.type ?? slot.type,
      groupNumber: body.groupNumber ?? slot.groupNumber,
      lectureGroup: body.lectureGroup ?? slot.lectureGroup,
      day: body.day ?? slot.day,
      startTime: body.startTime ?? slot.startTime,
      endTime: body.endTime ?? slot.endTime,
      room: body.room ?? slot.room,
      maxCapacity: body.maxCapacity ?? slot.maxCapacity,
    };

    const courseDoc = await Course.findById(offering.course);
    const problem = checkSlot(merged, courseDoc);
    if (problem) {
      return res.status(400).json({ message: problem });
    }
    const notAllowed = checkSlotAllowedForCourse(courseDoc, merged);
    if (notAllowed) return res.status(400).json({ message: notAllowed });

    // VALIDATE SLOT LIMIT PER GROUP (the slot being edited is not counted)
    const overLimit = await checkGroupSlotLimit({
      offering: offering._id,
      courseDoc,
      merged,
      excludeSlotId: slot._id,
    });
    if (overLimit) return res.status(400).json({ message: overLimit });

    const duplicate = await findGroupDuplicate({
      offering: offering._id,
      type: merged.type,
      groupNumber: merged.groupNumber,
      day: merged.day,
      startTime: merged.startTime,
      endTime: merged.endTime,
      excludeSlotId: slot._id,
    });

    if (duplicate) {
      return res.status(409).json({
        message: `${merged.type} group ${merged.groupNumber} already meets on ${duplicate.day} ${duplicate.startTime}-${duplicate.endTime}.`,
      });
    }

    // Tutorial / lab seats of a lecture group cannot exceed its lecture capacity
    const otherSlots = await Slot.find({ offering: offering._id, _id: { $ne: slot._id } }).lean();
    const sectionProblem = checkSectionCapacity([...otherSlots, merged], courseDoc);
    if (sectionProblem) return res.status(400).json({ message: sectionProblem });

    const instructorClash = await findInstructorClash({
      term: slot.term,
      day: merged.day,
      startTime: merged.startTime,
      endTime: merged.endTime,
      instructors: offering.instructors,
      excludeSlotId: slot._id,
      excludeOfferingId: offering._id,
    });

    if (instructorClash) {
      return res.status(409).json({ message: instructorClashMessage(instructorClash) });
    }

    const assignedCount = Number(slot.assignedCount || 0);

    if (Number(merged.maxCapacity) < assignedCount) {
      return res.status(409).json({
        message: `Maximum capacity cannot be below the currently assigned student count (${assignedCount}).`,
      });
    }

    if (assignedCount > 0) {
      const moved =
        merged.type !== slot.type ||
        Number(merged.groupNumber) !== Number(slot.groupNumber) ||
        (merged.type !== "Lecture" && Number(merged.lectureGroup) !== Number(slot.lectureGroup)) ||
        merged.day !== slot.day ||
        merged.startTime !== slot.startTime ||
        merged.endTime !== slot.endTime;

      if (moved) {
        return res.status(409).json({
          message: `Type, group number, day and time cannot change while ${assignedCount} student(s) are assigned. Room and capacity can still be edited.`,
        });
      }
    }

    const clash = await findRoomClash({
      term: slot.term,
      day: merged.day,
      room: merged.room,
      startTime: merged.startTime,
      endTime: merged.endTime,
      excludeSlotId: slot._id,
    });

    if (clash) {
      return res.status(409).json({ message: roomClashMessage(clash) });
    }

    slot.type = merged.type;
    slot.groupNumber = Number(merged.groupNumber);
    slot.lectureGroup = lectureGroupOf(merged);
    slot.day = merged.day;
    slot.startTime = merged.startTime;
    slot.endTime = merged.endTime;
    slot.room = String(merged.room).trim();
    slot.maxCapacity = Number(merged.maxCapacity);

    await slot.save();

    return res.status(200).json({
      message: "Course offering slot updated successfully.",
      slot: await Slot.findById(slotId).lean(),
    });
  } catch (error) {
    return sendError(res, error, "updateCourseOfferingSlot", "Failed to update slot.");
  }
}

/* ------------------------------------------------------------------ *
 * DELETE ONE SLOT  (Req. 26)
 * ------------------------------------------------------------------ */

export async function deleteCourseOfferingSlot(req, res) {
  try {
    const { offeringId, slotId } = req.params;

    const offering = await CourseOffering.findById(offeringId);
    if (!offering) {
      return res.status(404).json({ message: "Course offering not found." });
    }

    const slot = await Slot.findOne({ _id: slotId, offering: offeringId });
    if (!slot) {
      return res.status(404).json({ message: "Slot not found." });
    }

    const assignedCount = Number(slot.assignedCount || 0);

    if (assignedCount > 0) {
      return res.status(409).json({
        message: `Cannot delete this slot because ${assignedCount} student(s) are currently assigned to it.`,
      });
    }

    if (await StudentSchedule.exists({ slots: slot._id })) {
      return res.status(409).json({
        message:
          "Cannot delete this slot because a student schedule still references it.",
      });
    }

    const slotCount = await Slot.countDocuments({ offering: offeringId });
    if (slotCount <= 1) {
      return res.status(409).json({
        message:
          "This is the last slot of the offering. Delete the whole offering instead.",
      });
    }

    await Slot.deleteOne({ _id: slotId });

    return res.status(200).json({
      message: "Slot deleted successfully.",
    });
  } catch (error) {
    return sendError(res, error, "deleteCourseOfferingSlot", "Failed to delete slot.");
  }
}

/* ------------------------------------------------------------------ *
 * DELETE COMPLETE OFFERING  (Req. 26)
 * ------------------------------------------------------------------ */

export async function deleteCourseOffering(req, res) {
  try {
    const { id } = req.params;

    const offering = await CourseOffering.findById(id);
    if (!offering) {
      return res.status(404).json({ message: "Course offering not found." });
    }

    const slots = await Slot.find({ offering: id }).lean();

    if (slots.some((s) => Number(s.assignedCount || 0) > 0)) {
      return res.status(409).json({
        message:
          "Cannot delete this course offering because students are still assigned to one or more slots. Remove the student assignments first.",
      });
    }

    if (slots.length > 0) {
      const slotIds = slots.map((s) => s._id);

      if (await StudentSchedule.exists({ slots: { $in: slotIds } })) {
        return res.status(409).json({
          message:
            "Cannot delete this course offering because a student schedule still references one of its slots.",
        });
      }
    }

    await Slot.deleteMany({ offering: id });
    await CourseOffering.deleteOne({ _id: id });

    return res.status(200).json({
      message: "Course offering deleted successfully.",
    });
  } catch (error) {
    return sendError(
      res,
      error,
      "deleteCourseOffering",
      "Failed to delete course offering."
    );
  }
}

/* ------------------------------------------------------------------ *
 * PUBLISH / UNPUBLISH ONE OFFERING  (Req. 27)
 * ------------------------------------------------------------------ */

export async function updateCourseOfferingPublication(req, res) {
  try {
    const { id } = req.params;
    const { published } = req.body;

    if (typeof published !== "boolean") {
      return res
        .status(400)
        .json({ message: "published must be true or false." });
    }

    const offering = await CourseOffering.findById(id);
    if (!offering) {
      return res.status(404).json({ message: "Course offering not found." });
    }

    if (offering.published === published) {
      return res.status(200).json({
        message: published
          ? "Course offering is already published."
          : "Course offering is already unpublished.",
        offering: await loadOfferingView(id),
      });
    }

    if (published) {
      const issues = await publishBlockers(offering);

      if (issues.length > 0) {
        return res.status(409).json({
          message: `Cannot publish this course offering: ${issues.join(", ")}.`,
        });
      }
    } else if (await usedByActiveSchedule(id)) {
      return res.status(409).json({
        message:
          "Cannot unpublish this course offering because it is used by an active or processed schedule.",
      });
    }

    offering.published = published;
    await offering.save();

    // Read it back so we never report success for a change that was not stored
    const saved = await CourseOffering.findById(id).lean();

    if (saved.published !== published) {
      return res.status(500).json({
        message:
          "The publication status was not saved. Check that the CourseOffering schema has a boolean `published` field.",
      });
    }

    return res.status(200).json({
      message: published
        ? "Course offering published successfully."
        : "Course offering unpublished successfully.",
      offering: await loadOfferingView(id),
    });
  } catch (error) {
    return sendError(
      res,
      error,
      "updateCourseOfferingPublication",
      "Failed to update course offering publication status."
    );
  }
}

/* ------------------------------------------------------------------ *
 * PUBLISH / UNPUBLISH ALL OFFERINGS OF A TERM  (Req. 27)
 * ------------------------------------------------------------------ */

export async function updateTermPublication(req, res) {
  try {
    const { termId } = req.params;
    const { published } = req.body;

    if (typeof published !== "boolean") {
      return res
        .status(400)
        .json({ message: "published must be true or false." });
    }

    const termDoc = await AcademicTerm.findById(termId);
    if (!termDoc) {
      return res.status(404).json({ message: "Academic term not found." });
    }

    const offerings = await CourseOffering.find({ term: termId }).populate(
      "course"
    );

    let changed = 0;
    let unchanged = 0;
    const skipped = [];

    for (const offering of offerings) {
      if (offering.published === published) {
        unchanged++;
        continue;
      }

      if (published) {
        const issues = await publishBlockers(offering);

        if (issues.length > 0) {
          skipped.push({
            offeringId: offering._id,
            course: courseLabel(offering.course),
            reason: issues.join(", "),
          });
          continue;
        }
      } else if (await usedByActiveSchedule(offering._id)) {
        skipped.push({
          offeringId: offering._id,
          course: courseLabel(offering.course),
          reason: "used by an active or processed schedule",
        });
        continue;
      }

      offering.published = published;
      await offering.save();
      changed++;
    }

    const verb = published ? "published" : "unpublished";

    return res.status(200).json({
      message:
        `${changed} offering(s) ${verb}.` +
        (skipped.length ? ` ${skipped.length} skipped.` : ""),
      changed,
      unchanged,
      skipped,
    });
  } catch (error) {
    return sendError(
      res,
      error,
      "updateTermPublication",
      "Failed to update term publication."
    );
  }
}
