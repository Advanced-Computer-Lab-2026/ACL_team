import { after, afterEach, before, beforeEach, test } from "node:test";
import assert from "node:assert/strict";
import { once } from "node:events";
import express from "express";
import mongoose from "mongoose";
import { MongoMemoryServer } from "mongodb-memory-server";

import User from "../models/User.js";
import AcademicTerm from "../models/AcademicTerm.js";
import SchedulingPreference from "../models/SchedulingPreference.js";
import schedulingPreferenceRoutes from "../routes/schedulingPreferenceRoutes.js";

/*
 * Requirement 58: an advisor or coordinator views an advising student's
 * submitted preferences. In-memory MongoDB only.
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

async function getPreferences(user, studentId, termId) {
  const app = express();
  app.use(express.json());
  if (user) {
    app.use((req, _res, next) => {
      req.user = user;
      next();
    });
  }
  app.use("/api/scheduling-preferences", schedulingPreferenceRoutes);

  const server = app.listen(0, "127.0.0.1");
  await once(server, "listening");
  const { port } = server.address();

  try {
    const response = await fetch(
      `http://127.0.0.1:${port}/api/scheduling-preferences/students/${studentId}/${termId}`
    );
    const body = await response.json();
    return { status: response.status, body };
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

async function createTerm() {
  const now = new Date();
  const day = 24 * 60 * 60 * 1000;
  return AcademicTerm.create({
    academicYear: "2026/2027",
    season: "Winter",
    termStart: new Date(now.getTime() - day),
    termEnd: new Date(now.getTime() + day),
    teachingStart: new Date(now.getTime() - day),
    teachingEnd: new Date(now.getTime() + day),
    advisingDeadline: new Date(now.getTime() + day),
    swapDeadline: new Date(now.getTime() + day),
  });
}

async function createAdvisingStudent(fields) {
  return createUser({
    role: "student",
    studentType: "advising",
    major: "DMET",
    currentSemester: 5,
    gpa: 3.9,
    advisingReason: "probation",
    ...fields,
  });
}

test("Req 58: a coordinator receives a submitted preference with id, priority and update time", async () => {
  const coordinator = await createUser({
    fullName: "Project Coordinator",
    email: "coordinator@guc.edu.eg",
    role: "coordinator",
  });
  const advisor = await createUser({
    fullName: "Sara Ahmed",
    email: "sara.ahmed@guc.edu.eg",
    role: "advisor",
    inAdvisingSystem: true,
  });
  const salma = await createAdvisingStudent({
    fullName: "Salma Adel",
    email: "6412350@student.guc.edu.eg",
    studentId: "64-12350",
    assignedAdvisor: advisor._id,
  });
  const term = await createTerm();
  const saved = await SchedulingPreference.create({
    student: salma._id,
    term: term._id,
    preferredDays: ["Sunday", "Monday"],
    avoidedDays: ["Thursday"],
    priorityOrder: ["preferredDays", "avoidedDays"],
    note: "Mornings when possible",
  });

  const res = await getPreferences(coordinator, salma._id, term._id);

  assert.equal(res.status, 200);
  assert.equal(res.body.submitted, true);
  assert.equal(res.body.student.fullName, "Salma Adel");
  assert.equal(res.body.student.studentId, "64-12350");
  assert.ok(res.body.preferences);
  assert.equal(res.body.preferences._id, String(saved._id));
  assert.deepEqual(res.body.preferences.priorityOrder, ["preferredDays", "avoidedDays"]);
  assert.deepEqual(res.body.preferences.preferredDays, ["Sunday", "Monday"]);
  assert.equal(res.body.preferences.note, "Mornings when possible");
  assert.equal(res.body.preferences.updatedAt, saved.updatedAt.toISOString());
  assert.equal(res.body.preferences.lastUpdatedAt, saved.updatedAt.toISOString());
});

test("Req 58: a student with no preference still returns their identity", async () => {
  const coordinator = await createUser({
    fullName: "Project Coordinator",
    email: "coordinator@guc.edu.eg",
    role: "coordinator",
  });
  const youssef = await createAdvisingStudent({
    fullName: "Youssef Samir",
    email: "6412349@student.guc.edu.eg",
    studentId: "64-12349",
  });
  const term = await createTerm();

  const res = await getPreferences(coordinator, youssef._id, term._id);

  assert.equal(res.status, 200);
  assert.equal(res.body.submitted, false);
  assert.equal(res.body.preferences, null);
  assert.equal(res.body.student.fullName, "Youssef Samir");
  assert.equal(res.body.student.studentId, "64-12349");
  assert.equal(res.body.student.id, String(youssef._id));
});

test("Req 58: an advisor can view preferences for an assigned student", async () => {
  const advisor = await createUser({
    fullName: "Sara Ahmed",
    email: "sara.ahmed@guc.edu.eg",
    role: "advisor",
    inAdvisingSystem: true,
  });
  const salma = await createAdvisingStudent({
    fullName: "Salma Adel",
    email: "6412350@student.guc.edu.eg",
    studentId: "64-12350",
    assignedAdvisor: advisor._id,
  });
  const term = await createTerm();
  const saved = await SchedulingPreference.create({
    student: salma._id,
    term: term._id,
    preferredGroups: [2],
    priorityOrder: ["preferredGroups"],
  });

  const res = await getPreferences(advisor, salma._id, term._id);

  assert.equal(res.status, 200);
  assert.equal(res.body.preferences._id, String(saved._id));
  assert.deepEqual(res.body.preferences.priorityOrder, ["preferredGroups"]);
  assert.equal(res.body.preferences.updatedAt, saved.updatedAt.toISOString());
});

test("Req 58: an advisor cannot view a student assigned to someone else", async () => {
  const sara = await createUser({
    fullName: "Sara Ahmed",
    email: "sara.ahmed@guc.edu.eg",
    role: "advisor",
    inAdvisingSystem: true,
  });
  const nadia = await createUser({
    fullName: "Nadia Ali",
    email: "nadia.ali@guc.edu.eg",
    role: "advisor",
    inAdvisingSystem: true,
  });
  const salma = await createAdvisingStudent({
    fullName: "Salma Adel",
    email: "6412350@student.guc.edu.eg",
    studentId: "64-12350",
    assignedAdvisor: sara._id,
  });
  const term = await createTerm();
  await SchedulingPreference.create({
    student: salma._id,
    term: term._id,
    preferredDays: ["Sunday"],
    priorityOrder: ["preferredDays"],
  });

  const res = await getPreferences(nadia, salma._id, term._id);

  assert.equal(res.status, 403);
  assert.equal(res.body.error.code, "FORBIDDEN");
});
