import { after, afterEach, before, beforeEach, test } from "node:test";
import assert from "node:assert/strict";
import { once } from "node:events";
import express from "express";
import mongoose from "mongoose";
import { MongoMemoryServer } from "mongodb-memory-server";

import User from "../models/User.js";
import Course from "../models/Course.js";
import CourseOffering from "../models/CourseOffering.js";
import AcademicRecord from "../models/AcademicRecord.js";
import AcademicTerm from "../models/AcademicTerm.js";
import StudentSchedule from "../models/StudentSchedule.js";
import ExtraHoursRequest from "../models/ExtraHoursRequest.js";
import advisingRoutes from "../routes/advisingRoutes.js";
import {
  createExtraHoursRequest,
  getStudentAcademicHistory,
  withdrawExtraHoursRequest,
} from "../services/advisingService.js";
import { sumScheduleCourseCreditHours } from "../utils/scheduleCreditHours.js";

/*
 * M7 – Requirements 50, 51, 52, 53, 54, 55, 61
 * Same pattern as the team's other tests: in-memory MongoDB, a small Express app,
 * and the signed-in user placed on req.user.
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

/* ---------------- helpers ---------------- */

const DAY = 24 * 60 * 60 * 1000;

test("schedule credit totals count each course only once", () => {
  assert.equal(
    sumScheduleCourseCreditHours([
      { _id: "course-a", creditHours: 8 },
      { _id: "course-a", creditHours: 8 },
      { _id: "course-b", creditHours: 9 },
    ]),
    17
  );
});

async function call(user, path) {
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
    const response = await fetch(`http://127.0.0.1:${port}${path}`);
    const body = await response.json();
    return { status: response.status, body };
  } finally {
    await new Promise((resolve, reject) =>
      server.close((error) => (error ? reject(error) : resolve()))
    );
  }
}

async function createStaff(role, email) {
  return User.create({
    fullName: email.split("@")[0],
    email,
    password: "test-password",
    role,
    active: true,
  });
}

async function createStudent({
  studentType = "advising",
  studentId,
  fullName,
  email,
  major = "CS",
  currentSemester = 3,
  advisingReason,
  assignedAdvisor,
}) {
  return User.create({
    fullName,
    email,
    password: "test-password",
    role: "student",
    active: true,
    studentType,
    studentId,
    major,
    currentSemester,
    gpa: 2.5,
    advisingReason,
    assignedAdvisor: assignedAdvisor?._id,
  });
}

async function createCourse(code, creditHours, curriculum, extra = {}) {
  return Course.create({
    code,
    name: `${code} name`,
    creditHours,
    courseType: "core",
    major: "both",
    curriculum,
    recommendedSemester: curriculum[0]?.semester,
    offeringSeason: ["Winter"],
    prerequisites: [],
    ...extra,
  });
}

async function addRecord(student, course, { year, season, status, grade, gradePoints }) {
  return AcademicRecord.create({
    student: student._id,
    course: course._id,
    courseCode: course.code,
    academicYear: year,
    season,
    status,
    grade,
    gradePoints,
    creditHours: course.creditHours,
  });
}

const both = (semester) => [
  { major: "CS", semester },
  { major: "DMET", semester },
];

async function createTwoAdvisorsAndStudents() {
  const advisorA = await createStaff("advisor", "advisor.a@guc.edu.eg");
  const advisorB = await createStaff("advisor", "advisor.b@guc.edu.eg");

  const mariam = await createStudent({
    studentId: "64-11111",
    fullName: "Mariam Hassan",
    email: "mariam.hassan@student.guc.edu.eg",
    major: "CS",
    advisingReason: "probation",
    assignedAdvisor: advisorA,
  });
  const omar = await createStudent({
    studentId: "64-22222",
    fullName: "Omar Mohamed",
    email: "omar.mohamed@student.guc.edu.eg",
    major: "DMET",
    advisingReason: "transfer",
    assignedAdvisor: advisorB,
  });
  const normal = await createStudent({
    studentType: "normal",
    studentId: "64-33333",
    fullName: "Normal Student",
    email: "normal@student.guc.edu.eg",
  });

  return { advisorA, advisorB, mariam, omar, normal };
}

