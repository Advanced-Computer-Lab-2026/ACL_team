import { after, afterEach, before, test } from "node:test";
import assert from "node:assert/strict";
import { once } from "node:events";
import express from "express";
import mongoose from "mongoose";
import { MongoMemoryServer } from "mongodb-memory-server";

import User from "../models/User.js";
import AcademicTerm from "../models/AcademicTerm.js";
import StudentSchedule from "../models/StudentSchedule.js";
import Course from "../models/Course.js";
import CourseOffering from "../models/CourseOffering.js";
import AcademicRecord from "../models/AcademicRecord.js";
import Slot from "../models/Slot.js";
import ExtraHoursRequest from "../models/ExtraHoursRequest.js";
import MandatoryRemovalRequest from "../models/MandatoryRemovalRequest.js";
import { decideMandatoryRemovalRequest } from "../services/advisingService.js";
import draftScheduleRoutes from "../routes/draftScheduleRoutes.js";

/*
 * M1 – Building advising drafts (Requirements 60, 62, 63, 70-74, 79)
 */

let memoryServer;

before(async () => {
  memoryServer = await MongoMemoryServer.create();
  await mongoose.connect(memoryServer.getUri());
});

after(async () => {
  await mongoose.disconnect();
  await memoryServer.stop();
});

afterEach(async () => {
  for (const collection of Object.values(mongoose.connection.collections)) {
    await collection.deleteMany({});
  }
});

/* ---------------- helpers ---------------- */

const DAY = 24 * 60 * 60 * 1000;

async function call(user, method, path, body) {
  const app = express();
  app.use(express.json());
  app.use((req, _res, next) => {
    req.user = user;
    next();
  });
  app.use("/api/drafts", draftScheduleRoutes);

  const server = app.listen(0, "127.0.0.1");
  await once(server, "listening");
  const { port } = server.address();

  try {
    const response = await fetch(`http://127.0.0.1:${port}${path}`, {
      method,
      headers: { "Content-Type": "application/json" },
      body: body ? JSON.stringify(body) : undefined,
    });
    return { status: response.status, body: await response.json() };
  } finally {
    await new Promise((resolve, reject) =>
      server.close((error) => (error ? reject(error) : resolve()))
    );
  }
}

async function createStaff(role, email) {
  return User.create({ fullName: email.split("@")[0], email, password: "x", role });
}

async function createTerm({ season = "Winter", advisingDeadlineInDays = 10 } = {}) {
  const now = Date.now();
  return AcademicTerm.create({
    academicYear: "2026/2027",
    season,
    termStart: new Date(now - 30 * DAY),
    termEnd: new Date(now + 90 * DAY),
    teachingStart: new Date(now - 20 * DAY),
    teachingEnd: new Date(now + 80 * DAY),
    advisingDeadline: new Date(now + advisingDeadlineInDays * DAY),
    swapDeadline: new Date(now - 25 * DAY),
  });
}

async function setup(season = "Winter") {
  const advisor = await createStaff("advisor", "advisor@guc.edu.eg");
  const otherAdvisor = await createStaff("advisor", "other@guc.edu.eg");
  const coordinator = await createStaff("coordinator", "coordinator@guc.edu.eg");
  const student = await User.create({
    fullName: "Ahmed Ali",
    email: "ahmed@student.guc.edu.eg",
    password: "x",
    role: "student",
    studentType: "advising",
    studentId: "64-12345",
    major: "CS",
    currentSemester: 5, // odd semester = Winter: mandatory courses only open in the student's own season
    gpa: 2.5,
    assignedAdvisor: advisor._id,
  });
  const term = await createTerm({ season });
  return { advisor, otherAdvisor, coordinator, student, term };
}

const draftPath = (student) => `/api/drafts/students/${student._id}`;

/* ---------------- Requirement 62 ---------------- */

test("Req 62: the assigned advisor creates an open draft", async () => {
  const { advisor, student, term } = await setup();

  const before = await call(advisor, "GET", `${draftPath(student)}?termId=${term._id}`);
  assert.equal(before.status, 200);
  assert.equal(before.body.draft, null);

  const { status, body } = await call(advisor, "POST", draftPath(student), { termId: term._id });

  assert.equal(status, 201);
  assert.equal(body.draft.status, "Draft");
  assert.equal(body.draft.editable, true);
  assert.deepEqual(body.draft.courses, []);

  const saved = await StudentSchedule.findOne({ student: student._id, term: term._id }).lean();
  assert.equal(saved.status, "Draft");
  assert.equal(saved.studentType, "advising");
  assert.equal(String(saved.createdBy), String(advisor._id));
});

