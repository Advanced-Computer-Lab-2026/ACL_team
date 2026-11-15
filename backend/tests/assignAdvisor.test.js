import { after, afterEach, before, beforeEach, test } from "node:test";
import assert from "node:assert/strict";
import { once } from "node:events";
import express from "express";
import mongoose from "mongoose";
import { MongoMemoryServer } from "mongodb-memory-server";

import User from "../models/User.js";
import Notification from "../models/Notification.js";
import AcademicTerm from "../models/AcademicTerm.js";
import StudentSchedule from "../models/StudentSchedule.js";
import SchedulingPreference from "../models/SchedulingPreference.js";
import advisingRoutes from "../routes/advisingRoutes.js";

/*
 * Requirement 14: assign or reassign an advisor using the business student ID.
 * In-memory MongoDB only. Does not touch the shared database or seed.js.
 */

let memoryServer;
let savedDevEmail;
let savedNodeEnv;

before(async () => {
  memoryServer = await MongoMemoryServer.create();
  await mongoose.connect(memoryServer.getUri());
});

after(async () => {
  await mongoose.disconnect();
  await memoryServer.stop();
});

beforeEach(() => {
  savedDevEmail = process.env.DEV_USER_EMAIL;
  savedNodeEnv = process.env.NODE_ENV;
  delete process.env.DEV_USER_EMAIL;
  process.env.NODE_ENV = "test";
});

afterEach(async () => {
  if (savedDevEmail === undefined) delete process.env.DEV_USER_EMAIL;
  else process.env.DEV_USER_EMAIL = savedDevEmail;

  if (savedNodeEnv === undefined) delete process.env.NODE_ENV;
  else process.env.NODE_ENV = savedNodeEnv;

  for (const collection of Object.values(mongoose.connection.collections)) {
    await collection.deleteMany({});
  }
});

async function post(user, studentId, body) {
  const app = express();
  app.use(express.json());
  if (user) {
    app.use((req, _res, next) => {
      req.user = user;
      next();
    });
  }
  app.use("/api/advising", advisingRoutes);

  const server = app.listen(0, "127.0.0.1");
  await once(server, "listening");
  const { port } = server.address();

  try {
    const response = await fetch(
      `http://127.0.0.1:${port}/api/advising/students/${encodeURIComponent(studentId)}/advisor`,
      {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(body),
      }
    );
    const responseBody = await response.json();
    return { status: response.status, body: responseBody };
  } finally {
    await new Promise((resolve, reject) =>
      server.close((error) => (error ? reject(error) : resolve()))
    );
  }
}

async function createUser(fields) {
  return User.create({
    password: "test-password",
    active: true,
    ...fields,
  });
}

async function createAdvisor(fullName, email, extra = {}) {
  return createUser({
    fullName,
    email,
    role: "advisor",
    inAdvisingSystem: true,
    ...extra,
  });
}

async function createAdvisingStudent(fields) {
  return createUser({
    role: "student",
    studentType: "advising",
    major: "CS",
    currentSemester: 3,
    gpa: 3.2,
    advisingReason: "failedCourses",
    walletBalance: 100,
    ...fields,
  });
}

function idOf(value) {
  return value?.toString();
}

test("Req 14: a business student ID such as 64-12345 is accepted", async () => {
  const coordinator = await createUser({
    fullName: "Project Coordinator",
    email: "coordinator@guc.edu.eg",
    role: "coordinator",
  });
  const nadia = await createAdvisor("Nadia Ali", "nadia.ali@guc.edu.eg");
  await createAdvisingStudent({
    fullName: "Ahmed Ali",
    email: "6412345@student.guc.edu.eg",
    studentId: "64-12345",
  });

  const res = await post(coordinator, " 64-12345 ", {
    advisorEmail: "nadia.ali@guc.edu.eg",
  });

  assert.equal(res.status, 200);
  assert.equal(res.body.reassigned, true);
  assert.equal(res.body.student.studentId, "64-12345");
  assert.equal(res.body.advisor.email, nadia.email);
  assert.equal(res.body.advisor.fullName, "Nadia Ali");
});

test("Req 14: first assignment records only the new advisor", async () => {
  const coordinator = await createUser({
    fullName: "Project Coordinator",
    email: "coordinator@guc.edu.eg",
    role: "coordinator",
  });
  const nadia = await createAdvisor("Nadia Ali", "nadia.ali@guc.edu.eg");
  const ahmed = await createAdvisingStudent({
    fullName: "Ahmed Ali",
    email: "6412345@student.guc.edu.eg",
    studentId: "64-12345",
  });

  const res = await post(coordinator, "64-12345", {
    advisorEmail: "nadia.ali@guc.edu.eg",
  });

  assert.equal(res.status, 200);

  const updated = await User.findById(ahmed._id);
  assert.equal(idOf(updated.assignedAdvisor), idOf(nadia._id));
  assert.equal(updated.advisorHistory.length, 1);
  assert.equal(idOf(updated.advisorHistory[0].advisor), idOf(nadia._id));
  assert.equal(idOf(updated.advisorHistory[0].assignedBy), idOf(coordinator._id));
  assert.equal(updated.advisorHistory[0].unassignedAt, undefined);
  const notification = await Notification.findOne({ recipient: nadia._id }).lean();
  assert.equal(notification.type, "advising");
  assert.match(notification.message, /Ahmed Ali/);
});

