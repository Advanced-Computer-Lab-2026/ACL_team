/*
 * Schedule plan. Database rows are created by the application services in
 * the test harness. This module only names the approved starting states.
 */

import { coursesFor } from "./courses.js";
import { MARIAM_HASSAN_PREFERENCES } from "./preferences.js";

export const ASSIGNMENT_NOW = "2026-09-10T08:00:00.000Z";
export const EVALUATION_NOW = "2026-11-15T10:00:00.000Z";
const CURRENT = "2026/2027:Winter";
const SPRING = "2026/2027:Spring";

export const NORMAL_ASSIGNMENTS = Object.freeze([
  { studentId: "64-11111", name: "Mariam Ahmed", major: "CS", semester: 1, groupNumber: 1, tutorialNumber: 1 },
  { studentId: "64-12355", name: "Hana Khaled", major: "CS", semester: 5, groupNumber: 1, tutorialNumber: 1 },
  { studentId: "64-12358", name: "Laila Hassan", major: "CS", semester: 5, groupNumber: 1, tutorialNumber: 2 },
  { studentId: "64-12357", name: "Omar Farouk", major: "CS", semester: 5, groupNumber: 2, tutorialNumber: 3 },
  { studentId: "64-12364", name: "Ramy Nader", major: "CS", semester: 5, groupNumber: 2, tutorialNumber: 3 },
  { studentId: "64-12359", name: "Yassin Ali", major: "CS", semester: 5, groupNumber: 2, tutorialNumber: 4 },
  { studentId: "64-12361", name: "Kareem Zaki", major: "CS", semester: 5, groupNumber: 3, tutorialNumber: 5 },
  { studentId: "64-12362", name: "Selim Darwish", major: "DMET", semester: 5, groupNumber: 1, tutorialNumber: 1 },
  { studentId: "64-12363", name: "Hania Fathy", major: "DMET", semester: 5, groupNumber: 2, tutorialNumber: 3 },
]);

export const LEGACY_ASSIGNMENTS = Object.freeze(
  NORMAL_ASSIGNMENTS.map((assignment) => ({
    ...assignment,
    tutorialNumber: assignment.groupNumber,
  }))
);

export const UNSCHEDULED = Object.freeze([
  { studentId: "64-12356", name: "Ziad Fathy", reason: "Manual assignment demonstration." },
  { studentId: "64-12360", name: "Mariam Nour", reason: "Automatic assignment demonstration." },
  { studentId: "64-12345", name: "Ahmed Ali", reason: "Stakeholder creates the draft later." },
  { studentId: "64-12346", name: "Mariam Hassan", reason: "Preferences only. No schedule." },
  { studentId: "64-12348", name: "Nour Ibrahim", reason: "Invalid over-allowance draft is isolated and not stored." },
  { studentId: "64-12352", name: "Farah Tarek", reason: "Inactive. No schedule." },
  { studentId: "64-12353", name: "Adam Hany", reason: "Unassigned. No schedule." },
  { studentId: "64-12354", name: "Laila Amr", reason: "Stakeholder creates the draft later." },
]);

const SALMA_COURSES = ["MATH 501", "DMET 501", "CSEN 503", "CSEN 605", "DMET 502"];
const KAREEM_MANDATORY = ["MATH 401", "ELCT 401", "CSEN 403"];

export function findTemplate(scheduling, { major, semester, groupNumber, tutorialNumber }) {
  const matches = scheduling.templates.filter(
    (item) => item.major === major
      && item.semester === semester
      && item.groupNumber === groupNumber
      && item.tutorialNumber === tutorialNumber
  );

  if (matches.length !== 1) {
    throw new Error(`${major} semester ${semester} group ${groupNumber} tutorial ${tutorialNumber} matched ${matches.length} templates.`);
  }

  return matches[0];
}

function templateSlots(scheduling, major, semester, groupNumber, tutorialNumber, courseCodes) {
  const template = findTemplate(scheduling, { major, semester, groupNumber, tutorialNumber });
  const allowed = new Set(courseCodes);

  return scheduling.slots.filter(
    (slot) => template.slotKeys.includes(slot.key) && allowed.has(slot.courseCode)
  );
}

export function buildSchedulePlan(foundation, scheduling, { legacy = false } = {}) {
  const assignments = legacy ? LEGACY_ASSIGNMENTS : NORMAL_ASSIGNMENTS;
  const youssefCourses = coursesFor(foundation.courses, "CS", 5).map((course) => course.code);
  const advising = [
    {
      studentId: "64-12349",
      name: "Youssef Samir",
      termKey: CURRENT,
      status: "Draft",
      courses: youssefCourses,
      groupNumber: 1,
      tutorialNumber: 1,
      major: "CS",
      semester: 5,
      slots: true,
      hours: 28,
      blocksReady: "CHEMt 102",
    },
    {
      studentId: "64-12350",
      name: "Salma Adel",
      termKey: CURRENT,
      status: "Ready for Student Review",
      courses: SALMA_COURSES,
      groupNumber: 1,
      tutorialNumber: 1,
      major: "DMET",
      semester: 5,
      slots: true,
      hours: 22,
    },
    {
      studentId: "64-12347",
      name: "Omar Mohamed",
      termKey: SPRING,
      status: "Draft",
      courses: [],
      mandatorySelected: true,
      slots: false,
      hours: 0,
    },
    {
      studentId: "64-12351",
      name: "Kareem Mostafa",
      termKey: SPRING,
      status: "Draft",
      courses: KAREEM_MANDATORY,
      mandatory: KAREEM_MANDATORY,
      slots: false,
      hours: 14,
    },
  ];

  const occupancy = new Map();
  const claim = (slotKey, studentId) => {
    const holders = occupancy.get(slotKey) ?? [];
    holders.push(studentId);
    occupancy.set(slotKey, holders);
  };

  for (const assignment of assignments) {
    const template = findTemplate(scheduling, assignment);

    for (const slotKey of template.slotKeys) claim(slotKey, assignment.studentId);
  }

  for (const schedule of advising.filter((item) => item.slots)) {
    for (const slot of templateSlots(
      scheduling,
      schedule.major,
      schedule.semester,
      schedule.groupNumber,
      schedule.tutorialNumber,
      schedule.courses
    )) {
      claim(slot.key, schedule.studentId);
    }
  }

  return {
    normal: assignments,
    advising,
    unscheduled: UNSCHEDULED,
    preferences: MARIAM_HASSAN_PREFERENCES,
    nour: {
      studentId: "64-12348",
      termKey: SPRING,
      canonicalSchedule: false,
      intendedCourses: coursesFor(foundation.courses, "DMET", 4).map((course) => course.code),
      intendedHours: 34,
      allowance: 26,
      reason: "The draft service rejects courses already in progress, and it rejects any addition that passes the 26-hour probation allowance. The invalid state is exercised in an isolated test and then removed.",
    },
    occupancy: [...occupancy.entries()]
      .map(([slotKey, studentIds]) => ({ slotKey, studentIds, assignedCount: studentIds.length }))
      .sort((left, right) => left.slotKey.localeCompare(right.slotKey)),
    counts: {
      schedules: assignments.length + advising.length,
      preferences: 1,
      normal: assignments.length,
      advising: advising.length,
    },
  };
}