test("Req 62: a coordinator may create the draft; another advisor may not", async () => {
  const { otherAdvisor, coordinator, student, term } = await setup();

  const denied = await call(otherAdvisor, "POST", draftPath(student), { termId: term._id });
  assert.equal(denied.status, 403);

  const created = await call(coordinator, "POST", draftPath(student), { termId: term._id });
  assert.equal(created.status, 201);
});

test("Req 62: only one schedule per student per term", async () => {
  const { advisor, student, term } = await setup();

  await call(advisor, "POST", draftPath(student), { termId: term._id });
  const second = await call(advisor, "POST", draftPath(student), { termId: term._id });

  assert.equal(second.status, 409);
  assert.equal(second.body.error.code, "SCHEDULE_EXISTS");
  assert.equal(await StudentSchedule.countDocuments(), 1);
});

test("Req 62: no draft after the advising deadline", async () => {
  const { advisor, student } = await setup();
  const closed = await createTerm({ season: "Spring", advisingDeadlineInDays: -1 });

  const { status, body } = await call(advisor, "POST", draftPath(student), { termId: closed._id });

  assert.equal(status, 409);
  assert.equal(body.error.code, "ADVISING_DEADLINE_PASSED");
});

test("Req 62: draft terms list only terms still open for advising", async () => {
  const { advisor, term } = await setup();
  await createTerm({ season: "Spring", advisingDeadlineInDays: -1 });

  const { status, body } = await call(advisor, "GET", "/api/drafts/terms");

  assert.equal(status, 200);
  assert.deepEqual(body.terms.map((t) => t._id), [String(term._id)]);
});

test("Req 62: students cannot use the draft routes", async () => {
  const { student, term } = await setup();

  const { status } = await call(student, "POST", draftPath(student), { termId: term._id });
  assert.equal(status, 403);
});

/* ---------------- Requirement 63 ---------------- */

async function createCourse(code, semester, creditHours = 4) {
  return Course.create({
    code,
    name: `${code} name`,
    creditHours,
    major: "both",
    curriculum: [
      { major: "CS", semester },
      { major: "DMET", semester },
    ],
  });
}

async function offer(course, term, published = true) {
  return CourseOffering.create({ course: course._id, term: term._id, published });
}

async function fail(student, course) {
  return AcademicRecord.create({
    student: student._id,
    course: course._id,
    courseCode: course.code,
    academicYear: "2025/2026",
    season: "Winter",
    status: "failed",
    grade: "F",
    gradePoints: 5,
    creditHours: course.creditHours,
  });
}

// Student in semester 5 who failed CSEN 301 and never attended CSEN 401
async function setupMandatory(season = "Winter") {
  const context = await setup(season);
  const failed = await createCourse("CSEN 301", 3, 4);
  const unattended = await createCourse("CSEN 401", 4, 6);
  const notOffered = await createCourse("CSEN 302", 3, 2);
  await fail(context.student, failed);
  await fail(context.student, notOffered);
  await offer(failed, context.term);
  await offer(unattended, context.term);
  await offer(notOffered, context.term, false);
  await call(context.advisor, "POST", draftPath(context.student), { termId: context.term._id });
  return { ...context, failed, unattended, notOffered };
}

const mandatoryPath = (student) => `${draftPath(student)}/mandatory`;

test("Req 63: the draft lists mandatory candidates and whether each is offered", async () => {
  const { advisor, student, term } = await setupMandatory();

  const { body } = await call(advisor, "GET", `${draftPath(student)}?termId=${term._id}`);
  const byCode = Object.fromEntries(body.mandatory.candidates.map((c) => [c.code, c]));

  assert.equal(byCode["CSEN 301"].reason, "Failed");
  assert.equal(byCode["CSEN 401"].reason, "Unattended");
  assert.equal(byCode["CSEN 301"].offeredInTerm, true);
  assert.equal(byCode["CSEN 302"].offeredInTerm, false);
  assert.equal(body.allowance.allowedHours, 30);
});

test("Req 63: selected mandatory courses are saved in the draft and use up hours", async () => {
  const { advisor, student, term, failed, unattended } = await setupMandatory();

  const { status, body } = await call(advisor, "PUT", mandatoryPath(student), {
    termId: term._id,
    courseIds: [failed._id, unattended._id],
  });

  assert.equal(status, 200);
  assert.equal(body.mandatory.selectedHours, 10);
  assert.ok(body.draft.mandatorySelectedAt);
  assert.deepEqual(body.draft.courses.map((c) => [c.code, c.mandatory]).sort(), [
    ["CSEN 301", true],
    ["CSEN 401", true],
  ]);

  const saved = await StudentSchedule.findOne({ student: student._id }).lean();
  assert.equal(saved.mandatoryCourses.length, 2);
  assert.equal(saved.courses.length, 2);
});