test("Req 14: reassignment keeps the previous open history row and changes the current advisor", async () => {
  const coordinator = await createUser({
    fullName: "Project Coordinator",
    email: "coordinator@guc.edu.eg",
    role: "coordinator",
  });
  const sara = await createAdvisor("Sara Ahmed", "sara.ahmed@guc.edu.eg");
  const nadia = await createAdvisor("Nadia Ali", "nadia.ali@guc.edu.eg");
  const assignedAt = new Date("2026-09-01T09:00:00.000Z");
  const ahmed = await createAdvisingStudent({
    fullName: "Ahmed Ali",
    email: "6412345@student.guc.edu.eg",
    studentId: "64-12345",
    assignedAdvisor: sara._id,
    advisorHistory: [
      {
        advisor: sara._id,
        assignedBy: coordinator._id,
        assignedAt,
      },
    ],
  });

  const res = await post(coordinator, "64-12345", {
    advisorEmail: "nadia.ali@guc.edu.eg",
  });

  assert.equal(res.status, 200);
  assert.equal(res.body.reassigned, true);

  const updated = await User.findById(ahmed._id);
  assert.equal(idOf(updated.assignedAdvisor), idOf(nadia._id));
  assert.equal(updated.advisorHistory.length, 2);

  const saraRows = updated.advisorHistory.filter(
    (entry) => idOf(entry.advisor) === idOf(sara._id)
  );
  assert.equal(saraRows.length, 1);
  assert.ok(saraRows[0].unassignedAt);
  assert.equal(saraRows[0].assignedAt.toISOString(), assignedAt.toISOString());

  const current = updated.advisorHistory.find((entry) => !entry.unassignedAt);
  assert.equal(idOf(current.advisor), idOf(nadia._id));
  assert.equal(idOf(current.assignedBy), idOf(coordinator._id));
});

test("Req 14: an assigned advisor with empty history is preserved when reassigned", async () => {
  const coordinator = await createUser({
    fullName: "Project Coordinator",
    email: "coordinator@guc.edu.eg",
    role: "coordinator",
  });
  const sara = await createAdvisor("Sara Ahmed", "sara.ahmed@guc.edu.eg");
  const nadia = await createAdvisor("Nadia Ali", "nadia.ali@guc.edu.eg");
  const now = new Date();
  const term = await AcademicTerm.create({
    academicYear: "2026/2027",
    season: "Winter",
    termStart: new Date(now.getTime() - 86400000),
    termEnd: new Date(now.getTime() + 86400000),
    teachingStart: new Date(now.getTime() - 86400000),
    teachingEnd: new Date(now.getTime() + 86400000),
    advisingDeadline: new Date(now.getTime() + 86400000),
    swapDeadline: new Date(now.getTime() + 86400000),
  });
  const ahmed = await createAdvisingStudent({
    fullName: "Ahmed Ali",
    email: "6412345@student.guc.edu.eg",
    studentId: "64-12345",
    assignedAdvisor: sara._id,
    advisorHistory: [],
  });
  const schedule = await StudentSchedule.create({
    student: ahmed._id,
    term: term._id,
    studentType: "advising",
    status: "Draft",
    blockingStep: "Advisor to complete and validate the draft",
    version: 2,
    courses: [],
  });
  const preferences = await SchedulingPreference.create({
    student: ahmed._id,
    term: term._id,
    preferredDays: ["Sunday"],
    note: "Keep mornings free",
  });

  const res = await post(coordinator, "64-12345", {
    advisorEmail: "Nadia.Ali@guc.edu.eg",
  });

  assert.equal(res.status, 200);

  const updated = await User.findById(ahmed._id);
  assert.equal(idOf(updated.assignedAdvisor), idOf(nadia._id));
  assert.equal(updated.fullName, "Ahmed Ali");
  assert.equal(updated.gpa, 3.2);
  assert.equal(updated.major, "CS");
  assert.equal(updated.walletBalance, 100);
  assert.equal(updated.advisingReason, "failedCourses");
  assert.equal(updated.advisorHistory.length, 2);

  const saraRow = updated.advisorHistory.find(
    (entry) => idOf(entry.advisor) === idOf(sara._id)
  );
  const nadiaRow = updated.advisorHistory.find(
    (entry) => idOf(entry.advisor) === idOf(nadia._id)
  );
  assert.ok(saraRow);
  assert.ok(saraRow.unassignedAt);
  assert.equal(saraRow.assignedBy, undefined);
  assert.ok(nadiaRow);
  assert.equal(nadiaRow.unassignedAt, undefined);
  assert.equal(idOf(nadiaRow.assignedBy), idOf(coordinator._id));

  const savedSchedule = await StudentSchedule.findById(schedule._id).lean();
  assert.equal(savedSchedule.status, "Draft");
  assert.equal(savedSchedule.version, 2);
  assert.equal(savedSchedule.blockingStep, "Advisor to complete and validate the draft");
  assert.deepEqual(savedSchedule.courses, []);
  assert.equal(
    new Date(savedSchedule.updatedAt).toISOString(),
    schedule.updatedAt.toISOString()
  );

  const savedPreferences = await SchedulingPreference.findById(preferences._id).lean();
  assert.deepEqual(savedPreferences.preferredDays, ["Sunday"]);
  assert.equal(savedPreferences.note, "Keep mornings free");
  assert.equal(
    new Date(savedPreferences.updatedAt).toISOString(),
    preferences.updatedAt.toISOString()
  );
  assert.equal(await StudentSchedule.countDocuments(), 1);
  assert.equal(await SchedulingPreference.countDocuments(), 1);
});