function ids(students) {
  return students.map((s) => s.studentId).sort();
}

/* ---------------- Requirement 50 ---------------- */

test("Req 50: an advisor sees ALL advising students with calculated workflow fields", async () => {
  const { advisorA } = await createTwoAdvisorsAndStudents();

  const res = await call(advisorA, "/api/advising/advisor/students");

  assert.equal(res.status, 200);
  // Includes the student assigned to another advisor, excludes the normal student
  assert.deepEqual(ids(res.body.students), ["64-11111", "64-22222"]);
  for (const student of res.body.students) {
    assert.equal(student.workflowStatus, "Not Started");
    assert.equal(student.blockingStep, "Advisor to create draft schedule");
    assert.ok(student.lastUpdateTime);
    assert.ok(student.assignedAdvisor.fullName);
  }
});

test("Req 50: workflow status is calculated from the student's schedule", async () => {
  const { advisorA, mariam } = await createTwoAdvisorsAndStudents();
  const now = new Date();
  const term = await AcademicTerm.create({
    academicYear: "2026/2027",
    season: "Winter",
    termStart: new Date(now.getTime() - DAY),
    termEnd: new Date(now.getTime() + DAY),
    teachingStart: new Date(now.getTime() - DAY),
    teachingEnd: new Date(now.getTime() + DAY),
    advisingDeadline: new Date(now.getTime() + DAY),
    swapDeadline: new Date(now.getTime() + DAY),
  });
  await StudentSchedule.create({
    student: mariam._id,
    term: term._id,
    studentType: "advising",
    status: "Draft",
    courses: [],
  });

  const res = await call(advisorA, "/api/advising/advisor/students");
  const row = res.body.students.find((s) => s.studentId === "64-11111");

  assert.equal(row.workflowStatus, "Draft");
  assert.equal(row.blockingStep, "Advisor to complete and validate the draft");
});

/* ---------------- Requirement 51 ---------------- */

test("Req 51: search by student ID, full name or GUC email (case-insensitive)", async () => {
  const { advisorA } = await createTwoAdvisorsAndStudents();

  const byId = await call(advisorA, "/api/advising/advisor/students?query=64-111");
  assert.deepEqual(ids(byId.body.students), ["64-11111"]);

  const byName = await call(advisorA, "/api/advising/advisor/students?query=omar");
  assert.deepEqual(ids(byName.body.students), ["64-22222"]);

  const byEmail = await call(
    advisorA,
    `/api/advising/advisor/students?query=${encodeURIComponent("MARIAM.HASSAN@")}`
  );
  assert.deepEqual(ids(byEmail.body.students), ["64-11111"]);

  // Special characters are treated as text, not as a broken pattern
  const special = await call(advisorA, `/api/advising/advisor/students?query=${encodeURIComponent("(")}`);
  assert.equal(special.status, 200);
  assert.deepEqual(special.body.students, []);
});

/* ---------------- Requirement 52 ---------------- */

test("Req 52: filters can be combined, and 'me' shows only my assigned students", async () => {
  const { advisorA } = await createTwoAdvisorsAndStudents();
  const list = (qs) => call(advisorA, `/api/advising/advisor/students?${qs}`);

  assert.deepEqual(ids((await list("advisorId=me")).body.students), ["64-11111"]);
  assert.deepEqual(ids((await list("major=DMET")).body.students), ["64-22222"]);
  assert.deepEqual(ids((await list("advisingReason=probation")).body.students), ["64-11111"]);
  assert.deepEqual(ids((await list("advisorId=me&major=CS")).body.students), ["64-11111"]);
  assert.deepEqual(ids((await list("major=CS&advisingReason=transfer")).body.students), []);
  assert.deepEqual(
    ids((await list(`scheduleStatus=${encodeURIComponent("Not Started")}`)).body.students),
    ["64-11111", "64-22222"]
  );
  assert.deepEqual(ids((await list("pendingRequestType=None")).body.students), ["64-11111", "64-22222"]);
  assert.deepEqual(
    ids((await list(`pendingRequestType=${encodeURIComponent("Extra hours")}`)).body.students),
    []
  );
});

