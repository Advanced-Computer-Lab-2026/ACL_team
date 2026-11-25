import { after, afterEach, before, test } from "node:test";
import assert from "node:assert/strict";
import { once } from "node:events";
import express from "express";
import mongoose from "mongoose";
import { MongoMemoryServer } from "mongodb-memory-server";

import User from "../models/User.js";
import Course from "../models/Course.js";
import AcademicTerm from "../models/AcademicTerm.js";
import StudentSchedule from "../models/StudentSchedule.js";
import ExtraHoursRequest from "../models/ExtraHoursRequest.js";
import advisingRoutes from "../routes/advisingRoutes.js";
import {
  createExtraHoursRequest,
  decideExtraHoursRequest,
  listExtraHoursRequestsForCoordinator,
  updateExtraHoursRequest,
} from "../services/advisingService.js";
import { historyOf } from "../services/extraHoursHistory.js";

/*
 * Extra-hours requests:
 * - an advisor may open another request while one is pending, but not for a course already requested
 * - the requesting advisor may edit a pending request
 * - the Coordinator may reject only after the advising deadline, and approval returns the confirmed eligibility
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

const DAY = 24 * 60 * 60 * 1000;
const both = (semester) => [
  { major: "CS", semester },
  { major: "DMET", semester },
];

async function createCourse(code, creditHours) {
  return Course.create({
    code,
    name: `${code} name`,
    creditHours,
    courseType: "core",
    major: "both",
    curriculum: both(3),
    recommendedSemester: 3,
    offeringSeason: ["Spring"],
    prerequisites: [],
  });
}

// A semester-3 student (34-hour allowance, up to 3 extra) whose draft holds 33 hours: 4 hours can still be requested
async function setup({ deadlineInDays = 10 } = {}) {
  const advisor = await User.create({ fullName: "Advisor", email: "advisor@guc.edu.eg", password: "x", role: "advisor", active: true });
  const otherAdvisor = await User.create({ fullName: "Other", email: "other@guc.edu.eg", password: "x", role: "advisor", active: true });
  const coordinator = await User.create({ fullName: "Coordinator", email: "coord@guc.edu.eg", password: "x", role: "coordinator", active: true });
  const student = await User.create({
    fullName: "Student",
    email: "student@student.guc.edu.eg",
    password: "x",
    role: "student",
    active: true,
    studentType: "advising",
    studentId: "64-70001",
    major: "CS",
    currentSemester: 3,
    gpa: 2.5,
    assignedAdvisor: advisor._id,
  });

  const now = Date.now();
  const term = await AcademicTerm.create({
    academicYear: "2026/2027",
    season: "Spring",
    termStart: new Date(now - 30 * DAY),
    termEnd: new Date(now + 90 * DAY),
    teachingStart: new Date(now - 20 * DAY),
    teachingEnd: new Date(now + 80 * DAY),
    advisingDeadline: new Date(now + deadlineInDays * DAY),
    swapDeadline: new Date(now - 25 * DAY),
  });

  const scheduled = await Promise.all([8, 8, 8, 9].map((h, i) => createCourse(`CSEN ${301 + i}`, h)));
  await StudentSchedule.create({
    student: student._id,
    term: term._id,
    studentType: "advising",
    status: "Draft",
    courses: scheduled.map((c) => c._id),
  });

  const a = await createCourse("CSEN 401", 2);
  const b = await createCourse("CSEN 402", 1);
  const c = await createCourse("CSEN 403", 2);

  return { advisor, otherAdvisor, coordinator, student, term, a, b, c };
}

async function call(user, method, path, body) {
  const app = express();
  app.use(express.json());
  app.use((req, _res, next) => {
    req.user = user;
    next();
  });
  app.use("/api/advising", advisingRoutes);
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
    await new Promise((resolve, reject) => server.close((error) => (error ? reject(error) : resolve())));
  }
}

test("another request can be opened while one is pending, but not for a course already requested", async () => {
  const { advisor, student, a, b, c } = await setup();

  const first = await createExtraHoursRequest({ studentId: student._id, advisorId: advisor._id, items: [{ courseCode: a.code, hours: 2 }] });
  assert.equal(first.request.decision, "pending");

  // The same course again is refused, and nothing is created
  await assert.rejects(
    createExtraHoursRequest({ studentId: student._id, advisorId: advisor._id, items: [{ courseCode: a.code, hours: 1 }] }),
    (error) => error.code === "COURSE_ALREADY_REQUESTED"
  );

  // The pending request's 2 hours count: 4 - 2 = 2 hours are left, so 3 more are too many
  await assert.rejects(
    createExtraHoursRequest({
      studentId: student._id,
      advisorId: advisor._id,
      items: [
        { courseCode: b.code, hours: 1 },
        { courseCode: c.code, hours: 2 },
      ],
    }),
    (error) => error.code === "OVER_EXTRA_ALLOWANCE" && /other pending requests hold 2/.test(error.message)
  );
  assert.equal(await ExtraHoursRequest.countDocuments({ student: student._id }), 1);

  const second = await createExtraHoursRequest({ studentId: student._id, advisorId: advisor._id, items: [{ courseCode: c.code, hours: 2 }] });
  assert.equal(second.request.decision, "pending");
  assert.equal(second.request.eligibility.totalHoursAfter, 37);
  assert.equal(await ExtraHoursRequest.countDocuments({ student: student._id, decision: "pending" }), 2);

  // A withdrawn request no longer holds its course
  await ExtraHoursRequest.updateOne({ _id: first.request._id }, { decision: "withdrawn", withdrawnAt: new Date() });
  const again = await createExtraHoursRequest({ studentId: student._id, advisorId: advisor._id, items: [{ courseCode: a.code, hours: 1 }] });
  assert.equal(again.request.items[0].courseCode, a.code);
});

test("the requesting advisor can edit a pending request with the same checks", async () => {
  const { advisor, otherAdvisor, coordinator, student, a, b, c } = await setup({ deadlineInDays: -1 });

  const { request } = await createExtraHoursRequest({
    studentId: student._id,
    advisorId: advisor._id,
    items: [{ courseCode: a.code, hours: 1 }],
    note: "first",
  });
  await createExtraHoursRequest({ studentId: student._id, advisorId: advisor._id, items: [{ courseCode: c.code, hours: 1 }] });

  // Its own course stays allowed; another request's course does not
  await assert.rejects(
    updateExtraHoursRequest({ requestId: request._id, advisorId: advisor._id, items: [{ courseCode: c.code, hours: 1 }] }),
    (error) => error.code === "COURSE_ALREADY_REQUESTED"
  );
  await assert.rejects(
    updateExtraHoursRequest({ requestId: request._id, advisorId: otherAdvisor._id, items: [{ courseCode: a.code, hours: 2 }] }),
    (error) => error.code === "NOT_REQUESTING_ADVISOR"
  );
  // Adding the other request's course while editing is refused too
  await assert.rejects(
    updateExtraHoursRequest({
      requestId: request._id,
      advisorId: advisor._id,
      items: [
        { courseCode: a.code, hours: 2 },
        { courseCode: b.code, hours: 1 },
        { courseCode: c.code, hours: 1 },
      ],
    }),
    (error) => error.code === "COURSE_ALREADY_REQUESTED"
  );

  const { request: edited } = await updateExtraHoursRequest({
    requestId: request._id,
    advisorId: advisor._id,
    items: [
      { courseCode: a.code, hours: 2 },
      { courseCode: b.code, hours: 1 },
    ],
    note: "changed",
  });
  assert.equal(edited.requestedHours, 3);
  assert.equal(edited.totalCost, 3 * 800);
  assert.equal(edited.note, "changed");
  assert.equal(edited.eligibility.totalHoursAfter, 37);
  assert.ok(edited.editedAt);
  assert.ok(historyOf(edited.toObject()).some((e) => e.key === "edited"));

  // Once decided it can no longer be edited
  await decideExtraHoursRequest({ requestId: request._id, decision: "rejected", note: "no", coordinatorId: coordinator._id });
  await assert.rejects(
    updateExtraHoursRequest({ requestId: request._id, advisorId: advisor._id, items: [{ courseCode: a.code, hours: 1 }] }),
    (error) => error.code === "CANNOT_EDIT"
  );
});

test("the Coordinator can reject only after the advising deadline; approval returns the confirmed eligibility", async () => {
  const { advisor, coordinator, student, term, a, b } = await setup({ deadlineInDays: 5 });

  const { request } = await createExtraHoursRequest({ studentId: student._id, advisorId: advisor._id, items: [{ courseCode: a.code, hours: 2 }] });

  let list = await listExtraHoursRequestsForCoordinator({ query: "", filters: {} });
  assert.equal(list.rejectionAllowed, false);
  assert.ok(list.advisingDeadline);

  await assert.rejects(
    decideExtraHoursRequest({ requestId: request._id, decision: "rejected", note: "too many", coordinatorId: coordinator._id }),
    (error) => error.code === "REJECT_BEFORE_DEADLINE"
  );
  assert.equal((await ExtraHoursRequest.findById(request._id)).decision, "pending");

  const approved = await decideExtraHoursRequest({ requestId: request._id, decision: "approved", note: "ok", coordinatorId: coordinator._id });
  assert.equal(approved.request.decision, "approved");
  assert.equal(approved.eligibility.probation, false);
  assert.equal(approved.eligibility.maxExtraHours, 3);
  assert.equal(approved.eligibility.totalHoursAfter, 35);

  // After the deadline, Reject is allowed
  await AcademicTerm.updateOne({ _id: term._id }, { advisingDeadline: new Date(Date.now() - DAY) });
  const second = await createExtraHoursRequest({ studentId: student._id, advisorId: advisor._id, items: [{ courseCode: b.code, hours: 1 }] });
  list = await listExtraHoursRequestsForCoordinator({ query: "", filters: {} });
  assert.equal(list.rejectionAllowed, true);
  const rejected = await decideExtraHoursRequest({ requestId: second.request._id, decision: "rejected", note: "late", coordinatorId: coordinator._id });
  assert.equal(rejected.request.decision, "rejected");
});

test("over HTTP: the advisor edits through PATCH, and approval says the eligibility checks were confirmed", async () => {
  const { advisor, coordinator, student, a, b } = await setup();
  const { request } = await createExtraHoursRequest({ studentId: student._id, advisorId: advisor._id, items: [{ courseCode: a.code, hours: 1 }] });

  const edit = await call(advisor, "PATCH", `/api/advising/extra-hours-requests/${request._id}`, {
    items: [{ courseCode: b.code, hours: 1 }],
    note: "swap course",
  });
  assert.equal(edit.status, 200);
  assert.equal(edit.body.request.items[0].courseCode, b.code);

  const coordinatorEdit = await call(coordinator, "PATCH", `/api/advising/extra-hours-requests/${request._id}`, {
    items: [{ courseCode: a.code, hours: 1 }],
  });
  assert.equal(coordinatorEdit.status, 403);

  const reject = await call(coordinator, "PATCH", `/api/advising/extra-hours-requests/${request._id}/decision`, { decision: "rejected", note: "x" });
  assert.equal(reject.status, 409);
  assert.equal(reject.body.code ?? reject.body.error?.code, "REJECT_BEFORE_DEADLINE");

  const approve = await call(coordinator, "PATCH", `/api/advising/extra-hours-requests/${request._id}/decision`, { decision: "approved", note: "ok" });
  assert.equal(approve.status, 200);
  assert.match(approve.body.message, /Eligibility checks confirmed/);
  assert.equal(approve.body.eligibility.totalHoursAfter, 34);
});