test("Req 63: a new selection replaces the previous one", async () => {
  const { advisor, student, term, failed, unattended } = await setupMandatory();

  await call(advisor, "PUT", mandatoryPath(student), {
    termId: term._id,
    courseIds: [failed._id, unattended._id],
  });
  const { body } = await call(advisor, "PUT", mandatoryPath(student), {
    termId: term._id,
    courseIds: [failed._id],
  });

  assert.deepEqual(body.draft.courses.map((c) => c.code), ["CSEN 301"]);
  assert.equal(body.mandatory.selectedHours, 4);
});

test("Req 63: non-mandatory or unpublished courses cannot be selected as mandatory", async () => {
  const { advisor, student, term, notOffered } = await setupMandatory();
  const other = await createCourse("CSEN 501", 5);
  await offer(other, term);

  const notMandatory = await call(advisor, "PUT", mandatoryPath(student), {
    termId: term._id,
    courseIds: [other._id],
  });
  assert.equal(notMandatory.status, 400);
  assert.equal(notMandatory.body.error.code, "NOT_MANDATORY");

  const unpublished = await call(advisor, "PUT", mandatoryPath(student), {
    termId: term._id,
    courseIds: [notOffered._id],
  });
  assert.equal(unpublished.status, 409);
  assert.equal(unpublished.body.error.code, "NOT_OFFERED");
});

test("Req 63: selecting needs an editable draft", async () => {
  const { advisor, student, term, failed } = await setupMandatory();
  await StudentSchedule.updateOne({ student: student._id }, { status: "Processed" });

  const { status, body } = await call(advisor, "PUT", mandatoryPath(student), {
    termId: term._id,
    courseIds: [failed._id],
  });

  assert.equal(status, 409);
  assert.equal(body.error.code, "DRAFT_NOT_EDITABLE");
});

test("Req 63: mandatory courses open only in the season the student is in", async () => {
  // The student is in semester 5 (odd = Winter), so a Spring term offers none of the mandatory courses
  const { advisor, student, failed } = await setupMandatory();
  const spring = await createTerm({ season: "Spring" });
  await offer(failed, spring);
  assert.equal((await call(advisor, "POST", draftPath(student), { termId: spring._id })).status, 201);

  const { body } = await call(advisor, "GET", `${draftPath(student)}?termId=${spring._id}`);
  const candidate = body.mandatory.candidates.find((c) => c.code === "CSEN 301");
  assert.equal(candidate.offeredInTerm, false);
  assert.match(candidate.unavailableReason, /Winter student/);

  const picked = await call(advisor, "PUT", mandatoryPath(student), { termId: spring._id, courseIds: [failed._id] });
  assert.equal(picked.status, 409);
  assert.equal(picked.body.error.code, "NOT_OFFERED");
});

/* ---------------- Requirement 70 ---------------- */

async function pass(student, course) {
  return AcademicRecord.create({
    student: student._id,
    course: course._id,
    courseCode: course.code,
    academicYear: "2025/2026",
    season: "Winter",
    status: "passed",
    grade: "B",
    gradePoints: 2.3,
    creditHours: course.creditHours,
  });
}

// Mandatory setup plus a mix of other semester 5 / 6 courses
async function setupEligible() {
  const context = await setupMandatory();
  const { student, term } = context;

  const db1 = await createCourse("CSEN 501", 5);
  const networks = await Course.create({
    code: "CSEN 503", name: "Networks", creditHours: 4,
    curriculum: [{ major: "CS", semester: 5 }], prerequisites: ["CSEN 301"],
  });
  const math = await createCourse("MATH 501", 5);
  const os = await createCourse("CSEN 602", 6);
  const winterOnly = await Course.create({
    code: "CSEN 502", name: "Theory", creditHours: 6,
    curriculum: [{ major: "CS", semester: 5 }], offeringSeason: ["Spring"],
  });
  const dmetOnly = await Course.create({
    code: "DMET 501", name: "Media", creditHours: 4, curriculum: [{ major: "DMET", semester: 5 }],
  });
  const unpublished = await createCourse("CSEN 605", 5);
  const english = await createCourse("RPW 401", 4, 2);

  await pass(student, math);
  await pass(student, english);
  for (const course of [db1, networks, math, os, winterOnly, dmetOnly]) await offer(course, term);
  await offer(unpublished, term, false);

  return { ...context, db1, networks, math, os, winterOnly };
}

const eligibleCodes = (body) => body.eligible.courses.map((c) => c.code);

test("Req 70: eligible courses follow progression, prerequisites, season and offerings", async () => {
  const { advisor, student, term } = await setupEligible();

  const { status, body } = await call(advisor, "GET", `${draftPath(student)}?termId=${term._id}`);

  assert.equal(status, 200);
  // CSEN 503 needs the failed CSEN 301, MATH 501 is passed, CSEN 602 is semester 6,
  // CSEN 502 is Spring only, DMET 501 is another major, CSEN 605 is unpublished and
  // CSEN 301 / 401 are mandatory courses
  assert.deepEqual(eligibleCodes(body), ["CSEN 501"]);
});