test("Req 52: advisors get the advisor list for the Advisor filter", async () => {
  const { advisorA } = await createTwoAdvisorsAndStudents();

  const res = await call(advisorA, "/api/advising/advisor/advisor-options");

  assert.equal(res.status, 200);
  assert.deepEqual(
    res.body.advisors.map((a) => a.email).sort(),
    ["advisor.a@guc.edu.eg", "advisor.b@guc.edu.eg"]
  );
});

/* ---------------- Requirements 50-53 access ---------------- */

test("Req 50-53: only advisors may use the advisor student list", async () => {
  await createTwoAdvisorsAndStudents();
  const coordinator = await createStaff("coordinator", "coordinator@guc.edu.eg");

  const forbidden = await call(coordinator, "/api/advising/advisor/students");
  assert.equal(forbidden.status, 403);
  assert.equal(forbidden.body.error.code, "ADVISOR_ONLY");

  const unauthenticated = await call(null, "/api/advising/advisor/students");
  assert.equal(unauthenticated.status, 401);
});

/* ---------------- Requirements 54 and 61 ---------------- */

async function createHistoryFixture() {
  const { advisorA, mariam, normal } = await createTwoAdvisorsAndStudents();

  const csen102 = await createCourse("CSEN 102", 6, both(1));
  const math103 = await createCourse("MATH 103", 8, both(1));
  const phys101 = await createCourse("PHYS 101", 5, both(1));
  const edpt201 = await createCourse("EDPT 201", 3, both(1)); // never attended
  const csen202 = await createCourse("CSEN 202", 6, both(2)); // in progress
  await createCourse("CSEN 301", 6, both(3)); // remaining, not yet due
  await createCourse("ELEC 001", 4, both(9), { courseType: "elective" }); // electives excluded
  await createCourse("DMET 602", 4, [{ major: "DMET", semester: 6 }], { major: "DMET" }); // other major

  await addRecord(mariam, csen102, { year: "2024/2025", season: "Winter", status: "passed", grade: "A", gradePoints: 1.0 });
  await addRecord(mariam, math103, { year: "2024/2025", season: "Winter", status: "failed", grade: "F", gradePoints: 5.0 });
  await addRecord(mariam, math103, { year: "2024/2025", season: "First Makeup", status: "passed", grade: "C", gradePoints: 3.0 });
  await addRecord(mariam, phys101, { year: "2024/2025", season: "Spring", status: "failed", grade: "F", gradePoints: 5.0 });
  await addRecord(mariam, csen202, { year: "2025/2026", season: "Winter", status: "inProgress" });

  return { advisorA, mariam, normal };
}

test("Req 54 + 61: history groups completed, current and remaining; failed and unattended are mandatory", async () => {
  const { advisorA, mariam } = await createHistoryFixture();

  const res = await call(advisorA, `/api/advising/students/${mariam._id}/history`);
  assert.equal(res.status, 200);

  const body = res.body;
  assert.equal(body.student.studentId, "64-11111");
  assert.equal(body.student.assignedAdvisor.email, "advisor.a@guc.edu.eg");

  // Completed: MATH 103 counts once, passed in First Makeup with C
  assert.deepEqual(body.completed.map((c) => c.code).sort(), ["CSEN 102", "MATH 103"]);
  assert.equal(body.completed.find((c) => c.code === "MATH 103").grade, "C");
  assert.equal(body.completedHours, 14);

  assert.deepEqual(body.current.map((c) => c.code), ["CSEN 202"]);

  // Remaining: no completed, no current, no electives, no other-major courses
  assert.deepEqual(body.remaining.map((c) => c.code).sort(), ["CSEN 301", "EDPT 201", "PHYS 101"]);
  assert.ok(body.remaining.every((c) => Array.isArray(c.prerequisites)));
  assert.ok(body.remaining.every((c) => Array.isArray(c.offeringSeason)));

  // Req 61: failed (PHYS 101) and unattended (EDPT 201); CSEN 301 is not due yet
  const reasons = Object.fromEntries(body.mandatoryCandidates.map((c) => [c.code, c.reason]));
  assert.deepEqual(reasons, { "PHYS 101": "Failed", "EDPT 201": "Unattended" });
});

