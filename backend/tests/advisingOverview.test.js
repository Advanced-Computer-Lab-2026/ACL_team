import { after, afterEach, before, test } from "node:test";
import assert from "node:assert/strict";
import { once } from "node:events";
import express from "express";
import mongoose from "mongoose";
import { MongoMemoryServer } from "mongodb-memory-server";

import User from "../models/User.js";
import Course from "../models/Course.js";
import AcademicRecord from "../models/AcademicRecord.js";
import AcademicTerm from "../models/AcademicTerm.js";
import StudentSchedule from "../models/StudentSchedule.js";
import advisingRoutes from "../routes/advisingRoutes.js";
import { calculateCreditHourAllowance } from "../services/advisingService.js";

/*
 * M1 – Requirement 59
 * Advising reason, credit-hour allowance, schedule status and
 * bachelor-project eligibility.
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

async function call(user, path) {
  const app = express();
  app.use((req, _res, next) => {
    req.user = user;
    next();
  });
  app.use("/api/advising", advisingRoutes);

  const server = app.listen(0, "127.0.0.1");
  await once(server, "listening");
  const { port } = server.address();

  try {
    const response = await fetch(`http://127.0.0.1:${port}${path}`);
    return { status: response.status, body: await response.json() };
  } finally {
    await new Promise((resolve, reject) =>
      server.close((error) => (error ? reject(error) : resolve()))
    );
  }
}

async function createStudent(extra = {}) {
  return User.create({
    fullName: "Ahmed Ali",
    email: "ahmed.ali@student.guc.edu.eg",
    password: "test-password",
    role: "student",
    studentType: "advising",
    studentId: "64-12345",
    major: "CS",
    currentSemester: 7,
    gpa: 2.5,
    advisingReason: "failedCourses",
    ...extra,
  });
}

async function createCourse(code, semester) {
  return Course.create({
    code,
    name: `${code} name`,
    creditHours: 4,
    major: "both",
    curriculum: [
      { major: "CS", semester },
      { major: "DMET", semester },
    ],
  });
}

async function addRecord(student, course, status) {
  return AcademicRecord.create({
    student: student._id,
    course: course._id,
    courseCode: course.code,
    academicYear: "2025/2026",
    season: "Winter",
    status,
    creditHours: course.creditHours,
  });
}

// Every semester 1-6 course and all four English courses
async function createCurriculum() {
  const codes = [
    ["CSEN 102", 1],
    ["CSEN 202", 2],
    ["CSEN 301", 3],
    ["CSEN 401", 4],
    ["CSEN 501", 5],
    ["CSEN 601", 6],
    ["AS 102", 1],
    ["SM 101", 2],
    ["CPS 402", 3],
    ["RPW 401", 4],
    ["CSEN 701", 7],
  ];
  const courses = {};
  for (const [code, semester] of codes) courses[code] = await createCourse(code, semester);
  return courses;
}

const advisor = { _id: new mongoose.Types.ObjectId(), role: "advisor" };
const overviewPath = (student) => `/api/advising/students/${student._id}/overview`;

/* ---------------- allowance ---------------- */

test("Req 59: standard allowance follows the student's semester", () => {
  const allowed = (currentSemester) =>
    calculateCreditHourAllowance({ currentSemester, gpa: 2 }).allowedHours;

  assert.equal(allowed(3), 34);
  assert.equal(allowed(4), 34);
  assert.equal(allowed(5), 30);
  assert.equal(allowed(6), 30);
  assert.equal(allowed(7), 28);
  assert.equal(allowed(8), 24);
  assert.equal(allowed(10), 24);
});

test("Req 59: probation (GPA 3.70 or above) cuts 25% rounded up and blocks increases", () => {
  const result = calculateCreditHourAllowance({ currentSemester: 3, gpa: 3.7 });

  assert.equal(result.onProbation, true);
  assert.equal(result.standardHours, 34);
  assert.equal(result.allowedHours, 26); // 25.5 rounded up
  assert.equal(result.reductionHours, 8);
  assert.equal(result.canRequestIncrease, false);

  assert.equal(calculateCreditHourAllowance({ currentSemester: 5, gpa: 4 }).allowedHours, 23);
  assert.equal(calculateCreditHourAllowance({ currentSemester: 3, gpa: 3.69 }).onProbation, false);
});

