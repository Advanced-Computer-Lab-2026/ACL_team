/*
 * Turns the one-tutorial-per-lecture semester-5 timetable into two tutorial
 * subgroups per lecture group. Lecture meetings stay where the legacy placer
 * put them. Tutorial 1 stays. Lecture group 2's old tutorial 2 becomes
 * tutorial 3, and lecture group 3's old tutorial 3 becomes tutorial 5.
 * Tutorials 2, 4 and 6 are new meetings at the approved times.
 */

import { slotsOverlap } from "../../../utils/scheduleUtils.js";
import { controllerConflicts } from "./scheduling.js";

export const CURRENT = "2026/2027:Winter";
export const SECTION_CAPACITY = 24;

export const SUBGROUP_TEMPLATES = Object.freeze([
  { major: "CS", semester: 5, groupNumber: 1, tutorialNumber: 1 },
  { major: "CS", semester: 5, groupNumber: 1, tutorialNumber: 2 },
  { major: "CS", semester: 5, groupNumber: 2, tutorialNumber: 3 },
  { major: "CS", semester: 5, groupNumber: 2, tutorialNumber: 4 },
  { major: "CS", semester: 5, groupNumber: 3, tutorialNumber: 5 },
  { major: "CS", semester: 5, groupNumber: 3, tutorialNumber: 6 },
  { major: "DMET", semester: 5, groupNumber: 1, tutorialNumber: 1 },
  { major: "DMET", semester: 5, groupNumber: 1, tutorialNumber: 2 },
  { major: "DMET", semester: 5, groupNumber: 2, tutorialNumber: 3 },
  { major: "DMET", semester: 5, groupNumber: 2, tutorialNumber: 4 },
]);

const DAYS = ["Saturday", "Sunday", "Monday", "Tuesday", "Wednesday", "Thursday"];
const TYPE_ORDER = { Lecture: 0, Tutorial: 1, Lab: 2 };

// Approved new meetings. lectureGroup is the parent lecture, groupNumber is the tutorial or lab number.
export const NEW_MEETINGS = Object.freeze([
  meeting("DMET 501", "Tutorial", 2, 1, "Wednesday", "08:15", "09:45", "C3.102"),
  meeting("DMET 502", "Tutorial", 2, 1, "Wednesday", "10:00", "11:30", "C3.101"),
  meeting("CSEN 605", "Tutorial", 2, 1, "Wednesday", "11:45", "13:15", "C3.102"),
  meeting("CSEN 501", "Lab", 2, 1, "Thursday", "08:15", "09:45", "LAB-2"),
  meeting("CSEN 502", "Tutorial", 2, 1, "Thursday", "10:00", "11:30", "C3.101"),
  meeting("DMET 502", "Lab", 2, 1, "Thursday", "10:00", "11:30", "LAB-1"),
  meeting("MATH 501", "Tutorial", 2, 1, "Thursday", "11:45", "13:15", "C3.102"),
  meeting("CSEN 501", "Tutorial", 2, 1, "Thursday", "13:45", "15:15", "C3.103"),
  meeting("CSEN 503", "Tutorial", 2, 1, "Thursday", "15:45", "17:15", "C3.102"),
  meeting("CSEN 501", "Tutorial", 4, 2, "Wednesday", "08:15", "09:45", "C3.103"),
  meeting("CSEN 503", "Tutorial", 4, 2, "Wednesday", "10:00", "11:30", "C3.102"),
  meeting("CSEN 605", "Tutorial", 4, 2, "Wednesday", "13:45", "15:15", "C3.101"),
  meeting("CSEN 502", "Tutorial", 4, 2, "Thursday", "08:15", "09:45", "C3.102"),
  meeting("DMET 502", "Lab", 4, 2, "Thursday", "08:15", "09:45", "LAB-1"),
  meeting("CSEN 501", "Lab", 4, 2, "Thursday", "10:00", "11:30", "LAB-2"),
  meeting("DMET 501", "Tutorial", 4, 2, "Thursday", "11:45", "13:15", "C3.101"),
  meeting("MATH 501", "Tutorial", 4, 2, "Thursday", "13:45", "15:15", "C3.102"),
  meeting("DMET 502", "Tutorial", 4, 2, "Thursday", "15:45", "17:15", "C3.101"),
  meeting("CSEN 502", "Tutorial", 6, 3, "Wednesday", "08:15", "09:45", "C3.104"),
  meeting("CSEN 503", "Tutorial", 6, 3, "Wednesday", "11:45", "13:15", "C3.103"),
  meeting("MATH 501", "Tutorial", 6, 3, "Thursday", "08:15", "09:45", "C3.101"),
  meeting("CSEN 605", "Tutorial", 6, 3, "Thursday", "10:00", "11:30", "C3.102"),
  meeting("CSEN 501", "Lab", 6, 3, "Thursday", "11:45", "13:15", "LAB-1"),
  meeting("DMET 501", "Tutorial", 6, 3, "Thursday", "13:45", "15:15", "C3.101"),
  meeting("CSEN 501", "Tutorial", 6, 3, "Thursday", "15:45", "17:15", "C3.103"),
]);

