import { test } from "node:test";
import assert from "node:assert/strict";

import {
  WEEK_DAYS,
  toWeeklySchedule,
  toScheduleResponse,
} from "../services/weeklyScheduleService.js";

const db = { _id: "c1", code: "CSEN 501", name: "Data Base I" };
const networks = { _id: "c2", code: "CSEN 503", name: "Introduction to Communication Networks" };
const maths = { _id: "c3", code: "MATH 501", name: "Mathematics V (Discrete Math)" };

const slot = (id, course, type, day, startTime, endTime, extra = {}) => ({
  _id: id,
  course,
  type,
  groupNumber: 1,
  day,
  startTime,
  endTime,
  room: "H1",
  ...extra,
});

test("the week runs Saturday to Thursday", () => {
  assert.deepEqual(WEEK_DAYS, ["Saturday", "Sunday", "Monday", "Tuesday", "Wednesday", "Thursday"]);
});

test("meetings are sorted by day and then start time", () => {
  const { meetings } = toWeeklySchedule([
    slot("s3", networks, "Lecture", "Monday", "08:15", "10:15"),
    slot("s2", db, "Tutorial", "Saturday", "10:30", "12:30"),
    slot("s1", db, "Lecture", "Saturday", "08:15", "10:15"),
  ]);

  assert.deepEqual(meetings.map((meeting) => meeting.id), ["s1", "s2", "s3"]);
});

test("each meeting carries course code, name, type, group, time and room", () => {
  const { meetings } = toWeeklySchedule([
    slot("s1", db, "Lab", "Sunday", "13:00", "15:00", { groupNumber: 4, room: "C7.201" }),
  ]);

  assert.deepEqual(meetings[0], {
    id: "s1",
    courseCode: "CSEN 501",
    courseName: "Data Base I",
    type: "Lab",
    groupNumber: 4,
    day: "Sunday",
    startTime: "13:00",
    endTime: "15:00",
    room: "C7.201",
  });
});

test("days without meetings are days off", () => {
  const { daysOff } = toWeeklySchedule([
    slot("s1", db, "Lecture", "Saturday", "08:15", "10:15"),
    slot("s2", networks, "Lecture", "Monday", "08:15", "10:15"),
    slot("s3", maths, "Lecture", "Thursday", "08:15", "10:15"),
  ]);

  assert.deepEqual(daysOff, ["Sunday", "Tuesday", "Wednesday"]);
});

test("an empty schedule reports no days off", () => {
  assert.deepEqual(toWeeklySchedule([]), { days: WEEK_DAYS, meetings: [], daysOff: [] });
});

test("slots whose course was deleted are skipped", () => {
  const { meetings } = toWeeklySchedule([
    slot("s1", null, "Lecture", "Saturday", "08:15", "10:15"),
    null,
    slot("s2", db, "Lecture", "Sunday", "08:15", "10:15"),
  ]);

  assert.deepEqual(meetings.map((meeting) => meeting.id), ["s2"]);
});

test("the response lists chosen courses that have no slot yet", () => {
  const response = toScheduleResponse({
    student: { studentId: "64-12350", fullName: "Salma Adel", studentType: "advising", major: "DMET", currentSemester: 5 },
    term: { academicYear: "2026/2027", season: "Winter" },
    schedule: {
      status: "Draft",
      version: 1,
      courses: [maths, db, networks],
      slots: [slot("s1", db, "Lecture", "Saturday", "08:15", "10:15")],
    },
  });

  assert.equal(response.term.label, "Winter 2026/2027");
  assert.equal(response.groupNumber, null);
  assert.deepEqual(response.unscheduledCourses, [
    { code: "CSEN 503", name: "Introduction to Communication Networks" },
    { code: "MATH 501", name: "Mathematics V (Discrete Math)" },
  ]);
});

test("the response exposes only public student fields", () => {
  const response = toScheduleResponse({
    student: { studentId: "64-12355", fullName: "Hana Khaled", studentType: "normal", major: "CS", currentSemester: 5, password: "hash", email: "x" },
    term: { academicYear: "2026/2027", season: "Winter" },
    schedule: { status: "Schedule Assigned", version: 1, template: { groupNumber: 1 }, courses: [], slots: [] },
  });

  assert.deepEqual(Object.keys(response.student).sort(), ["currentSemester", "fullName", "major", "studentId", "studentType"]);
  assert.equal(response.groupNumber, 1);
});