test("Req 70: a course becomes eligible once its prerequisite is passed", async () => {
  const { advisor, student, term, failed } = await setupEligible();
  await pass(student, failed);

  const { body } = await call(advisor, "GET", `${draftPath(student)}?termId=${term._id}`);

  assert.ok(eligibleCodes(body).includes("CSEN 503"));
  assert.ok(!body.mandatory.candidates.some((c) => c.code === "CSEN 301"));
});

test("Req 70: the Spring-only course is eligible in a Spring term", async () => {
  const { advisor, student, winterOnly } = await setupEligible();
  const spring = await createTerm({ season: "Spring" });
  await offer(winterOnly, spring);

  const { body } = await call(advisor, "GET", `${draftPath(student)}?termId=${spring._id}`);

  assert.deepEqual(eligibleCodes(body), ["CSEN 502"]);
});

/* ---------------- Requirement 71 ---------------- */

const coursesPath = (student) => `${draftPath(student)}/courses`;

async function selectAllMandatory({ advisor, student, term, failed, unattended }) {
  return call(advisor, "PUT", mandatoryPath(student), {
    termId: term._id,
    courseIds: [failed._id, unattended._id],
  });
}

// Extra hours approved, paid and activated for the student's draft (Reqs 87, 91)
async function setPaidExtraHours(student, hours) {
  await ExtraHoursRequest.deleteMany({ student: student._id });
  if (!hours) return;

  const schedule = await StudentSchedule.findOne({ student: student._id });
  await ExtraHoursRequest.create({
    student: student._id,
    advisor: student.assignedAdvisor,
    items: [],
    requestedHours: hours,
    totalCost: hours * 800,
    decision: "approved",
    settlementOption: "payNow",
    settlementStatus: "paid",
    term: schedule.term,
    schedule: schedule._id,
    activation: { schedule: schedule._id, extraHoursApplied: hours, appliedAt: new Date() },
  });
}

test("Req 71: other courses can only be added after the mandatory selection", async () => {
  const { advisor, student, term, db1 } = await setupEligible();

  const { status, body } = await call(advisor, "POST", coursesPath(student), {
    termId: term._id,
    courseId: db1._id,
  });

  assert.equal(status, 409);
  assert.equal(body.error.code, "MANDATORY_NOT_SELECTED");
});

test("Req 71: an eligible course is added as a non-mandatory course", async () => {
  const context = await setupEligible();
  const { advisor, student, term, db1 } = context;
  await selectAllMandatory(context);

  const { status, body } = await call(advisor, "POST", coursesPath(student), {
    termId: term._id,
    courseId: db1._id,
  });

  assert.equal(status, 200);
  const added = body.draft.courses.find((c) => c.code === "CSEN 501");
  assert.equal(added.mandatory, false);
  assert.equal(body.eligible.courses.find((c) => c.code === "CSEN 501").inDraft, true);

  const again = await call(advisor, "POST", coursesPath(student), { termId: term._id, courseId: db1._id });
  assert.equal(again.status, 409);
  assert.equal(again.body.error.code, "ALREADY_IN_DRAFT");
});

test("Req 71: courses the student is not eligible for are rejected", async () => {
  const context = await setupEligible();
  const { advisor, student, term, os, networks } = context;
  await selectAllMandatory(context);

  for (const course of [os, networks]) {
    const { status, body } = await call(advisor, "POST", coursesPath(student), {
      termId: term._id,
      courseId: course._id,
    });
    assert.equal(status, 400, course.code);
    assert.equal(body.error.code, "NOT_ELIGIBLE");
  }
});

test("Req 71: going over the allowance needs approved extra hours", async () => {
  const context = await setupEligible();
  const { advisor, student, term } = context;
  await selectAllMandatory(context); // 10 of 30 hours
  const big = await createCourse("CSEN 510", 5, 21);
  await offer(big, term);

  const denied = await call(advisor, "POST", coursesPath(student), { termId: term._id, courseId: big._id });
  assert.equal(denied.status, 409);
  assert.equal(denied.body.error.code, "EXTRA_HOURS_NOT_APPROVED");

  await setPaidExtraHours(student, 1);
  const allowed = await call(advisor, "POST", coursesPath(student), { termId: term._id, courseId: big._id });
  assert.equal(allowed.status, 200);
});

/* ---------------- Requirement 72 ---------------- */

const removePath = (student, course, term) =>
  `${coursesPath(student)}/${course._id}?termId=${term._id}`;

