import { after, before, beforeEach, describe, test } from "node:test";
import assert from "node:assert/strict";
import mongoose from "mongoose";
import { MongoMemoryServer } from "mongodb-memory-server";

import AcademicRecord from "../models/AcademicRecord.js";
import AcademicTerm from "../models/AcademicTerm.js";
import Course from "../models/Course.js";
import ExitExamRequest from "../models/ExitExamRequest.js";
import GraduationPlan from "../models/GraduationPlan.js";
import Notification from "../models/Notification.js";
import MandatoryRemovalRequest from "../models/MandatoryRemovalRequest.js";
import User from "../models/User.js";
import {
  ExitExamError,
  decideExitExamRequest,
  getExitExamContext,
  listExitExamRequests,
  listMyExitExamRequests,
  requestExitExam,
} from "../services/exitExamService.js";
import { createGraduationPlan, submitGraduationPlan } from "../services/graduationPlanService.js";

// Member 7 - Requirements 108, 109, 115 (exit exams) and their effect on graduation plans

const DAY = 24 * 60 * 60 * 1000;
const NOW = new Date();
const at = (days) => new Date(NOW.getTime() + days * DAY);
const REASON = "MATH 201 is only offered in Winter and no valid placement remains.";

let mongo;
let fx;

async function expectError(promise, code) {
  await assert.rejects(promise, (error) => {
    assert.ok(error instanceof ExitExamError, `expected ExitExamError, got ${error}`);
    assert.equal(error.code, code);
    return true;
  });
}

function term(academicYear, season, startDays) {
  return {
    academicYear,
    season,
    termStart: at(startDays),
    termEnd: at(startDays + 80),
    teachingStart: at(startDays + 2),
    teachingEnd: at(startDays + 70),
    advisingDeadline: at(startDays + 10),
    swapDeadline: at(startDays + 10),
  };
}

async function createFixtures() {
  const [, spring] = await AcademicTerm.create([term("2026/2027", "Winter", -10), term("2026/2027", "Spring", 90)]);

  const course = (code, semester, offeringSeason) => ({
    code,
    name: `${code} name`,
    creditHours: 4,
    courseType: "core",
    major: "CS",
    curriculum: [{ major: "CS", semester }],
    prerequisites: [],
    offeringSeason,
  });

  const [programming, maths, physics] = await Course.create([
    course("CSEN 201", 2, ["Winter", "Spring"]),
    course("MATH 201", 2, ["Winter"]),
    course("PHYS 201", 2, ["Winter", "Spring"]),
  ]);

  const staff = (fullName, email, role) => ({ fullName, email, password: "not-used", role, inAdvisingSystem: role === "advisor" });
  const [advisor, otherAdvisor, coordinator] = await User.create([
    staff("Dina Samir", "dina.samir@guc.edu.eg", "advisor"),
    staff("Sara Ahmed", "sara.ahmed@guc.edu.eg", "advisor"),
    staff("Project Coordinator", "coordinator@guc.edu.eg", "coordinator"),
  ]);

  const student = (studentId, fullName) => ({
    fullName,
    email: `${studentId.replace("-", "")}@student.guc.edu.eg`,
    password: "not-used",
    role: "student",
    studentType: "advising",
    studentId,
    major: "CS",
    currentSemester: 3,
    assignedAdvisor: advisor._id,
  });

  const [oneFailed, twoFailed] = await User.create([student("64-12349", "Youssef Samir"), student("64-12350", "Salma Adel")]);

  const failedRecord = (who, c) => ({
    student: who._id,
    course: c._id,
    courseCode: c.code,
    academicYear: "2025/2026",
    season: "Spring",
    status: "failed",
    grade: "F",
    gradePoints: 5,
    creditHours: 4,
  });

  // Youssef has passed all 4 electives, so his plan needs no elective slots
  const electives = await Course.create(
    [1, 2, 3, 4].map((n) => ({ ...course(`ELEC 00${n}`, 9, ["Winter", "Spring"]), courseType: "elective" }))
  );

  // Youssef failed only MATH 201; Salma failed MATH 201 and PHYS 201
  await AcademicRecord.create([
    failedRecord(oneFailed, maths),
    failedRecord(twoFailed, maths),
    failedRecord(twoFailed, physics),
    { ...failedRecord(oneFailed, physics), status: "passed", grade: "B", gradePoints: 2.3 },
    ...electives.map((c) => ({ ...failedRecord(oneFailed, c), status: "passed", grade: "B", gradePoints: 2.3 })),
  ]);

  return { spring, courses: { programming, maths, physics }, advisor, otherAdvisor, coordinator, oneFailed, twoFailed };
}