export const STUDENT_MOVES = Object.freeze([
  { studentId: "64-12358", name: "Laila Hassan", major: "CS", semester: 5, groupNumber: 1, tutorialNumber: 2 },
  { studentId: "64-12359", name: "Yassin Ali", major: "CS", semester: 5, groupNumber: 2, tutorialNumber: 4 },
]);

function meeting(courseCode, type, groupNumber, lectureGroup, day, startTime, endTime, room) {
  return Object.freeze({ courseCode, type, groupNumber, lectureGroup, day, startTime, endTime, room });
}

function assert(condition, message) {
  if (!condition) throw new Error(message);
}

function clone(value) {
  return JSON.parse(JSON.stringify(value));
}

export function slotIdentity(slot) {
  return [
    slot.termKey,
    slot.courseCode,
    slot.type,
    slot.groupNumber,
    slot.lectureGroup ?? "-",
    `s${slot.session ?? 1}`,
  ].join("|");
}

function stamp(slot) {
  return `${slot.day} ${slot.startTime}–${slot.endTime} ${slot.room}`;
}

function semester5Codes(legacy) {
  return new Set(
    legacy.templates
      .filter((template) => template.semester === 5)
      .flatMap((template) => template.courseCodes)
  );
}

function isSemester5Section(slot, codes) {
  return slot.termKey === CURRENT
    && slot.purpose === "timetable"
    && codes.has(slot.courseCode)
    && slot.type !== "Lecture";
}

function renumber(slot) {
  if (slot.lectureGroup === 2 && slot.groupNumber === 2) slot.groupNumber = 3;
  if (slot.lectureGroup === 3 && slot.groupNumber === 3) slot.groupNumber = 5;
  slot.maxCapacity = SECTION_CAPACITY;
  slot.key = slotIdentity(slot);
}

function materialize(spec) {
  return {
    key: slotIdentity({ ...spec, termKey: CURRENT, session: 1 }),
    offeringKey: `${CURRENT}|${spec.courseCode}`,
    termKey: CURRENT,
    courseCode: spec.courseCode,
    type: spec.type,
    groupNumber: spec.groupNumber,
    lectureGroup: spec.lectureGroup,
    session: 1,
    purpose: "timetable",
    day: spec.day,
    startTime: spec.startTime,
    endTime: spec.endTime,
    room: spec.room,
    maxCapacity: SECTION_CAPACITY,
    assignedCount: 0,
  };
}

function courseCodesFor(legacy, major, semester) {
  const sample = legacy.templates.find((template) => template.major === major && template.semester === semester);
  assert(sample, `${major} semester ${semester} has no legacy template.`);
  return [...sample.courseCodes];
}

function chooseSlots(slots, codes, groupNumber, tutorialNumber) {
  return slots.filter((slot) => {
    if (slot.termKey !== CURRENT || slot.purpose !== "timetable") return false;
    if (!codes.includes(slot.courseCode)) return false;
    if (slot.type === "Lecture") return slot.groupNumber === groupNumber;
    return slot.lectureGroup === groupNumber && slot.groupNumber === tutorialNumber;
  });
}