test("Req 72: a non-mandatory course and its slots are removed from the draft", async () => {
  const context = await setupEligible();
  const { advisor, student, term, db1, failed } = context;
  await selectAllMandatory(context);
  await call(advisor, "POST", coursesPath(student), { termId: term._id, courseId: db1._id });

  const offering = await CourseOffering.findOne({ course: db1._id });
  const slot = await Slot.create({
    offering: offering._id, course: db1._id, term: term._id, type: "Lecture",
    groupNumber: 1, day: "Sunday", startTime: "08:15", endTime: "09:45", room: "C7.01", maxCapacity: 100,
  });
  const failedSlot = await Slot.create({
    offering: (await CourseOffering.findOne({ course: failed._id }))._id, course: failed._id,
    term: term._id, type: "Lecture", groupNumber: 1, day: "Monday", startTime: "08:15",
    endTime: "09:45", room: "C7.02", maxCapacity: 100,
  });
  await StudentSchedule.updateOne({ student: student._id }, { slots: [slot._id, failedSlot._id] });

  const { status, body } = await call(advisor, "DELETE", removePath(student, db1, term));

  assert.equal(status, 200);
  assert.ok(!body.draft.courses.some((c) => c.code === "CSEN 501"));
  assert.equal(body.eligible.courses.find((c) => c.code === "CSEN 501").inDraft, false);
  const saved = await StudentSchedule.findOne({ student: student._id }).lean();
  assert.deepEqual(saved.slots.map(String), [String(failedSlot._id)]);
});

test("Req 72: mandatory courses cannot be removed as normal courses", async () => {
  const context = await setupEligible();
  const { advisor, student, term, failed, db1 } = context;
  await selectAllMandatory(context);

  const mandatory = await call(advisor, "DELETE", removePath(student, failed, term));
  assert.equal(mandatory.status, 409);
  assert.equal(mandatory.body.error.code, "MANDATORY_COURSE");

  const missing = await call(advisor, "DELETE", removePath(student, db1, term));
  assert.equal(missing.status, 404);
  assert.equal(missing.body.error.code, "COURSE_NOT_IN_DRAFT");
});

test("Req 69: an approved mandatory removal clears it from unprocessed schedules and leaves processed schedules alone", async () => {
  const context = await setupEligible();
  const { student, term, failed, unattended, coordinator } = context;
  await selectAllMandatory(context);
  const schedule = await StudentSchedule.findOne({ student: student._id, term: term._id }).lean();

  const processedTerm = await createTerm({ season: "Summer", advisingDeadlineInDays: 10 });
  const processedOffering = await offer(failed, processedTerm);
  const processedSlot = await Slot.create({
    offering: processedOffering._id,
    course: failed._id,
    term: processedTerm._id,
    type: "Lecture",
    groupNumber: 1,
    day: "Sunday",
    startTime: "08:15",
    endTime: "09:45",
    room: "C7.01",
    maxCapacity: 100,
    assignedCount: 0,
  });

  const draftSlot = await createSlot(failed, term, {
    type: "Lecture",
    day: "Monday",
    startTime: "08:15",
    endTime: "09:45",
  });
  await StudentSchedule.updateOne({ _id: schedule._id }, { slots: [draftSlot._id] });
  const processedSchedule = await StudentSchedule.create({
    student: student._id,
    term: processedTerm._id,
    studentType: "advising",
    status: "Processed",
    courses: [failed._id],
    mandatoryCourses: [failed._id],
    slots: [processedSlot._id],
  });

  const request = await MandatoryRemovalRequest.create({
    student: student._id,
    advisor: context.advisor._id,
    courseCode: failed.code,
    reasonType: "incorrect_first_makeup",
    reason: "The course was incorrectly marked mandatory.",
    status: "pending",
  });

  const result = await decideMandatoryRemovalRequest({
    requestId: request._id,
    decision: "approved",
    note: "Approved after review.",
    coordinatorId: coordinator._id,
  });

  assert.equal(result.draftsUpdated, 0);

  let updated = await StudentSchedule.findById(schedule._id).lean();
  assert.deepEqual(updated.courses.map(String).sort(), [String(failed._id), String(unattended._id)].sort());
  assert.deepEqual(updated.mandatoryCourses.map(String).sort(), [String(failed._id), String(unattended._id)].sort());
  assert.ok(updated.slots.map(String).includes(String(draftSlot._id)));
  const processedBeforeRemoval = await StudentSchedule.findById(processedSchedule._id).lean();
  assert.deepEqual(processedBeforeRemoval.courses.map(String), [String(failed._id)]);

  const secondRequest = await MandatoryRemovalRequest.create({
    student: student._id,
    advisor: context.advisor._id,
    courseCode: failed.code,
    reasonType: "incorrect_first_makeup",
    reason: "The course was incorrectly marked mandatory.",
    status: "pending",
  });
  await StudentSchedule.deleteOne({ _id: { $ne: schedule._id }, student: student._id });

  const removalResult = await decideMandatoryRemovalRequest({
    requestId: secondRequest._id,
    decision: "approved",
    note: "Approved after the processed schedule was removed.",
    coordinatorId: coordinator._id,
  });

  assert.equal(removalResult.draftsUpdated, 1);

  updated = await StudentSchedule.findById(schedule._id).lean();
  assert.deepEqual(updated.courses.map(String), [String(unattended._id)]);
  assert.deepEqual(updated.mandatoryCourses.map(String), [String(unattended._id)]);
  assert.ok(!updated.slots.map(String).includes(String(draftSlot._id)));

  const response = await call(context.advisor, "GET", `${draftPath(student)}?termId=${term._id}`);
  assert.equal(response.body.hours.selectedHours, 6);
});

