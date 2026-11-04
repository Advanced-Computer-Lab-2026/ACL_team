import { after, afterEach, before, test } from "node:test";
import assert from "node:assert/strict";
import { once } from "node:events";
import express from "express";
import mongoose from "mongoose";
import { MongoMemoryServer } from "mongodb-memory-server";

import User from "../models/User.js";
import AcademicTerm from "../models/AcademicTerm.js";
import StudentSchedule from "../models/StudentSchedule.js";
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

async function createTerm({ season = "Spring", advisingDeadlineInDays = 10 } = {}) {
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

async function setup() {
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
    currentSemester: 5,
    gpa: 2.5,
    assignedAdvisor: advisor._id,
  });
  const term = await createTerm();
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
  const closed = await createTerm({ season: "Winter", advisingDeadlineInDays: -1 });

  const { status, body } = await call(advisor, "POST", draftPath(student), { termId: closed._id });

  assert.equal(status, 409);
  assert.equal(body.error.code, "ADVISING_DEADLINE_PASSED");
});

test("Req 62: draft terms list only terms still open for advising", async () => {
  const { advisor, term } = await setup();
  await createTerm({ season: "Winter", advisingDeadlineInDays: -1 });

  const { status, body } = await call(advisor, "GET", "/api/drafts/terms");

  assert.equal(status, 200);
  assert.deepEqual(body.terms.map((t) => t._id), [String(term._id)]);
});

test("Req 62: students cannot use the draft routes", async () => {
  const { student, term } = await setup();

  const { status } = await call(student, "POST", draftPath(student), { termId: term._id });
  assert.equal(status, 403);
});
