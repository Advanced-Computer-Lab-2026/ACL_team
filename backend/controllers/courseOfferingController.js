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

/*
 * A tutorial or lab section is identified by its lecture group AND its number:
 * every lecture group has its own tutorials 1, 2, 3, ... A lecture is identified
 * by its number alone. English / German tutorials carry no lecture group.
 */
function lgKey(slot) {
  return lectureGroupOf(slot) ?? null;
}

function sameSection(a, b) {
  return a.type === b.type && Number(a.groupNumber) === Number(b.groupNumber) && lgKey(a) === lgKey(b);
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
  // Exception: special courses (English / German) are open to everyone, so their
  // tutorials do not belong to a lecture group. Any other course, even one with no
  // lecture of its own (a lab-only course), is assigned to a lecture group number.
if (
  !isSpecialCourse(courseDoc) &&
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
 
  // Overlapping times clash, not only identical ones. The whole term counts, so a
  // room used by another semester's offering at that time is taken too.
  const query = {
    term,
    day,
    startTime: { $lt: endTime },
    endTime: { $gt: startTime },
  };

  if (excludeSlotId) query._id = { $ne: excludeSlotId };

  // "C3.201", "c3 201" and "C3201" are the same room
  const wanted = roomKey(room);
  const candidates = await Slot.find(query).lean();

  return candidates.find((slot) => roomKey(slot.room) === wanted) || null;
}

const roomKey = (room) => String(room ?? "").toLowerCase().replace(/[^a-z0-9]/g, "");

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
async function findGroupDuplicate({ offering, type, groupNumber, lectureGroup, day, startTime, endTime, excludeSlotId }) {
  const query = {
    offering,
    type,
    groupNumber: Number(groupNumber),
    day,
    startTime: { $lt: endTime },
    endTime: { $gt: startTime },
  };

  // Tutorial 1 of lecture group 2 is a different section from tutorial 1 of lecture group 1
  if (type !== "Lecture") query.lectureGroup = lgKey({ type, lectureGroup });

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
  slot.type === "Lecture" || slot.lectureGroup == null || slot.lectureGroup === ""
    ? undefined
    : Number(slot.lectureGroup);

/*
 * Any number of tutorial (or lab) numbers may be created for a lecture group,
 * as long as their seats together do not exceed that lecture group's
 * maximum capacity. Takes every slot of the offering after the change.
 * Slots without a lecture group (older data) are not checked.
 *
 * A course with no lecture hours (a lab-only course, for example) has no
 * lecture of its own: its tutorials and labs are assigned to a lecture group
 * number with no lecture created first, and their seats are compared with the
 * capacity of that same lecture group in the other subjects of the semester
 * (`referenceCapacity`, see lectureGroupReferenceCapacities).
 */
const courseHasLectures = (courseDoc) =>
  !isSpecialCourse(courseDoc) &&
  (Number(courseDoc?.lectureHours) > 0 ||
    !(Number(courseDoc?.tutorialHours) > 0 || Number(courseDoc?.labHours) > 0));

/*
 * Lecture group number -> its smallest capacity among the OTHER offerings of
 * this term that are eligible for one of the same major / semester pairs.
 */
async function lectureGroupReferenceCapacities({ term, eligibleGroups, excludeOfferingId }) {
  const pairs = (eligibleGroups || []).map((g) => ({ major: g.major, semester: Number(g.semester) }));
  const capacities = new Map();

  if (pairs.length === 0) return capacities;

  const query = { term, eligibleGroups: { $elemMatch: { $or: pairs } } };
  if (excludeOfferingId) query._id = { $ne: excludeOfferingId };

  const others = await CourseOffering.find(query).select("_id").lean();
  if (others.length === 0) return capacities;

  const lectures = await Slot.find({ offering: { $in: others.map((o) => o._id) }, type: "Lecture" })
    .select("groupNumber maxCapacity")
    .lean();

  for (const lecture of lectures) {
    const group = Number(lecture.groupNumber);
    const cap = Number(lecture.maxCapacity);
    capacities.set(group, Math.min(capacities.get(group) ?? cap, cap));
  }

  return capacities;
}

function checkSectionCapacity(allSlots, courseDoc, referenceCapacity = new Map()) {
  const hasLectures = courseHasLectures(courseDoc);

  const lectureCapacity = new Map();

  for (const s of allSlots) {
    if (s.type !== "Lecture") continue;
    const g = Number(s.groupNumber);
    lectureCapacity.set(g, Math.max(lectureCapacity.get(g) || 0, Number(s.maxCapacity)));
  }

  for (const type of ["Tutorial", "Lab"]) {
    const sections = new Map(); // `${lectureGroup}|${number}` -> capacity

    for (const s of allSlots) {
      if (s.type !== type || !s.lectureGroup) continue;
      const number = Number(s.groupNumber);
      const parent = Number(s.lectureGroup);
      const key = `${parent}|${number}`;
      sections.set(key, Math.max(sections.get(key) || 0, Number(s.maxCapacity)));
    }

    const totals = new Map();

    for (const [key, capacity] of sections) {
      const parent = Number(key.split("|")[0]);
      totals.set(parent, (totals.get(parent) || 0) + capacity);
    }

    for (const [parent, total] of totals) {
      if (!hasLectures) {
        const cap = referenceCapacity.get(parent);

        if (cap != null && total > cap) {
          return `${type}s of lecture group ${parent} would total ${total} seats, more than the capacity of lecture group ${parent} in the other subjects of this semester (${cap}).`;
        }

        continue;
      }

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

/*
 * Numbers are created in order: tutorial 2 cannot exist before tutorial 1
 * (same for lectures and labs). Another meeting of an existing section is fine.
 * `others` are the offering's other slots, without the candidate.
 */
function checkNumberOrder(others, candidate) {
  const n = Number(candidate.groupNumber);
  const numbers = new Set(
    others.filter((s) => s.type === candidate.type).map((s) => Number(s.groupNumber))
  );

  if (n === 1 || numbers.has(n) || numbers.has(n - 1)) return null;

  const name = candidate.type.toLowerCase();
  return `${candidate.type} ${n} cannot be created before ${name} ${n - 1}. Create ${name} ${n - 1} first.`;
}

/*
 * Every tutorial has the lab with the same number: lab 2 goes with tutorial 2.
 * Either one can be created first. Once both exist they belong to the same
 * lecture group (a missing partner is caught when the offering is published).
 */
function checkLabMatchesTutorial(courseDoc, others, candidate) {
  const partnerType = PARTNER_TYPE[candidate.type];

  if (!partnerType || !(Number(courseDoc?.tutorialHours) > 0 && Number(courseDoc?.labHours) > 0)) return null;

  const n = Number(candidate.groupNumber);
  // Tutorial n and lab n are partners inside one lecture group; the same number in another
  // lecture group is a different section, so there is nothing to mismatch here.
  void n; void partnerType;
  return null;
}

/*
 * Tutorial N and lab N hold the same number of seats. Whichever is created
 * second takes the capacity of the first (whichever order they are created
 * in), and changing one changes the other.
 */
const PARTNER_TYPE = { Tutorial: "Lab", Lab: "Tutorial" };

const partnersOf = (others, candidate) =>
  PARTNER_TYPE[candidate.type]
    ? others.filter(
        (s) =>
          s.type === PARTNER_TYPE[candidate.type] &&
          Number(s.groupNumber) === Number(candidate.groupNumber) &&
          lgKey(s) === lgKey(candidate)
      )
    : [];

function partnerCapacityOf(others, candidate) {
  const partners = partnersOf(others, candidate);
  return partners.length ? Math.max(...partners.map((s) => Number(s.maxCapacity))) : null;
}

/* The same two rules for a whole new offering: numbers run 1..k with no gaps */
function checkBatchNumbering(courseDoc, slots) {
  for (const type of ["Lecture", "Tutorial", "Lab"]) {
    // Lectures, tutorials and labs are each numbered 1..k across the whole offering: lecture group 1 has
    // tutorials 1-4, lecture group 2 continues with 5-8, and so on
    const byGroup = new Map([[type, new Set(slots.filter((x) => x.type === type).map((x) => Number(x.groupNumber)))]]);

    for (const set of byGroup.values()) {
      const numbers = [...set].sort((a, b) => a - b);

      for (let i = 0; i < numbers.length; i++) {
        if (numbers[i] !== i + 1) {
          const name = type.toLowerCase();
          return `${type} ${numbers[i]} cannot be created before ${name} ${i + 1}. Create ${name} ${i + 1} first.`;
        }
      }
    }
  }

  for (const slot of slots) {
    const problem = checkLabMatchesTutorial(courseDoc, slots.filter((s) => s !== slot), slot);
    if (problem) return problem;
  }

  return null;
}

/*
 * Which two slots are attended by the SAME students (so they may not overlap)?
 * Returns the reason, or null when no student has to attend both.
 *
 *  - a lecture group's lecture and another lecture of the same group number
 *  - a lecture and the tutorials / labs that belong to its lecture group
 *  - tutorials and labs with the same number: tutorial N, lab N and the other
 *    courses' tutorial N / lab N are one section of students
 *
 * Different tutorial (or lab) numbers may share a slot: they are separate
 * sections of students. Slots without a lecture group (older data) take part in
 * the section-number rule only.
 */
function sharedStudentsReason(a, b) {
  const aLecture = a.type === "Lecture";
  const bLecture = b.type === "Lecture";

  if (aLecture && bLecture) {
    return Number(a.groupNumber) === Number(b.groupNumber) ? `the same lecture group ${a.groupNumber}` : null;
  }

  if (aLecture !== bLecture) {
    const lecture = aLecture ? a : b;
    const other = aLecture ? b : a;

    return other.lectureGroup != null && Number(other.lectureGroup) === Number(lecture.groupNumber)
      ? `lecture group ${lecture.groupNumber}`
      : null;
  }

  // Tutorials and labs of different lecture groups are different students
  if (lgKey(a) != null && lgKey(b) != null && lgKey(a) !== lgKey(b)) return null;

  return Number(a.groupNumber) === Number(b.groupNumber) ? `the same section number ${a.groupNumber}` : null;
}

const slotsOverlap = (a, b) => a.day === b.day && a.startTime < b.endTime && b.startTime < a.endTime;

/*
 * The slots of one offering (as it would be after the change) must not put
 * the same students in two places at once. See sharedStudentsReason.
 */
function checkLectureGroupClash(allSlots) {
  for (let i = 0; i < allSlots.length; i++) {
    for (let j = i + 1; j < allSlots.length; j++) {
      const a = allSlots[i];
      const b = allSlots[j];

      if (!slotsOverlap(a, b)) continue;

      // The same section meeting twice is handled by the duplicate check
      if (sameSection(a, b)) continue;

      const reason = sharedStudentsReason(a, b);

      if (reason) {
        return `${a.type} ${a.groupNumber} and ${b.type} ${b.groupNumber} would both meet on ${a.day} at ${a.startTime}-${a.endTime}. The same students attend both (${reason}).`;
      }
    }
  }

  return null;
}

/*
 * The same rule across offerings: in one academic term, courses taught to the
 * same major and semester share their students. `candidate` is a slot about to
 * be saved; this finds a slot of ANY offering of that cohort (this offering's
 * own other slots included) that the same students would have to attend too.
 */
async function findCohortClash({ term, eligibleGroups, candidate, excludeSlotId }) {
  const pairs = (eligibleGroups || []).map((g) => ({ major: g.major, semester: Number(g.semester) }));
  if (pairs.length === 0) return null;

  const cohort = await CourseOffering.find({ term, eligibleGroups: { $elemMatch: { $or: pairs } } })
    .select("_id")
    .lean();
  if (cohort.length === 0) return null;

  const query = {
    offering: { $in: cohort.map((o) => o._id) },
    day: candidate.day,
    startTime: { $lt: candidate.endTime },
    endTime: { $gt: candidate.startTime },
  };
  if (excludeSlotId) query._id = { $ne: excludeSlotId };

  const overlapping = await Slot.find(query).populate("course", "code").lean();

  for (const other of overlapping) {
    // The same section meeting twice is handled by the duplicate check
    if (sameSection(other, candidate)
      && String(other.course?._id ?? other.course) === String(candidate.course ?? "")) continue;

    const reason = sharedStudentsReason(other, candidate);

    if (reason) {
      return `${candidate.type} ${candidate.groupNumber} would meet on ${other.day} at ${other.startTime}-${other.endTime}, the same time as ${other.course?.code ?? "another course"} ${other.type} ${other.groupNumber}. The same students attend both (${reason}).`;
    }
  }

  return null;
}

/* Another group of the same type may not exceed the slots the course hours allow */
async function checkGroupSlotLimit({ offering, courseDoc, merged, excludeSlotId }) {
  const limit = requiredComponents(courseDoc)[merged.type];
  if (!(limit > 0)) return null;

  const query = { offering, type: merged.type, groupNumber: Number(merged.groupNumber) };
  if (merged.type !== "Lecture") query.lectureGroup = lgKey(merged);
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
 
/*
 * Scans every slot already saved in a term and lists the places where two of
 * them clash: the same room, the same instructor, or the same students (see
 * sharedStudentsReason). The create / update checks only look at a slot when it
 * is saved, so this finds conflicts that were saved before those rules, or by
 * another route.
 */
const cohortsOf = (offering) => (offering?.eligibleGroups || []).map((g) => `${g.major}|${g.semester}`);
const sameCohort = (a, b) => cohortsOf(a).some((key) => cohortsOf(b).includes(key));
const instructorsOf = (o) => (o?.instructors || []).map((i) => String(i).trim().toLowerCase()).filter(Boolean);

function describeSlot(slot, byId) {
  const offering = byId.get(String(slot.offering));

  return {
    offeringId: String(slot.offering),
    slotId: String(slot._id),
    course: offering?.course?.code ?? "?",
    type: slot.type,
    groupNumber: slot.groupNumber,
    day: slot.day,
    startTime: slot.startTime,
    endTime: slot.endTime,
    room: slot.room,
  };
}

// The room, instructor and student clashes between two slots (none if they do not overlap in time).
// Used for a whole term and, before a copy, for one offering that is about to be added to a term.
function conflictsBetween(a, b, byId) {
  if (!slotsOverlap(a, b)) return [];

  const offeringA = byId.get(String(a.offering));
  const offeringB = byId.get(String(b.offering));
  const sameOffering = String(a.offering) === String(b.offering);
  // The same section (lecture group, type and number) meeting twice is not a clash with itself
  const sameSectionHere = sameOffering && sameSection(a, b);
  const found = [];

  if (ENFORCE_ROOM_CLASH && roomKey(a.room) === roomKey(b.room)) {
    found.push({ kind: "room", detail: `both use room ${a.room}`, a: describeSlot(a, byId), b: describeSlot(b, byId) });
  }

  if (!sameOffering && offeringA && offeringB) {
    const shared = instructorsOf(offeringA).find((name) => instructorsOf(offeringB).includes(name));

    if (shared) {
      found.push({ kind: "instructor", detail: `${shared} teaches both`, a: describeSlot(a, byId), b: describeSlot(b, byId) });
    }
  }

  if (!sameSectionHere && offeringA && offeringB && (sameOffering || sameCohort(offeringA, offeringB))) {
    const reason = sharedStudentsReason(a, b);

    if (reason) {
      found.push({ kind: "students", detail: `the same students attend both (${reason})`, a: describeSlot(a, byId), b: describeSlot(b, byId) });
    }
  }

  return found;
}

export async function findTermConflicts(termId) {
  const offerings = await CourseOffering.find({ term: termId })
    .populate("course", "code")
    .select("course instructors eligibleGroups")
    .lean();
  const byId = new Map(offerings.map((o) => [String(o._id), o]));
  const slots = await Slot.find({ offering: { $in: offerings.map((o) => o._id) } }).lean();
  const conflicts = [];

  for (let i = 0; i < slots.length; i++) {
    for (let j = i + 1; j < slots.length; j++) {
      conflicts.push(...conflictsBetween(slots[i], slots[j], byId));
    }
  }

  return conflicts;
}

// GET /api/course-offerings/conflicts?term=<id>
export async function listTermConflicts(req, res) {
  try {
    if (!HEX24.test(String(req.query.term || ""))) {
      return res.status(400).json({ message: "A valid academic term is required." });
    }

    const conflicts = await findTermConflicts(req.query.term);

    return res.status(200).json({ count: conflicts.length, conflicts: conflicts.slice(0, 200) });
  } catch (error) {
    return sendError(res, error, "listTermConflicts", "Failed to check the term for conflicts.");
  }
}

// A message naming the first clashes already saved in this offering's slots, or null
async function ownClashIssue(offering) {
  const ownClashes = (await findTermConflicts(offering.term)).filter(
    (c) => c.a.offeringId === String(offering._id) || c.b.offeringId === String(offering._id)
  );

  if (ownClashes.length === 0) return null;

  const first = ownClashes
    .slice(0, 3)
    .map((c) => `${c.a.course} ${c.a.type} ${c.a.groupNumber} and ${c.b.course} ${c.b.type} ${c.b.groupNumber} on ${c.a.day} ${c.a.startTime} (${c.detail})`)
    .join("; ");

  return `its slots clash with other slots: ${first}${ownClashes.length > 3 ? ` and ${ownClashes.length - 3} more` : ""}`;
}

async function publishBlockers(offering) {
  const issues = [];

  const slots = await Slot.find({ offering: offering._id }).select("type groupNumber lectureGroup").lean();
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

    // ...and, like every other course, they cannot be published while their slots clash
    const specialClash = await ownClashIssue(offering);
    if (specialClash) issues.push(specialClash);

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

  // A clash already saved in this offering's slots keeps it from being published
  const clashIssue = await ownClashIssue(offering);
  if (clashIssue) issues.push(clashIssue);

  // Every tutorial has the lab with the same number, and the other way round
  if (required.Tutorial > 0 && required.Lab > 0) {
    // Pairs are per lecture group: tutorial 2 of lecture group 1 goes with lab 2 of lecture group 1
    const keyOf = (s) => `${lgKey(s) ?? ""}|${Number(s.groupNumber)}`;
    const numbersOf = (type) => new Set(slots.filter((s) => s.type === type).map(keyOf));
    const tutorials = numbersOf("Tutorial");
    const labs = numbersOf("Lab");
    const describeKey = (key, name) => {
      const [group, n] = key.split("|");
      return `${name} ${n}${group ? ` of lecture group ${group}` : ""}`;
    };
    const ordered = (set) => [...set].sort((a, b) => {
      const [ga, na] = a.split("|").map(Number);
      const [gb, nb] = b.split("|").map(Number);
      return ga - gb || na - nb;
    });

    for (const key of ordered(tutorials)) {
      if (!labs.has(key)) issues.push(`${describeKey(key, "tutorial")} has no lab ${key.split("|")[1]}`);
    }

    for (const key of ordered(labs)) {
      if (!tutorials.has(key)) issues.push(`${describeKey(key, "lab")} has no tutorial ${key.split("|")[1]}`);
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
      const typeKey = `${slot.type}-${lgKey(slot) ?? ""}-${Number(slot.groupNumber)}-${slot.day}-${slot.startTime}`;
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

        if (sameSection(prev, slot)) {
          return res.status(400).json({
            message: `Slot ${i + 1}: ${slot.type} group ${slot.groupNumber} is already scheduled at ${slot.day} ${prev.startTime}-${prev.endTime} in this offering.`,
          });
        }

        if (ENFORCE_ROOM_CLASH && roomKey(prev.room) === roomKey(slot.room)) {
          return res.status(409).json({
            message: `Slot ${i + 1}: room ${slot.room} is used twice on ${slot.day} ${slot.startTime}-${slot.endTime} in this offering.`,
          });
        }
      }

      const sameGroupCount = slots.filter((x) => sameSection(x, slot)).length;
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

      // The same students (same term and semester) cannot be in two places at once
      const cohortClash = await findCohortClash({
        term,
        eligibleGroups: groupResult.groups,
        candidate: slot,
      });

      if (cohortClash) {
        return res.status(409).json({ message: `Slot ${i + 1}: ${cohortClash}` });
      }

      if (ENFORCE_ROOM_CLASH) {
        const slotRoomKey = `${slot.day}|${slot.startTime}|${roomKey(slot.room)}`;

        if (roomKeys.has(slotRoomKey)) {
          return res.status(409).json({
            message: `Slot ${i + 1}: room ${slot.room} is used twice on ${slot.day} ${slot.startTime}-${slot.endTime} in this offering.`,
          });
        }
        roomKeys.add(slotRoomKey);
 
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
 
    // Tutorial N and lab N in the same request share one capacity: the tutorial's
    for (const slot of slots) {
      if (slot.type !== "Lab") continue;
      const tutorial = slots.find((s) => s.type === "Tutorial" && sameSection(s, { ...slot, type: "Tutorial" }));
      if (tutorial) slot.maxCapacity = tutorial.maxCapacity;
    }

    const numberingProblem = checkBatchNumbering(courseDoc, slots);
    if (numberingProblem) {
      return res.status(400).json({ message: numberingProblem });
    }

    const referenceCapacity = courseHasLectures(courseDoc)
      ? new Map()
      : await lectureGroupReferenceCapacities({ term, eligibleGroups: groupResult.groups });
    const sectionProblem = checkSectionCapacity(slots, courseDoc, referenceCapacity);
    if (sectionProblem) {
      return res.status(400).json({ message: sectionProblem });
    }

    const lectureGroupClash = checkLectureGroupClash(slots);
    if (lectureGroupClash) {
      return res.status(409).json({ message: lectureGroupClash });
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
      lectureGroup: data.lectureGroup,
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

    // A new lab takes its tutorial's capacity, and a new tutorial its lab's
    const partnerCapacity = partnerCapacityOf(existingSlots, data);
    if (partnerCapacity != null) data.maxCapacity = partnerCapacity;

    const numberingProblem =
      checkNumberOrder(existingSlots, data) || checkLabMatchesTutorial(courseDoc, existingSlots, data);
    if (numberingProblem) return res.status(400).json({ message: numberingProblem });

    const referenceCapacity = courseHasLectures(courseDoc)
      ? new Map()
      : await lectureGroupReferenceCapacities({
          term: offering.term,
          eligibleGroups: offering.eligibleGroups,
          excludeOfferingId: offering._id,
        });
    const sectionProblem = checkSectionCapacity([...existingSlots, data], courseDoc, referenceCapacity);
    if (sectionProblem) return res.status(400).json({ message: sectionProblem });

    const lectureGroupClash = checkLectureGroupClash([...existingSlots, data]);
    if (lectureGroupClash) return res.status(409).json({ message: lectureGroupClash });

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

    // The same students (same term and semester) cannot be in two places at once
    const cohortClash = await findCohortClash({
      term: offering.term,
      eligibleGroups: offering.eligibleGroups,
      candidate: { ...data, groupNumber: Number(data.groupNumber), course: offering.course },
    });
    if (cohortClash) return res.status(409).json({ message: cohortClash });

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
      lectureGroup: merged.lectureGroup,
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

    // Only a changed number or lecture group is checked, so older data stays editable
    const groupOrZero = (value) => (value == null ? 0 : Number(value));
    const renumbered =
      merged.type !== slot.type ||
      Number(merged.groupNumber) !== Number(slot.groupNumber) ||
      groupOrZero(merged.lectureGroup) !== groupOrZero(slot.lectureGroup);
    const numberingProblem = renumbered
      ? checkNumberOrder(otherSlots, merged) || checkLabMatchesTutorial(courseDoc, otherSlots, merged)
      : null;
    if (numberingProblem) return res.status(400).json({ message: numberingProblem });

    const referenceCapacity = courseHasLectures(courseDoc)
      ? new Map()
      : await lectureGroupReferenceCapacities({
          term: offering.term,
          eligibleGroups: offering.eligibleGroups,
          excludeOfferingId: offering._id,
        });
    // Tutorial N and lab N share one capacity: moving into a number adopts its partner's,
    // and changing the capacity changes the partner too
    const partners = partnersOf(otherSlots, merged);

    if (partners.length > 0) {
      if (renumbered && body.maxCapacity === undefined) {
        merged.maxCapacity = partnerCapacityOf(otherSlots, merged);
      }

      const crowded = partners.find((p) => Number(p.assignedCount || 0) > Number(merged.maxCapacity));

      if (crowded) {
        return res.status(409).json({
          message: `${crowded.type} ${crowded.groupNumber} already has ${crowded.assignedCount} student(s), so ${merged.type.toLowerCase()} ${merged.groupNumber} cannot hold fewer seats than that. A tutorial and its lab share one capacity.`,
        });
      }
    }

    const projected = otherSlots.map((s) =>
      partners.some((p) => String(p._id) === String(s._id)) ? { ...s, maxCapacity: merged.maxCapacity } : s
    );
    const sectionProblem = checkSectionCapacity([...projected, merged], courseDoc, referenceCapacity);
    if (sectionProblem) return res.status(400).json({ message: sectionProblem });

    const lectureGroupClash = checkLectureGroupClash([
      ...otherSlots,
      { ...merged, assignedCount: slot.assignedCount },
    ]);
    if (lectureGroupClash) return res.status(409).json({ message: lectureGroupClash });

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

    // The same students (same term and semester) cannot be in two places at once
    const cohortClash = await findCohortClash({
      term: slot.term,
      eligibleGroups: offering.eligibleGroups,
      candidate: { ...merged, groupNumber: Number(merged.groupNumber), course: offering.course },
      excludeSlotId: slot._id,
    });
    if (cohortClash) return res.status(409).json({ message: cohortClash });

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

    if (partners.length > 0) {
      await Slot.updateMany(
        { _id: { $in: partners.map((p) => p._id) } },
        { $set: { maxCapacity: Number(merged.maxCapacity) } }
      );
    }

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

/* ------------------------------------------------------------------ *
 * NEW GROUP FOR A FULL SLOT  (administrator or coordinator)
 *
 * The template page offers this when every group of a type is full. It only
 * copies a full slot into the next group number (same day, time, capacity,
 * lecture group, room with a "(group N)" suffix), so it is allowed for
 * coordinators while the rest of the offering stays administrator-only.
 * ------------------------------------------------------------------ */

export async function createOverflowGroupForOffering(req, res) {
  try {
    const offering = await CourseOffering.findById(req.params.id);

    if (!offering) {
      return res.status(404).json({ message: "Course offering not found." });
    }

    if (!offering.published) {
      return res.status(409).json({ message: "Only published offerings can get a new group." });
    }

    const full = await Slot.findOne({ _id: req.body?.slotId, offering: offering._id });

    if (!full) {
      return res.status(404).json({ message: "Slot not found in this offering." });
    }

    if (Number(full.assignedCount || 0) < Number(full.maxCapacity)) {
      return res.status(409).json({
        message: `${full.type} group ${full.groupNumber} still has free seats, so no new group is needed.`,
      });
    }

    // The new group copies the full one, so the lecture group's seat limit applies to it too
    const existing = await Slot.find({ offering: offering._id }).lean();
    const nextNumber = Math.max(0, ...existing.filter((s) => s.type === full.type).map((s) => Number(s.groupNumber))) + 1;
    const courseDoc = await Course.findById(offering.course);
    const sectionProblem = checkSectionCapacity(
      [
        ...existing,
        { type: full.type, groupNumber: nextNumber, lectureGroup: full.lectureGroup, maxCapacity: full.maxCapacity },
      ],
      courseDoc,
      courseHasLectures(courseDoc)
        ? new Map()
        : await lectureGroupReferenceCapacities({
            term: offering.term,
            eligibleGroups: offering.eligibleGroups,
            excludeOfferingId: offering._id,
          })
    );

    if (sectionProblem) {
      return res.status(400).json({ message: sectionProblem });
    }

    // The copy meets at the same time as the full group, but under the next number: another
    // course's section with that number must not be in a different place at that time
    const cohortClash = await findCohortClash({
      term: offering.term,
      eligibleGroups: offering.eligibleGroups,
      candidate: {
        type: full.type,
        groupNumber: nextNumber,
        lectureGroup: full.lectureGroup,
        day: full.day,
        startTime: full.startTime,
        endTime: full.endTime,
        course: offering.course,
      },
    });

    if (cohortClash) {
      return res.status(409).json({ message: cohortClash });
    }

    const slot = await Slot.createOverflowGroup(full);

    return res.status(201).json({ message: `New ${full.type.toLowerCase()} group ${slot.groupNumber} created.`, slot });
  } catch (error) {
    return sendError(res, error, "createOverflowGroupForOffering", "Failed to create the new group.");
  }
}

/* ------------------------------------------------------------------ *
 * REQUIREMENT 24 - DUPLICATE OFFERINGS FROM AN EARLIER TERM
 * ------------------------------------------------------------------ */

const termLabelOf = (term) => `${term.season} ${term.academicYear}`;

// POST /api/course-offerings/duplicate  { sourceTerm, targetTerm, dryRun? }
// With dryRun: true nothing is written; the response previews what would be copied or skipped.
// Copies the offered courses, instructors, eligible groups and every lecture,
// tutorial and lab group (day, time, room, max capacity) as unpublished drafts.
// Students, seat counts, schedules, requests, publication and history are not copied.
export async function duplicateCourseOfferings(req, res) {
  try {
    const { sourceTerm, targetTerm } = req.body || {};
    const dryRun = req.body?.dryRun === true;
    // "flag" (the default) copies everything and reports the clashes; "skip" leaves out any course that would clash
    const onConflict = req.body?.onConflict === "skip" ? "skip" : "flag";

    if (!HEX24.test(String(sourceTerm || "")) || !HEX24.test(String(targetTerm || ""))) {
      return res.status(400).json({ message: "Choose both the source term and the target term." });
    }

    if (String(sourceTerm) === String(targetTerm)) {
      return res.status(400).json({ message: "The source and target terms must be different." });
    }

    const [source, target] = await Promise.all([
      AcademicTerm.findById(sourceTerm),
      AcademicTerm.findById(targetTerm),
    ]);

    if (!source || !target) {
      return res.status(404).json({ message: "The source or target term does not exist." });
    }

    // A Winter term is taught different semesters and courses from a Spring or Summer term, so copying across
    // seasons would only produce a long list of skipped courses. It is refused as a whole instead.
    if (source.season !== target.season) {
      return res.status(400).json({
        code: "DIFFERENT_SEASONS",
        message: "Offerings cannot be copied between different seasons.",
      });
    }

    if (new Date(source.termStart) >= new Date(target.termStart)) {
      return res.status(400).json({
        message: `${termLabelOf(source)} is not before ${termLabelOf(target)}. Choose an earlier term to copy from.`,
      });
    }

    const started = checkTermNotStarted(target);

    if (started) {
      return res.status(409).json({ message: started });
    }

    const sourceOfferings = await CourseOffering.find({ term: source._id }).populate("course").lean();

    if (sourceOfferings.length === 0) {
      return res.status(404).json({ message: `${termLabelOf(source)} has no course offerings to copy.` });
    }

    const existing = new Set(
      (await CourseOffering.find({ term: target._id }).select("course").lean()).map((o) => String(o.course))
    );

    const created = [];
    const skipped = [];

    // What the target term holds now, plus every offering accepted during this copy, to compare the next one against
    const targetOfferings = await CourseOffering.find({ term: target._id })
      .populate("course", "code")
      .select("course instructors eligibleGroups")
      .lean();
    const knownById = new Map(targetOfferings.map((o) => [String(o._id), o]));
    const knownSlots = await Slot.find({ offering: { $in: targetOfferings.map((o) => o._id) } }).lean();
    const previewConflicts = [];

    for (const offering of sourceOfferings) {
      const label = courseLabel(offering.course);

      // Never overwrite an offering the target term already has
      if (existing.has(String(offering.course?._id))) {
        skipped.push({ course: label, reason: "Already has an offering in the target term." });
        continue;
      }

      const misfit = checkCourseFitsTerm(offering.course, target, offering.eligibleGroups);

      if (misfit) {
        skipped.push({ course: label, reason: misfit });
        continue;
      }

      // The slots this copy would add, compared with the target as it will be at that moment
      const sourceSlots = await Slot.find({ offering: offering._id }).lean();
      const virtualId = `copy-of-${offering._id}`;
      const virtualOffering = { _id: virtualId, course: offering.course, instructors: offering.instructors, eligibleGroups: offering.eligibleGroups };
      const virtualSlots = sourceSlots.map((slot) => ({ ...slot, _id: `copy-of-${slot._id}`, offering: virtualId }));
      const trial = new Map(knownById).set(virtualId, virtualOffering);
      const clashes = [];

      for (const slot of virtualSlots) {
        for (const other of knownSlots) clashes.push(...conflictsBetween(slot, other, trial));
      }

      if (onConflict === "skip" && clashes.length > 0) {
        const first = clashes[0];

        skipped.push({
          course: label,
          reason: `Would clash with ${first.b.course} ${first.b.type} ${first.b.groupNumber}: ${first.detail}, on ${first.b.day} ${first.b.startTime} to ${first.b.endTime}${clashes.length > 1 ? `, and ${clashes.length - 1} more` : ""}.`,
        });
        continue;
      }

      knownById.set(virtualId, virtualOffering);
      knownSlots.push(...virtualSlots);
      previewConflicts.push(...clashes);

      if (dryRun) {
        created.push({
          offeringId: String(offering._id),
          course: label,
          instructors: offering.instructors,
          slots: sourceSlots.length,
          clashes: clashes.length,
        });
        continue;
      }

      let copy = null;

      try {
        copy = await CourseOffering.create({
          course: offering.course._id,
          term: target._id,
          instructors: offering.instructors,
          eligibleGroups: offering.eligibleGroups,
          published: false,
        });

        await Slot.insertMany(
          sourceSlots.map((slot) => ({
            offering: copy._id,
            course: copy.course,
            term: target._id,
            type: slot.type,
            groupNumber: slot.groupNumber,
            lectureGroup: slot.lectureGroup,
            day: slot.day,
            startTime: slot.startTime,
            endTime: slot.endTime,
            room: slot.room,
            maxCapacity: slot.maxCapacity,
            // The copy starts empty: remaining capacity is recalculated from maxCapacity
            assignedCount: 0,
          }))
        );

        existing.add(String(copy.course));
        created.push({
          offeringId: String(copy._id),
          course: label,
          instructors: offering.instructors,
          slots: sourceSlots.length,
        });
      } catch (error) {
        // All or nothing per course: remove a half-copied offering
        if (copy) {
          await Slot.deleteMany({ offering: copy._id });
          await CourseOffering.deleteOne({ _id: copy._id });
        }

        skipped.push({ course: label, reason: `Could not be copied (${error.message}).` });
      }
    }

    if (dryRun) {
      return res.status(200).json({
        dryRun: true,
        message: `${created.length} offering${created.length === 1 ? "" : "s"} would be copied; ${skipped.length} would be skipped.`,
        source: { id: String(source._id), label: termLabelOf(source) },
        target: { id: String(target._id), label: termLabelOf(target) },
        created,
        skipped,
        onConflict,
        conflictCount: previewConflicts.length,
        conflicts: previewConflicts.slice(0, 50),
      });
    }

    // Flag room, instructor and student clashes that involve a copied offering
    const copiedIds = new Set(created.map((c) => c.offeringId));
    const conflicts = (await findTermConflicts(target._id)).filter(
      (c) => copiedIds.has(c.a.offeringId) || copiedIds.has(c.b.offeringId)
    );

    return res.status(201).json({
      dryRun: false,
      message: `${created.length} offering${created.length === 1 ? "" : "s"} copied from ${termLabelOf(source)} into ${termLabelOf(target)} as unpublished drafts; ${skipped.length} skipped.`,
      source: { id: String(source._id), label: termLabelOf(source) },
      target: { id: String(target._id), label: termLabelOf(target) },
      created,
      skipped,
      onConflict,
      conflictCount: conflicts.length,
      conflicts: conflicts.slice(0, 50),
    });
  } catch (error) {
    return sendError(res, error, "duplicateCourseOfferings", "Failed to duplicate the course offerings.");
  }
}