/* ---------------- Requirement 73 ---------------- */

test("Req 73: selected, allowed and remaining hours of the draft", async () => {
  const context = await setupEligible();
  const { advisor, student, term, db1 } = context;
  await selectAllMandatory(context);

  const { body } = await call(advisor, "POST", coursesPath(student), { termId: term._id, courseId: db1._id });

  assert.deepEqual(body.hours, {
    selectedHours: 14,
    mandatoryHours: 10,
    otherHours: 4,
    allowedHours: 30,
    approvedExtraHours: 0,
    extraHours: 0,
    unapprovedExtraHours: 0,
    remainingHours: 16,
    bachelorProject: false,
  });
});

test("Req 73: hours above the allowance are extra; unapproved extra hours are shown", async () => {
  const context = await setupEligible();
  const { advisor, student, term } = context;
  await selectAllMandatory(context);
  const big = await createCourse("CSEN 510", 5, 21);
  await offer(big, term);
  await setPaidExtraHours(student, 5);

  const { body } = await call(advisor, "POST", coursesPath(student), { termId: term._id, courseId: big._id });
  assert.equal(body.hours.selectedHours, 31);
  assert.equal(body.hours.extraHours, 1);
  assert.equal(body.hours.unapprovedExtraHours, 0);
  assert.equal(body.hours.remainingHours, 4);

  await setPaidExtraHours(student, 0);
  const after = await call(advisor, "GET", `${draftPath(student)}?termId=${term._id}`);
  assert.equal(after.body.hours.unapprovedExtraHours, 1);
  assert.equal(after.body.hours.remainingHours, 0);
});

/* ---------------- Requirement 74 ---------------- */

const savePath = (student) => `${draftPath(student)}/save`;

test("Req 74: an incomplete draft is saved with notes and stays editable", async () => {
  const { advisor, student, term } = await setup();
  await call(advisor, "POST", draftPath(student), { termId: term._id });

  const { status, body } = await call(advisor, "PUT", savePath(student), {
    termId: term._id,
    notes: "  Waiting for the CSEN 301 offering  ",
  });

  assert.equal(status, 200);
  assert.equal(body.draft.status, "Draft");
  assert.equal(body.draft.editable, true);
  assert.equal(body.draft.notes, "Waiting for the CSEN 301 offering");
  assert.ok(body.draft.savedAt);
  assert.equal(body.draft.savedBy.fullName, "advisor");
});

test("Req 74: a saved draft is loaded again and editing continues", async () => {
  const context = await setupEligible();
  const { advisor, coordinator, student, term, db1 } = context;
  await selectAllMandatory(context);
  await call(advisor, "PUT", savePath(student), { termId: term._id, notes: "Half done" });

  const later = await call(coordinator, "GET", `${draftPath(student)}?termId=${term._id}`);
  assert.equal(later.body.draft.notes, "Half done");
  assert.equal(later.body.draft.courses.length, 2);

  const added = await call(coordinator, "POST", coursesPath(student), { termId: term._id, courseId: db1._id });
  assert.equal(added.status, 200);
  assert.equal(added.body.draft.notes, "Half done");
});

test("Req 74: saving needs an editable draft and text notes", async () => {
  const { advisor, student, term } = await setup();

  const missing = await call(advisor, "PUT", savePath(student), { termId: term._id });
  assert.equal(missing.status, 404);
  assert.equal(missing.body.error.code, "DRAFT_NOT_FOUND");

  await call(advisor, "POST", draftPath(student), { termId: term._id });
  const invalid = await call(advisor, "PUT", savePath(student), { termId: term._id, notes: 5 });
  assert.equal(invalid.status, 400);
  assert.equal(invalid.body.error.code, "INVALID_NOTES");
});

/* ---------------- Requirement 79 ---------------- */

const validationPath = (student, term) => `${draftPath(student)}/validation?termId=${term._id}`;
const issueTypes = (validation) => [...new Set(validation.issues.map((i) => i.type))].sort();