test("Req 59: a student recorded as on probation counts as probation, like the extra-hours flow", () => {
  const recorded = { currentSemester: 5, gpa: 2.5 };

  assert.equal(calculateCreditHourAllowance({ ...recorded, advisingReason: "probation" }).allowedHours, 23);
  assert.equal(calculateCreditHourAllowance({ ...recorded, academicStanding: "Probation" }).onProbation, true);
  assert.equal(calculateCreditHourAllowance(recorded).onProbation, false);
});

/* ---------------- endpoint ---------------- */

test("Req 59: overview returns reason, allowance and a calculated schedule status", async () => {
  const student = await createStudent({ currentSemester: 5, gpa: 3.9, advisingReason: "probation" });

  const { status, body } = await call(advisor, overviewPath(student));

  assert.equal(status, 200);
  assert.equal(body.advisingReason.code, "probation");
  assert.equal(body.advisingReason.label, "Probation");
  assert.equal(body.creditHourAllowance.allowedHours, 23);
  assert.equal(body.scheduleStatus.status, "Not Started");
});

test("Req 59: schedule status comes from the student's draft", async () => {
  const student = await createStudent();
  const term = await AcademicTerm.create({
    academicYear: "2026/2027",
    season: "Winter",
    termStart: new Date("2026-09-20"),
    termEnd: new Date("2027-01-20"),
    teachingStart: new Date("2026-09-27"),
    teachingEnd: new Date("2027-01-10"),
    advisingDeadline: new Date("2026-09-25"),
    swapDeadline: new Date("2026-10-05"),
  });
  await StudentSchedule.create({
    student: student._id,
    term: term._id,
    studentType: "advising",
    status: "Draft",
  });

  const { body } = await call(advisor, overviewPath(student));

  assert.equal(body.scheduleStatus.status, "Draft");
  assert.equal(body.scheduleStatus.blockingStep, "Advisor to complete and validate the draft");
});

test("Req 59: coordinators and administrators may view; students may not", async () => {
  const student = await createStudent();

  for (const role of ["coordinator", "administrator"]) {
    const { status } = await call({ _id: new mongoose.Types.ObjectId(), role }, overviewPath(student));
    assert.equal(status, 200, role);
  }

  const { status } = await call({ _id: student._id, role: "student" }, overviewPath(student));
  assert.equal(status, 403);
});

/* ---------------- bachelor eligibility ---------------- */

test("Req 59: eligible when all semester 1-6 and English courses are passed", async () => {
  const student = await createStudent();
  const courses = await createCurriculum();
  for (const code of Object.keys(courses)) {
    if (code !== "CSEN 701") await addRecord(student, courses[code], "passed");
  }

  const { body } = await call(advisor, overviewPath(student));

  assert.equal(body.bachelorProject.eligible, true);
  assert.deepEqual(body.bachelorProject.reasons, []);
});

test("Req 59: one or two failed semester 1-6 courses keep the student eligible", async () => {
  const student = await createStudent();
  const courses = await createCurriculum();
  for (const code of Object.keys(courses)) {
    if (code === "CSEN 701") continue;
    const failed = code === "CSEN 301" || code === "CSEN 501";
    await addRecord(student, courses[code], failed ? "failed" : "passed");
  }

  const { body } = await call(advisor, overviewPath(student));

  assert.equal(body.bachelorProject.eligible, true);
  assert.deepEqual(
    body.bachelorProject.failedCourses.map((c) => c.code).sort(),
    ["CSEN 301", "CSEN 501"]
  );
});

test("Req 59: three failed courses, missing RPW or an unattended course block eligibility", async () => {
  const courses = await createCurriculum();

  async function eligibilityWith(statuses) {
    await AcademicRecord.deleteMany({});
    await User.deleteMany({});
    const student = await createStudent();
    for (const code of Object.keys(courses)) {
      if (code === "CSEN 701") continue;
      const status = statuses[code] || "passed";
      if (status !== "none") await addRecord(student, courses[code], status);
    }
    return (await call(advisor, overviewPath(student))).body.bachelorProject;
  }

  const threeFailed = await eligibilityWith({
    "CSEN 202": "failed",
    "CSEN 301": "failed",
    "CSEN 401": "failed",
  });
  assert.equal(threeFailed.eligible, false);

  const noRpw = await eligibilityWith({ "RPW 401": "none" });
  assert.equal(noRpw.eligible, false);
  assert.deepEqual(noRpw.missingEnglish.map((c) => c.code), ["RPW 401"]);

  const unattended = await eligibilityWith({ "CSEN 601": "unattended" });
  assert.equal(unattended.eligible, false);
  assert.deepEqual(unattended.otherMissing.map((c) => c.code), ["CSEN 601"]);
});