test("Req 54: coordinators can view any advising student's history", async () => {
  const { mariam } = await createHistoryFixture();
  const coordinator = await createStaff("coordinator", "coordinator@guc.edu.eg");

  const res = await call(coordinator, `/api/advising/students/${mariam._id}/history`);

  assert.equal(res.status, 200);
  assert.equal(res.body.student.studentId, "64-11111");
});

test("Req 54: an advising student sees only their OWN history, without mandatory candidates", async () => {
  const { mariam } = await createHistoryFixture();

  const own = await call(mariam, "/api/advising/my/history");
  assert.equal(own.status, 200);
  assert.equal(own.body.student.studentId, "64-11111");
  assert.equal(own.body.mandatoryCandidates, undefined);

  // Cannot use the staff route to read someone else's history
  const other = await call(mariam, `/api/advising/students/${new mongoose.Types.ObjectId()}/history`);
  assert.equal(other.status, 403);
});

test("Req 54-56: normal students see only their OWN records; administrators are forbidden", async () => {
  const { mariam, normal } = await createHistoryFixture();
  const admin = await createStaff("administrator", "admin@guc.edu.eg");

  // Give the normal student one passed course so there is something to show
  const csen102 = await Course.findOne({ code: "CSEN 102" });
  await addRecord(normal, csen102, { year: "2024/2025", season: "Winter", status: "passed", grade: "B", gradePoints: 2.0 });

  // Normal student: own history (no mandatory candidates), years and transcript
  const normalOwn = await call(normal, "/api/advising/my/history");
  assert.equal(normalOwn.status, 200);
  assert.equal(normalOwn.body.student.studentId, "64-33333");
  assert.deepEqual(normalOwn.body.completed.map((c) => c.code), ["CSEN 102"]);
  assert.equal(normalOwn.body.mandatoryCandidates, undefined);

  const normalYears = await call(normal, "/api/advising/my/years");
  assert.equal(normalYears.status, 200);
  assert.deepEqual(normalYears.body.years, ["2024/2025"]);

  const normalTranscript = await call(
    normal,
    `/api/advising/my/transcript/${encodeURIComponent("2024/2025")}`
  );
  assert.equal(normalTranscript.status, 200);
  assert.equal(normalTranscript.body.student.studentId, "64-33333");

  // ...but a normal student can never use the staff route to read someone else's records
  const normalStaff = await call(normal, `/api/advising/students/${mariam._id}/history`);
  assert.equal(normalStaff.status, 403);

  // Administrators are not allowed on either route
  const adminStaff = await call(admin, `/api/advising/students/${mariam._id}/history`);
  assert.equal(adminStaff.status, 403);

  const adminOwn = await call(admin, "/api/advising/my/history");
  assert.equal(adminOwn.status, 403);
});

/* ---------------- Requirement 55 ---------------- */

test("Req 55: only attended years are listed, newest first", async () => {
  const { advisorA, mariam } = await createHistoryFixture();

  const staff = await call(advisorA, `/api/advising/students/${mariam._id}/years`);
  assert.equal(staff.status, 200);
  assert.deepEqual(staff.body.years, ["2025/2026", "2024/2025"]);

  const own = await call(mariam, "/api/advising/my/years");
  assert.deepEqual(own.body.years, ["2025/2026", "2024/2025"]);
});