const request = () =>
  requestExitExam(fx.advisor, { studentId: String(fx.oneFailed._id), courseCode: "MATH 201", reason: REASON }, NOW);

describe("Exit exams (Reqs 108, 109, 115)", { concurrency: false }, () => {
  before(async () => {
    mongo = await MongoMemoryServer.create();
    await mongoose.connect(mongo.getUri());
  });

  after(async () => {
    await mongoose.disconnect();
    await mongo?.stop();
  });

  beforeEach(async () => {
    await mongoose.connection.db.dropDatabase();
    await ExitExamRequest.createIndexes();
    await GraduationPlan.createIndexes();
    fx = await createFixtures();
  });

  test("Req 108: the context shows the single failed course for the assigned advisor", async () => {
    const context = await getExitExamContext(fx.advisor, String(fx.oneFailed._id));
    assert.equal(context.canRequest, true);
    assert.equal(context.eligibleCourse.code, "MATH 201");

    const other = await getExitExamContext(fx.otherAdvisor, String(fx.oneFailed._id));
    assert.equal(other.canRequest, false);
  });

  test("Req 108: only the assigned advisor, with a reason, for exactly one failed course", async () => {
    await expectError(
      requestExitExam(fx.otherAdvisor, { studentId: String(fx.oneFailed._id), courseCode: "MATH 201", reason: REASON }, NOW),
      "NOT_ASSIGNED_ADVISOR"
    );
    await expectError(
      requestExitExam(fx.advisor, { studentId: String(fx.oneFailed._id), courseCode: "MATH 201", reason: " " }, NOW),
      "REASON_REQUIRED"
    );
    await expectError(
      requestExitExam(fx.advisor, { studentId: String(fx.oneFailed._id), courseCode: "CSEN 201", reason: REASON }, NOW),
      "WRONG_COURSE"
    );
    await expectError(
      requestExitExam(fx.advisor, { studentId: String(fx.twoFailed._id), courseCode: "MATH 201", reason: REASON }, NOW),
      "NOT_EXACTLY_ONE_FAILED_COURSE"
    );
  });

  test("Req 108: one pending or approved request per student", async () => {
    const created = await request();
    assert.equal(created.status, "Pending");
    assert.equal(created.course.code, "MATH 201");
    const coordinatorNotification = await Notification.findOne({
      recipient: fx.coordinator._id,
      type: "exitExamSubmitted",
    }).lean();
    assert.ok(coordinatorNotification);

    await expectError(request(), "REQUEST_EXISTS");
  });

  test("Req 109: the coordinator's note is required and a request is decided only once", async () => {
    const created = await request();

    await expectError(decideExitExamRequest(fx.coordinator, created.id, { decision: "approve", note: "" }, NOW), "NOTE_REQUIRED");

    const approved = await decideExitExamRequest(fx.coordinator, created.id, { decision: "approve", note: "Approved." }, NOW);
    assert.equal(approved.status, "Approved");
    const notification = await Notification.findOne({ recipient: fx.oneFailed._id }).lean();
    assert.equal(notification.type, "exitExamApproved");
    assert.match(notification.message, /Approved\./);

    await expectError(
      decideExitExamRequest(fx.coordinator, created.id, { decision: "reject", note: "No" }, NOW),
      "REQUEST_NOT_PENDING"
    );
  });

  test("Req 109: list with status filter and search", async () => {
    await request();

    assert.equal((await listExitExamRequests()).length, 1);
    assert.equal((await listExitExamRequests({ status: "Pending" })).length, 1);
    assert.equal((await listExitExamRequests({ status: "Approved" })).length, 0);
    assert.equal((await listExitExamRequests({ q: "64-12349" })).length, 1);
    assert.equal((await listExitExamRequests({ q: "dina" })).length, 1);
    assert.equal((await listExitExamRequests({ q: "MATH 201" })).length, 1);
    assert.equal((await listExitExamRequests({ q: "salma" })).length, 0);
  });

  test("Reqs 103, 107, 109: an approved exit exam lets the plan be submitted without that course", async () => {
    const created = await request();
    await decideExitExamRequest(fx.coordinator, created.id, { decision: "approve", note: "Approved." }, NOW);

    const plan = await createGraduationPlan(
      fx.advisor,
      { studentId: String(fx.oneFailed._id), assignments: [{ courseCode: "CSEN 201", termId: String(fx.spring._id) }] },
      NOW
    );

    assert.equal(plan.validation.exitExamCourseCode, "MATH 201");
    assert.deepEqual(plan.validation.unassigned, []);
    assert.equal((await submitGraduationPlan(fx.advisor, plan.id, NOW)).status, "Submitted");
  });

  test("Req 109: after a rejection the course must be placed, and a new request may be made", async () => {
    const created = await request();
    await decideExitExamRequest(fx.coordinator, created.id, { decision: "reject", note: "It can be taken next Winter." }, NOW);

    const plan = await createGraduationPlan(
      fx.advisor,
      { studentId: String(fx.oneFailed._id), assignments: [{ courseCode: "CSEN 201", termId: String(fx.spring._id) }] },
      NOW
    );
    assert.deepEqual(plan.validation.unassigned, ["MATH 201"]);

    const again = await request();
    assert.equal(again.status, "Pending");
  });

  // An approved mandatory-course removal (Reqs 64-69) changes what is mandatory, not whether the course was failed
  const approveRemoval = (who, courseCode) =>
    MandatoryRemovalRequest.create({
      student: who._id,
      advisor: fx.advisor._id,
      courseCode,
      reasonType: "deferral_restricted_pair",
      reason: "Deferred to avoid a restricted pair.",
      status: "approved",
      decidedBy: fx.coordinator._id,
      decidedAt: NOW,
    });

  test("Req 108: a removed failed course still counts, so two failed courses stay ineligible", async () => {
    await approveRemoval(fx.twoFailed, "PHYS 201");

    const context = await getExitExamContext(fx.advisor, String(fx.twoFailed._id));
    assert.equal(context.canRequest, false);
    assert.deepEqual(context.failedCourses.map((c) => c.code), ["MATH 201", "PHYS 201"]);

    await expectError(
      requestExitExam(fx.advisor, { studentId: String(fx.twoFailed._id), courseCode: "MATH 201", reason: REASON }, NOW),
      "NOT_EXACTLY_ONE_FAILED_COURSE"
    );
  });

  test("Req 108: a single failed course that was removed can still get an exit exam", async () => {
    await approveRemoval(fx.oneFailed, "MATH 201");

    const context = await getExitExamContext(fx.advisor, String(fx.oneFailed._id));
    assert.equal(context.canRequest, true);
    assert.equal(context.eligibleCourse.code, "MATH 201");
    assert.equal(context.eligibleCourse.lastGrade, "F");
    assert.equal(context.eligibleCourse.lastSession, "Spring 2025/2026");

    assert.equal((await request()).status, "Pending");
  });

  test("Req 115: the student sees the status and the coordinator's response", async () => {
    const created = await request();
    assert.equal((await listMyExitExamRequests(fx.oneFailed))[0].status, "Pending");

    await decideExitExamRequest(fx.coordinator, created.id, { decision: "approve", note: "Good luck in the exam." }, NOW);

    const [mine] = await listMyExitExamRequests(fx.oneFailed);
    assert.equal(mine.status, "Approved");
    assert.equal(mine.responseNote, "Good luck in the exam.");
    assert.equal(mine.student, undefined);
    assert.equal((await listMyExitExamRequests(fx.twoFailed)).length, 0);
  });
});
