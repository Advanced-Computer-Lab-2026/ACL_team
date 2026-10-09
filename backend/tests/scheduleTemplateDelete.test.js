import { after, afterEach, before, test } from "node:test";
import assert from "node:assert/strict";
import { once } from "node:events";
import express from "express";
import mongoose from "mongoose";
import { MongoMemoryServer } from "mongodb-memory-server";

import User from "../models/User.js";
import AcademicTerm from "../models/AcademicTerm.js";
import ScheduleTemplate from "../models/ScheduleTemplate.js";
import StudentSchedule from "../models/StudentSchedule.js";
import scheduleTemplateRoutes from "../routes/scheduleTemplateRoutes.js";

/*
 * Deleting a standard schedule template (Coordinator).
 * Same pattern as the team's other tests: in-memory MongoDB, a small Express
 * app, and the signed-in user placed on req.user.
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

async function call(user, method, path) {
  const app = express();
  app.use(express.json());
  if (user) {
    app.use((req, _res, next) => {
      req.user = user;
      next();
    });
  }
  app.use("/api/schedule-templates", scheduleTemplateRoutes);

  const server = app.listen(0, "127.0.0.1");
  await once(server, "listening");
  const { port } = server.address();

  try {
    const response = await fetch(`http://127.0.0.1:${port}${path}`, { method });
    const body = await response.json().catch(() => ({}));
    return { status: response.status, body };
  } finally {
    await new Promise((resolve, reject) =>
      server.close((error) => (error ? reject(error) : resolve()))
    );
  }
}

async function createUser(role, email, extra = {}) {
  return User.create({
    fullName: email.split("@")[0],
    email,
    password: "test-password",
    role,
    active: true,
    ...extra,
  });
}

async function createTerm() {
  const now = new Date();
  return AcademicTerm.create({
    academicYear: "2026/2027",
    season: "Winter",
    termStart: new Date(now.getTime() - DAY),
    termEnd: new Date(now.getTime() + DAY),
    teachingStart: new Date(now.getTime() - DAY),
    teachingEnd: new Date(now.getTime() + DAY),
    advisingDeadline: new Date(now.getTime() + DAY),
    swapDeadline: new Date(now.getTime() + DAY),
  });
}

async function createTemplate(term, groupNumber) {
  return ScheduleTemplate.create({
    term: term._id,
    major: "CS",
    semester: 5,
    groupNumber,
    slots: [],
    published: true,
  });
}

/* ---------------- tests ---------------- */

test("a coordinator can delete a template that no student is assigned to", async () => {
  const coordinator = await createUser("coordinator", "coordinator@guc.edu.eg");
  const term = await createTerm();
  const group1 = await createTemplate(term, 1);
  const group3 = await createTemplate(term, 3);

  const res = await call(coordinator, "DELETE", `/api/schedule-templates/${group3._id}`);

  assert.equal(res.status, 200);
  assert.equal(res.body.deletedId, String(group3._id));
  assert.equal(await ScheduleTemplate.findById(group3._id), null);
  // Other templates are untouched
  assert.ok(await ScheduleTemplate.findById(group1._id));
});

test("a template with assigned students cannot be deleted", async () => {
  const coordinator = await createUser("coordinator", "coordinator@guc.edu.eg");
  const student = await createUser("student", "6499999@student.guc.edu.eg", {
    studentType: "advising",
    studentId: "64-99999",
    major: "CS",
    currentSemester: 5,
  });
  const term = await createTerm();
  const group2 = await createTemplate(term, 2);

  await StudentSchedule.create({
    student: student._id,
    term: term._id,
    studentType: "advising",
    status: "Draft",
    courses: [],
    template: group2._id,
  });

  const res = await call(coordinator, "DELETE", `/api/schedule-templates/${group2._id}`);

  assert.equal(res.status, 409);
  assert.equal(res.body.assignedStudents, 1);
  assert.ok(await ScheduleTemplate.findById(group2._id));
});

test("unknown and invalid template IDs are rejected", async () => {
  const coordinator = await createUser("coordinator", "coordinator@guc.edu.eg");

  const missing = await call(
    coordinator,
    "DELETE",
    `/api/schedule-templates/${new mongoose.Types.ObjectId()}`
  );
  assert.equal(missing.status, 404);

  const invalid = await call(coordinator, "DELETE", "/api/schedule-templates/not-an-id");
  assert.equal(invalid.status, 400);
});

test("only coordinators can delete templates", async () => {
  const term = await createTerm();
  const template = await createTemplate(term, 3);

  for (const role of ["advisor", "administrator"]) {
    const user = await createUser(role, `${role}@guc.edu.eg`);
    const res = await call(user, "DELETE", `/api/schedule-templates/${template._id}`);
    assert.equal(res.status, 403, `${role} should be forbidden`);
  }

  assert.ok(await ScheduleTemplate.findById(template._id));
});