test("Req 55: transcript sessions are in order, empty sessions are hidden, session GPA is calculated", async () => {
  const { advisorA, mariam } = await createHistoryFixture();
  const year = encodeURIComponent("2024/2025");

  const res = await call(advisorA, `/api/advising/students/${mariam._id}/transcript/${year}`);

  assert.equal(res.status, 200);
  assert.equal(res.body.year, "2024/2025");
  assert.equal(res.body.student.studentId, "64-11111");
  assert.deepEqual(res.body.sessions.map((s) => s.season), ["Winter", "Spring", "First Makeup"]);

  // Winter: CSEN 102 (A = 1.0, 6h) and MATH 103 (F = 5.0, 8h) -> (6 + 40) / 14 = 3.29
  const winter = res.body.sessions.find((s) => s.season === "Winter");
  assert.equal(winter.gpa, 3.29);
  assert.deepEqual(winter.courses.map((c) => c.code).sort(), ["CSEN 102", "MATH 103"]);

  const own = await call(mariam, `/api/advising/my/transcript/${year}`);
  assert.equal(own.status, 200);
  assert.deepEqual(own.body.sessions.map((s) => s.season), ["Winter", "Spring", "First Makeup"]);
});

test("Req 55: a year with no records returns 404", async () => {
  const { advisorA, mariam } = await createHistoryFixture();

  const res = await call(
    advisorA,
    `/api/advising/students/${mariam._id}/transcript/${encodeURIComponent("2019/2020")}`
  );

  assert.equal(res.status, 404);
  assert.equal(res.body.error.code, "NO_RECORDS_FOUND");
});

test("Req 95: advising students and advisors can view extra-hours decision and settlement history", async () => {
  const advisor = await createStaff("advisor", "extra-hours-advisor@guc.edu.eg");
  const coordinator = await createStaff("coordinator", "extra-hours-coordinator@guc.edu.eg");
  const student = await createStudent({
    studentId: "64-55555",
    fullName: "Extra Hours Student",
    email: "extra-hours-student@student.guc.edu.eg",
    assignedAdvisor: advisor,
  });

  const requestDetails = {
    student: student._id,
    advisor: advisor._id,
    items: [{
      courseCode: "CSEN 301",
      courseName: "Software Engineering",
      hours: 1,
      repeated: false,
      pricePerHour: 800,
      subtotal: 800,
    }],
    requestedHours: 1,
    totalCost: 800,
  };

  await ExtraHoursRequest.create({ ...requestDetails, decision: "pending" });
  await ExtraHoursRequest.create({
    ...requestDetails,
    decision: "rejected",
    decisionNote: "The request does not meet the eligibility criteria.",
    decidedBy: coordinator._id,
    decidedAt: new Date(),
  });
  await ExtraHoursRequest.create({
    ...requestDetails,
    decision: "approved",
    decisionNote: "Approved; choose a settlement option.",
    decidedBy: coordinator._id,
    decidedAt: new Date(),
    settlementOption: "payNow",
    settlementStatus: "awaitingPaymentChoice",
  });

  const studentHistory = await call(student, "/api/advising/my/extra-hours-requests");
  assert.equal(studentHistory.status, 200);
  assert.deepEqual(
    studentHistory.body.requests.map((request) => request.decision).sort(),
    ["approved", "pending", "rejected"]
  );
  const approvedForStudent = studentHistory.body.requests.find((request) => request.decision === "approved");
  assert.equal(approvedForStudent.settlementStatus, "awaitingPaymentChoice");
  assert.equal(approvedForStudent.decisionNote, "Approved; choose a settlement option.");
  assert.equal(approvedForStudent.decidedBy.fullName, coordinator.fullName);

  const advisorHistory = await call(
    advisor,
    `/api/advising/students/${student._id}/extra-hours-requests`
  );
  assert.equal(advisorHistory.status, 200);
  assert.deepEqual(
    advisorHistory.body.requests.map((request) => request.decision).sort(),
    ["approved", "pending", "rejected"]
  );
  const rejectedForAdvisor = advisorHistory.body.requests.find((request) => request.decision === "rejected");
  assert.equal(rejectedForAdvisor.decisionNote, "The request does not meet the eligibility criteria.");
  assert.equal(rejectedForAdvisor.decidedBy.fullName, coordinator.fullName);
});