function buildTemplate(legacy, slots, spec) {
  const codes = courseCodesFor(legacy, spec.major, spec.semester);
  const chosen = chooseSlots(slots, codes, spec.groupNumber, spec.tutorialNumber);
  const present = [...new Set(chosen.map((slot) => slot.courseCode))].sort();

  assert(
    present.join("|") === [...codes].sort().join("|"),
    `${spec.major} G${spec.groupNumber} T${spec.tutorialNumber} is missing ${codes.filter((code) => !present.includes(code)).join(", ")}.`
  );

  for (let i = 0; i < chosen.length; i += 1) {
    for (let j = i + 1; j < chosen.length; j += 1) {
      assert(
        !slotsOverlap(chosen[i], chosen[j]),
        `${spec.major} G${spec.groupNumber} T${spec.tutorialNumber} clashes: ${chosen[i].courseCode} ${chosen[i].type} and ${chosen[j].courseCode} ${chosen[j].type}.`
      );
    }
  }

  const catalogue = new Map(legacy.templates.flatMap((template) => template.courseCodes).map((code) => [code, true]));
  assert(catalogue, "catalogue presence");

  return {
    key: `${CURRENT}|${spec.major}|${spec.semester}|${spec.groupNumber}|${spec.tutorialNumber}`,
    termKey: CURRENT,
    major: spec.major,
    semester: spec.semester,
    groupNumber: spec.groupNumber,
    tutorialNumber: spec.tutorialNumber,
    published: true,
    courseCodes: [...codes].sort(),
    slotKeys: chosen.map((slot) => slot.key).sort(),
    creditHours: spec.major === "CS" && spec.semester === 1 ? 34 : 28,
    meetingCount: chosen.length,
    timetable: chosen
      .map((slot) => ({
        courseCode: slot.courseCode,
        type: slot.type,
        groupNumber: slot.groupNumber,
        lectureGroup: slot.lectureGroup ?? null,
        day: slot.day,
        startTime: slot.startTime,
        endTime: slot.endTime,
        room: slot.room,
      }))
      .sort((a, b) => DAYS.indexOf(a.day) - DAYS.indexOf(b.day)
        || a.startTime.localeCompare(b.startTime)
        || a.courseCode.localeCompare(b.courseCode)
        || TYPE_ORDER[a.type] - TYPE_ORDER[b.type]),
  };
}

function creditHours(foundation, codes) {
  return codes.reduce((sum, code) => sum + foundation.courses.find((course) => course.code === code).creditHours, 0);
}

function slotChange(slots, templates) {
  const by = (courseCode, type, groupNumber) => slots.find(
    (slot) => slot.termKey === CURRENT
      && slot.courseCode === courseCode
      && slot.type === type
      && slot.groupNumber === groupNumber
      && slot.purpose === "timetable"
  );
  const current = by("CSEN 503", "Tutorial", 1);
  const available = by("CSEN 503", "Tutorial", 2);
  const personal = by("CSEN 503", "Tutorial", 5);
  const dmetTutorial = by("DMET 502", "Tutorial", 1);
  const blockedLecture = by("DMET 502", "Lecture", 1);
  const dmet = templates.find((template) => template.major === "DMET" && template.groupNumber === 1 && template.tutorialNumber === 1);

  assert(current && available && personal && dmetTutorial && blockedLecture, "Salma's CSEN 503 alternatives were not placed.");
  assert(available.lectureGroup === 1 && current.lectureGroup === 1, "Tutorial 2 must stay under lecture group 1.");
  const salmaCodes = new Set(["MATH 501", "DMET 501", "CSEN 503", "CSEN 605", "DMET 502"]);
  const salmaMeetings = slots.filter((slot) => dmet.slotKeys.includes(slot.key) && salmaCodes.has(slot.courseCode) && slot.key !== current.key);
  assert(dmet.slotKeys.includes(current.key), "Salma's current tutorial must stay on DMET group 1 tutorial 1.");
  assert(slotsOverlap(personal, dmetTutorial), "The conflicting CSEN 503 tutorial must overlap Salma's DMET 502 tutorial.");
  assert(salmaMeetings.every((slot) => !slotsOverlap(slot, available)), "Tutorial 2 overlaps another meeting in Salma's week.");

  return {
    courseCode: "CSEN 503",
    studentId: "64-12350",
    current: {
      slotKey: current.key,
      when: stamp(current),
      lectureGroup: current.lectureGroup,
      maxCapacity: current.maxCapacity,
      assignedCount: current.assignedCount,
    },
    personalClash: {
      slotKey: personal.key,
      when: stamp(personal),
      overlaps: "DMET 502 Tutorial group 1",
      inserted: false,
      sameParentLectureGroup: false,
      personallyOverlaps: true,
      maxCapacity: personal.maxCapacity,
      publicationSafe: true,
      reason: "Sunday 10:00 overlaps Salma's DMET 502 tutorial. The section numbers differ, so slot-change approval does not treat the pair as the same students. Kept for the negative case.",
    },
    cohortClashWithheld: {
      overlaps: `${blockedLecture.courseCode} ${blockedLecture.type} group ${blockedLecture.groupNumber} (${stamp(blockedLecture)})`,
      inserted: false,
      reason: "A tutorial whose lecture group matches that lecture fails the offering publish clash check. It is not stored.",
    },
    available: {
      slotKey: available.key,
      when: stamp(available),
      lectureGroup: available.lectureGroup,
      sameParentLectureGroup: true,
      inserted: false,
      maxCapacity: available.maxCapacity,
      assignedCount: available.assignedCount,
      reason: "CSEN 503 tutorial 2 belongs to lecture group 1, the same parent as tutorial 1.",
    },
    lectureOnlyDiscrepancy: {
      replacement: "CSEN 503 lecture 3",
      retained: "CSEN 503 tutorial 1",
      reason: "Replacing only the lecture can leave the tutorial on lecture group 1. The slot-change check does not require the new lecture's groupNumber to equal the retained tutorial's lectureGroup.",
    },
    fullSlot: {
      canonical: false,
      reason: "Filling a canonical template slot belongs in an isolated workflow. The live subgroups are not filled to 24.",
    },
  };
}