test("Req 14: an invalid student ID format is rejected", async () => {
  const coordinator = await createUser({
    fullName: "Project Coordinator",
    email: "coordinator@guc.edu.eg",
    role: "coordinator",
  });
  await createAdvisor("Nadia Ali", "nadia.ali@guc.edu.eg");

  const res = await post(coordinator, "507f1f77bcf86cd799439011", {
    advisorEmail: "nadia.ali@guc.edu.eg",
  });

  assert.equal(res.status, 400);
  assert.equal(res.body.error.code, "INVALID_STUDENT_ID");
});

test("Req 14: a nonexistent student is rejected", async () => {
  const coordinator = await createUser({
    fullName: "Project Coordinator",
    email: "coordinator@guc.edu.eg",
    role: "coordinator",
  });
  await createAdvisor("Nadia Ali", "nadia.ali@guc.edu.eg");

  const res = await post(coordinator, "64-99999", {
    advisorEmail: "nadia.ali@guc.edu.eg",
  });

  assert.equal(res.status, 404);
  assert.equal(res.body.error.code, "ADVISING_STUDENT_NOT_FOUND");
});

test("Req 14: a normal student is rejected", async () => {
  const coordinator = await createUser({
    fullName: "Project Coordinator",
    email: "coordinator@guc.edu.eg",
    role: "coordinator",
  });
  await createAdvisor("Nadia Ali", "nadia.ali@guc.edu.eg");
  await createUser({
    fullName: "Hana Khaled",
    email: "6412355@student.guc.edu.eg",
    role: "student",
    studentType: "normal",
    studentId: "64-12355",
    major: "CS",
    gpa: 1.85,
  });

  const res = await post(coordinator, "64-12355", {
    advisorEmail: "nadia.ali@guc.edu.eg",
  });

  assert.equal(res.status, 404);
  assert.equal(res.body.error.code, "ADVISING_STUDENT_NOT_FOUND");
});

test("Req 14: a nonexistent advisor is rejected", async () => {
  const coordinator = await createUser({
    fullName: "Project Coordinator",
    email: "coordinator@guc.edu.eg",
    role: "coordinator",
  });
  await createAdvisingStudent({
    fullName: "Ahmed Ali",
    email: "6412345@student.guc.edu.eg",
    studentId: "64-12345",
  });

  const res = await post(coordinator, "64-12345", {
    advisorEmail: "missing.advisor@guc.edu.eg",
  });

  assert.equal(res.status, 404);
  assert.equal(res.body.error.code, "AVAILABLE_ADVISOR_NOT_FOUND");
});

test("Req 14: an advisor who is not in the advising system is rejected", async () => {
  const coordinator = await createUser({
    fullName: "Project Coordinator",
    email: "coordinator@guc.edu.eg",
    role: "coordinator",
  });
  await createAdvisor("Nadia Ali", "nadia.ali@guc.edu.eg", {
    inAdvisingSystem: false,
  });
  await createAdvisingStudent({
    fullName: "Ahmed Ali",
    email: "6412345@student.guc.edu.eg",
    studentId: "64-12345",
  });

  const res = await post(coordinator, "64-12345", {
    advisorEmail: "nadia.ali@guc.edu.eg",
  });

  assert.equal(res.status, 404);
  assert.equal(res.body.error.code, "AVAILABLE_ADVISOR_NOT_FOUND");

  const ahmed = await User.findOne({ studentId: "64-12345" });
  assert.equal(ahmed.assignedAdvisor, undefined);
  assert.equal(ahmed.advisorHistory.length, 0);
});

test("Req 14: a non-coordinator cannot assign an advisor", async () => {
  const advisor = await createAdvisor("Sara Ahmed", "sara.ahmed@guc.edu.eg");
  await createAdvisingStudent({
    fullName: "Ahmed Ali",
    email: "6412345@student.guc.edu.eg",
    studentId: "64-12345",
  });

  const res = await post(advisor, "64-12345", {
    advisorEmail: "sara.ahmed@guc.edu.eg",
  });

  assert.equal(res.status, 403);
  assert.equal(res.body.error.code, "COORDINATOR_ONLY");
});

test("Req 14: an anonymous request is rejected", async () => {
  const res = await post(null, "64-12345", {
    advisorEmail: "nadia.ali@guc.edu.eg",
  });

  assert.equal(res.status, 401);
  assert.equal(res.body.error.code, "UNAUTHENTICATED");
});