test("Req 96: only the requesting advisor can withdraw a pending extra-hours request", async () => {
  const advisor = await createStaff("advisor", "withdraw-extra-hours-advisor@guc.edu.eg");
  const otherAdvisor = await createStaff("advisor", "other-withdraw-extra-hours-advisor@guc.edu.eg");
  const student = await createStudent({
    studentId: "64-66777",
    fullName: "Withdraw Extra Hours Student",
    email: "withdraw-extra-hours-student@student.guc.edu.eg",
    assignedAdvisor: advisor,
  });
  const requestDetails = {
    student: student._id,
    advisor: advisor._id,
    items: [{
      courseCode: "CSEN 301",
      courseName: "Software Engineering",
      hours: 1,
      repeated: false,
      pricePerHour: 800,
      subtotal: 800,
    }],
    requestedHours: 1,
    totalCost: 800,
  };

  const pending = await ExtraHoursRequest.create({ ...requestDetails, decision: "pending" });
  const withdrawn = await withdrawExtraHoursRequest({
    requestId: pending._id,
    advisorId: advisor._id,
  });
  assert.equal(withdrawn.request.decision, "withdrawn");
  assert.ok(withdrawn.request.withdrawnAt);

  for (const [decision, settlementStatus] of [
    ["approved", "awaitingPaymentChoice"],
    ["rejected", "notAvailable"],
    ["approved", "paid"],
    ["approved", "deferredToNextInstallment"],
  ]) {
    const request = await ExtraHoursRequest.create({
      ...requestDetails,
      decision,
      settlementStatus,
    });
    await assert.rejects(
      withdrawExtraHoursRequest({ requestId: request._id, advisorId: advisor._id }),
      (error) => error.code === "CANNOT_WITHDRAW"
    );
  }

  const otherPending = await ExtraHoursRequest.create({ ...requestDetails, decision: "pending" });
  await assert.rejects(
    withdrawExtraHoursRequest({ requestId: otherPending._id, advisorId: otherAdvisor._id }),
    (error) => error.code === "NOT_REQUESTING_ADVISOR"
  );
});