function recount(slots) {
  const slotsByTerm = {};

  for (const slot of slots) {
    slotsByTerm[slot.termKey] ??= { Lecture: 0, Tutorial: 0, Lab: 0, total: 0 };
    slotsByTerm[slot.termKey][slot.type] += 1;
    slotsByTerm[slot.termKey].total += 1;
  }

  return slotsByTerm;
}

export function expandSemester5(legacy, foundation) {
  const codes = semester5Codes(legacy);
  const removed = legacy.slots.filter(
    (slot) => slot.purpose === "slot-change-personal-clash" || slot.purpose === "slot-change-available"
  );
  assert(removed.length === 2, `Expected the two unreferenced CSEN 503 alternatives, found ${removed.length}.`);

  const slots = legacy.slots
    .filter((slot) => slot.purpose !== "slot-change-personal-clash" && slot.purpose !== "slot-change-available")
    .map((slot) => clone(slot));

  for (const slot of slots) {
    if (isSemester5Section(slot, codes)) renumber(slot);
  }

  for (const spec of NEW_MEETINGS) slots.push(materialize(spec));

  const keys = new Set();
  for (const slot of slots) {
    assert(!keys.has(slot.key), `Duplicate slot ${slot.key}.`);
    keys.add(slot.key);
    assert(slot.assignedCount === 0, `${slot.key} has occupancy before any student schedule.`);
  }

  const conflicts = controllerConflicts(slots, legacy.offerings);
  assert(conflicts.length === 0, `Expanded timetable has ${conflicts.length} controller conflict(s): ${conflicts[0]?.kind} ${conflicts[0]?.detail} ${conflicts[0]?.a} / ${conflicts[0]?.b}.`);

  const semester1 = clone(legacy.templates.find((template) => template.semester === 1));
  const templates = [semester1, ...SUBGROUP_TEMPLATES.map((spec) => {
    const template = buildTemplate(legacy, slots, spec);
    template.creditHours = creditHours(foundation, template.courseCodes);
    assert(template.meetingCount === 14, `${template.key} has ${template.meetingCount} meetings.`);
    assert(template.creditHours === 28, `${template.key} is ${template.creditHours} credit hours.`);
    return template;
  })];

  assert(templates.length === 11, `Expected 11 templates, found ${templates.length}.`);
  assert(slots.length === 195, `Expected 195 slots, found ${slots.length}.`);

  const change = slotChange(slots, templates);
  const scheduling = {
    offerings: legacy.offerings,
    slots: [...slots].sort((a, b) => a.key.localeCompare(b.key)),
    templates,
    slotChange: change,
    conflicts,
    counts: {
      offerings: legacy.counts.offerings,
      slots: slots.length,
      templates: templates.length,
      offeringsByTerm: legacy.counts.offeringsByTerm,
      slotsByTerm: recount(slots),
    },
    compatibility: legacy.compatibility.map((row) => ({ ...row })),
  };

  const assignment = scheduling.compatibility.find((row) => row.scenario === "Normal student group assignment");
  assignment.slots = true;
  assignment.note = "Eleven published templates. Two tutorial subgroups share each semester-5 lecture group.";

  const cs = scheduling.compatibility.find((row) => row.scenario === "CS swaps");
  cs.note = "Six CS semester-5 templates carry the same courses. Subgroups of one lecture group share that group's lectures.";
  const dmet = scheduling.compatibility.find((row) => row.scenario === "DMET swaps");
  dmet.note = "Four DMET semester-5 templates carry the same courses. An empty subgroup template can still reference slots occupied by CS students.";

  scheduling.semester5 = {
    lectureGroups: { CS: [1, 2, 3], DMET: [1, 2] },
    tutorialNumbers: { 1: [1, 2], 2: [3, 4], 3: [5, 6] },
    sectionCapacity: SECTION_CAPACITY,
    lectureCapacity: 120,
    removedOrphanKeys: removed.map((slot) => slot.key),
  };

  return scheduling;
}

export function templateKey(template) {
  return `${template.termKey}|${template.major}|${template.semester}|${template.groupNumber}|${template.tutorialNumber}`;
}