async function createSlot(course, term, fields) {
  const offering = await CourseOffering.findOne({ course: course._id, term: term._id });
  return Slot.create({
    offering: offering._id, course: course._id, term: term._id, groupNumber: 1,
    room: "C7.01", maxCapacity: 25, ...fields,
  });
}

test("Req 79: a new draft lists its missing courses", async () => {
  const { advisor, student, term } = await setupMandatory();

  const { body } = await call(advisor, "GET", `${draftPath(student)}?termId=${term._id}`);

  assert.equal(body.validation.ready, false);
  assert.deepEqual(issueTypes(body.validation), ["MANDATORY_NOT_SELECTED", "MISSING_MANDATORY", "NO_COURSES"]);
  assert.equal(body.validation.issues.filter((i) => i.type === "MISSING_MANDATORY").length, 2);
  // CSEN 302 is not offered this term, so it is a note rather than an issue
  assert.equal(body.validation.notes.length, 1);
  assert.match(body.validation.notes[0].message, /CSEN 302 \(failed\) cannot be selected: no published offering/);
});

test("Req 79: slots, clashes, capacity, prerequisites, offerings and hours are all reported", async () => {
  const context = await setupEligible();
  const { advisor, student, term, failed, unattended } = context;
  await selectAllMandatory(context);

  // CSEN 301 needs a lecture and a tutorial; only the lecture is chosen
  await Course.updateOne({ _id: failed._id }, { lectureHours: 2, tutorialHours: 2 });
  const lecture = await createSlot(failed, term, { type: "Lecture", day: "Sunday", startTime: "08:15", endTime: "09:45" });
  // CSEN 401's lecture overlaps it and is full
  const full = await createSlot(unattended, term, {
    type: "Lecture", day: "Sunday", startTime: "09:00", endTime: "10:30", maxCapacity: 1, assignedCount: 1,
  });
  // CSEN 401 is unpublished afterwards and needs a course the student never passed
  await CourseOffering.updateOne({ course: unattended._id }, { published: false });
  await Course.updateOne({ _id: unattended._id }, { prerequisites: ["CSEN 999"] });
  // 10 + 21 hours on a 30-hour allowance
  const big = await createCourse("CSEN 510", 5, 21);
  await offer(big, term);
  await StudentSchedule.updateOne(
    { student: student._id },
    { $push: { courses: big._id }, slots: [lecture._id, full._id] }
  );

  const { status, body } = await call(advisor, "GET", validationPath(student, term));

  assert.equal(status, 200);
  assert.equal(body.ready, false);
  assert.deepEqual(issueTypes(body), [
    "CREDIT_HOURS",
    "MISSING_SLOT",
    "SLOT_FULL",
    "TIMETABLE_CLASH",
    "UNMET_PREREQUISITE",
    "UNPUBLISHED_OFFERING",
  ]);
  const message = (type) => body.issues.find((i) => i.type === type).message;
  assert.match(message("MISSING_SLOT"), /CSEN 301 still needs a tutorial group/);
  assert.match(message("UNMET_PREREQUISITE"), /CSEN 999/);
  assert.match(message("CREDIT_HOURS"), /1 extra hour/);
});

test("Req 79: a complete draft has no issues", async () => {
  const { advisor, student, term } = await setup();
  const course = await Course.create({
    code: "CSEN 501", name: "Databases", creditHours: 4, lectureHours: 2,
    curriculum: [{ major: "CS", semester: 5 }],
  });
  await offer(course, term);

  const missing = await call(advisor, "GET", validationPath(student, term));
  assert.equal(missing.status, 404);

  await call(advisor, "POST", draftPath(student), { termId: term._id });
  await call(advisor, "PUT", mandatoryPath(student), { termId: term._id, courseIds: [] });
  await call(advisor, "POST", coursesPath(student), { termId: term._id, courseId: course._id });
  const slot = await createSlot(course, term, { type: "Lecture", day: "Monday", startTime: "10:00", endTime: "11:30" });
  await StudentSchedule.updateOne({ student: student._id }, { slots: [slot._id] });

  const { body } = await call(advisor, "GET", validationPath(student, term));
  assert.deepEqual(body, { ready: true, issues: [], notes: [] });
});

/* ---------------- Requirement 60 ---------------- */

const bachelorPath = (student) => `${draftPath(student)}/bachelor`;