test("extra-hours requests reject courses not offered in the current season", async () => {
  const advisor = await createStaff("advisor", "seasonal-extra-hours-advisor@guc.edu.eg");
  const student = await createStudent({
    studentId: "64-66666",
    fullName: "Seasonal Extra Hours Student",
    email: "seasonal-extra-hours-student@student.guc.edu.eg",
    currentSemester: 3,
    assignedAdvisor: advisor,
  });
  const now = Date.now();
  const term = await AcademicTerm.create({
    academicYear: "2026/2027",
    season: "Spring",
    termStart: new Date(now - 30 * DAY),
    termEnd: new Date(now + 90 * DAY),
    teachingStart: new Date(now - 20 * DAY),
    teachingEnd: new Date(now + 80 * DAY),
    advisingDeadline: new Date(now + 10 * DAY),
    swapDeadline: new Date(now - 25 * DAY),
  });

  const winterCourse = await createCourse("CSEN 101", 4, both(3), {
    offeringSeason: ["Winter"],
  });
  const springCourse = await createCourse("CSEN 102", 4, both(3), {
    offeringSeason: ["Spring"],
  });
  const evenSemesterCourse = await createCourse("CSEN 110", 4, both(4), {
    offeringSeason: ["Spring"],
  });
  const oneHourCourse = await createCourse("CSEN 109", 1, both(3), {
    offeringSeason: ["Spring"],
  });
  const currentCourses = await Promise.all(
    [8, 8, 8, 9, 6].map((creditHours, index) =>
      createCourse(`CSEN ${103 + index}`, creditHours, both(3), {
        offeringSeason: ["Spring"],
      })
    )
  );
  await AcademicRecord.create({
    student: student._id,
    course: currentCourses[0]._id,
    courseCode: currentCourses[0].code,
    academicYear: "2025/2026",
    season: "Winter",
    status: "failed",
    grade: "F",
    gradePoints: 5,
    creditHours: currentCourses[0].creditHours,
  });
  await CourseOffering.create({ course: currentCourses[0]._id, term: term._id, published: true });

  await assert.rejects(
    createExtraHoursRequest({
      studentId: student._id,
      advisorId: advisor._id,
      items: [{ courseCode: springCourse.code, hours: 1 }],
    }),
    (error) => error.code === "DRAFT_REQUIRED"
  );

  const emptySchedule = await StudentSchedule.create({
    student: student._id,
    term: term._id,
    studentType: "advising",
    status: "Draft",
    courses: [],
  });
  await assert.rejects(
    createExtraHoursRequest({
      studentId: student._id,
      advisorId: advisor._id,
      items: [{ courseCode: springCourse.code, hours: 1 }],
    }),
    (error) => error.code === "DRAFT_HAS_NO_COURSES"
  );

  await StudentSchedule.deleteOne({ _id: emptySchedule._id });
  const schedule = await StudentSchedule.create({
    student: student._id,
    term: term._id,
    studentType: "advising",
    status: "Draft",
    courses: currentCourses.slice(0, 4).map((course) => course._id),
  });

  const history = await getStudentAcademicHistory(student._id);
  assert.equal(history.currentTerm.season, "Spring");
  assert.equal(history.extraHoursAllowance.standardAllowance, 34);
  assert.equal(history.extraHoursAllowance.maximumTotalHours, 37);
  assert.equal(history.extraHoursAllowance.currentHours, 33);
  assert.equal(history.extraHoursAllowance.remainingHours, 4);
  assert.ok(history.remaining.find((course) => course.code === springCourse.code).offeringSeason.includes("Spring"));
  assert.ok(!history.remaining.find((course) => course.code === winterCourse.code).offeringSeason.includes("Spring"));
  assert.equal(history.remaining.find((course) => course.code === evenSemesterCourse.code).recommendedSemester, 2);

  await assert.rejects(
    createExtraHoursRequest({
      studentId: student._id,
      advisorId: advisor._id,
      items: [{ courseCode: evenSemesterCourse.code, hours: 1 }],
    }),
    (error) => error.code === "COURSE_NOT_IN_CURRENT_SEMESTER_PARITY"
  );
  assert.equal(await ExtraHoursRequest.countDocuments({ student: student._id }), 0);

  const allowedBeforeMandatorySelection = await createExtraHoursRequest({
    studentId: student._id,
    advisorId: advisor._id,
    items: [{ courseCode: springCourse.code, hours: 1 }],
  });
  assert.equal(allowedBeforeMandatorySelection.request.items[0].courseCode, springCourse.code);
  await ExtraHoursRequest.deleteMany({ student: student._id });

  await StudentSchedule.updateOne(
    { _id: schedule._id },
    { mandatoryCourses: [currentCourses[0]._id], mandatorySelectedAt: new Date() }
  );

  await assert.rejects(
    createExtraHoursRequest({
      studentId: student._id,
      advisorId: advisor._id,
      items: [{ courseCode: winterCourse.code, hours: 1 }],
    }),
    (error) => error.code === "COURSE_NOT_OFFERED_THIS_SEASON"
  );
  assert.equal(await ExtraHoursRequest.countDocuments({ student: student._id }), 0);

  await assert.rejects(
    createExtraHoursRequest({
      studentId: student._id,
      advisorId: advisor._id,
      items: [
        { courseCode: springCourse.code, hours: 4 },
        { courseCode: oneHourCourse.code, hours: 1 },
      ],
    }),
    (error) => error.code === "OVER_EXTRA_ALLOWANCE"
  );
  assert.equal(await ExtraHoursRequest.countDocuments({ student: student._id }), 0);

  const { request } = await createExtraHoursRequest({
    studentId: student._id,
    advisorId: advisor._id,
    items: [{ courseCode: springCourse.code, hours: 4 }],
  });
  assert.equal(request.items[0].courseCode, springCourse.code);
  assert.equal(request.eligibility.standardAllowance, 34);
  assert.equal(request.eligibility.maxExtraHours, 3);
  assert.equal(request.eligibility.totalHoursAfter, 37);
});