// Semester 8 student who passed every semester 1-6 course and English
async function setupBachelor() {
  const context = await setup();
  const { student, term, advisor } = context;
  await User.updateOne({ _id: student._id }, { currentSemester: 8 });
  for (const [code, semester] of [["CSEN 601", 6], ["RPW 401", 4]]) {
    await pass(student, await createCourse(code, semester, 2));
  }

  const make = async (code, semester, extra = {}) => {
    const course = await Course.create({
      code, name: `${code} name`, creditHours: 2, curriculum: [{ major: "CS", semester }], ...extra,
    });
    await offer(course, term);
    return course;
  };
  const core = [await make("CSEN 901", 9), await make("CSEN 902", 9), await make("CSEN 903", 9)];
  const huma = [
    await make("HUMA 1001", 10, { courseType: "huma" }),
    await make("SEMR 900", 9, { name: "Seminar" }),
    await make("HUMA 1002", 10, { courseType: "huma" }),
  ];

  await call(advisor, "POST", draftPath(student), { termId: term._id });
  await call(advisor, "PUT", mandatoryPath(student), { termId: term._id, courseIds: [] });
  return { ...context, core, huma };
}

const addTo = (advisor, student, term, course) =>
  call(advisor, "POST", coursesPath(student), { termId: term._id, courseId: course._id });

test("Req 60: an eligible student's draft gets the bachelor project in Winter or Spring", async () => {
  const { advisor, student, term } = await setupBachelor();

  const invalid = await call(advisor, "PUT", bachelorPath(student), { termId: term._id, season: "Summer" });
  assert.equal(invalid.status, 400);
  assert.equal(invalid.body.error.code, "INVALID_SEASON");

  const { status, body } = await call(advisor, "PUT", bachelorPath(student), { termId: term._id, season: "Spring" });

  assert.equal(status, 200);
  assert.equal(body.draft.bachelorProject.season, "Spring");
  assert.equal(body.bachelorEligibility.eligible, true);
  // Every course taken with the project is extra hours
  assert.equal(body.hours.bachelorProject, true);
  assert.equal(body.hours.allowedHours, 0);
  // Later-semester courses become available with the project
  assert.ok(body.eligible.courses.some((c) => c.code === "HUMA 1001"));
});

test("Req 60: students who are not eligible cannot get the bachelor project", async () => {
  const { advisor, student, term } = await setup();
  await createCourse("CSEN 301", 3);
  await call(advisor, "POST", draftPath(student), { termId: term._id });

  const { status, body } = await call(advisor, "PUT", bachelorPath(student), { termId: term._id, season: "Winter" });

  assert.equal(status, 409);
  assert.equal(body.error.code, "NOT_BACHELOR_ELIGIBLE");
  assert.match(body.error.message, /CSEN 301/);
});

test("Req 60: at most two core and two humanities courses go with the project", async () => {
  const { advisor, student, term, core, huma } = await setupBachelor();
  await call(advisor, "PUT", bachelorPath(student), { termId: term._id, season: "Winter" });
  await setPaidExtraHours(student, 100);

  for (const course of [core[0], core[1], huma[0], huma[1]]) {
    assert.equal((await addTo(advisor, student, term, course)).status, 200, course.code);
  }
  const thirdCore = await addTo(advisor, student, term, core[2]);
  assert.equal(thirdCore.status, 409);
  assert.equal(thirdCore.body.error.code, "BACHELOR_COURSE_LIMIT");
  const fifth = await addTo(advisor, student, term, huma[2]);
  assert.match(fifth.body.error.message, /at most 4 other courses/);
});

test("Req 60: courses with the project need approved extra hours", async () => {
  const { advisor, student, term, core } = await setupBachelor();
  await call(advisor, "PUT", bachelorPath(student), { termId: term._id, season: "Winter" });

  const denied = await addTo(advisor, student, term, core[0]);
  assert.equal(denied.status, 409);
  assert.equal(denied.body.error.code, "EXTRA_HOURS_NOT_APPROVED");

  await setPaidExtraHours(student, 2);
  const { body } = await addTo(advisor, student, term, core[0]);
  assert.equal(body.hours.extraHours, 2);
  assert.equal(body.hours.unapprovedExtraHours, 0);
});

test("Req 60: the project cannot be added over the course limit and can be removed", async () => {
  const { advisor, student, term, core } = await setupBachelor();
  await StudentSchedule.updateOne({ student: student._id }, { courses: core.map((c) => c._id) });

  const over = await call(advisor, "PUT", bachelorPath(student), { termId: term._id, season: "Winter" });
  assert.equal(over.status, 409);
  assert.equal(over.body.error.code, "BACHELOR_COURSE_LIMIT");

  await StudentSchedule.updateOne({ student: student._id }, { courses: [core[0]._id] });
  await call(advisor, "PUT", bachelorPath(student), { termId: term._id, season: "Winter" });
  const removed = await call(advisor, "DELETE", `${bachelorPath(student)}?termId=${term._id}`);
  assert.equal(removed.status, 200);
  assert.equal(removed.body.draft.bachelorProject, null);

  const again = await call(advisor, "DELETE", `${bachelorPath(student)}?termId=${term._id}`);
  assert.equal(again.status, 404);
});
