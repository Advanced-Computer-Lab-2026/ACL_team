import { after, before, describe, test } from "node:test";
import assert from "node:assert/strict";
import express from "express";
import mongoose from "mongoose";
import { MongoMemoryServer } from "mongodb-memory-server";

import AcademicTerm from "../models/AcademicTerm.js";
import Course from "../models/Course.js";
import CourseOffering from "../models/CourseOffering.js";
import SlotChangeRequest from "../models/SlotChangeRequest.js";
import Slot from "../models/Slot.js";
import StudentSchedule from "../models/StudentSchedule.js";
import User from "../models/User.js";
import slotChangeRequestRoutes from "../routes/slotChangeRequestRoutes.js";

const DAY = 24 * 60 * 60 * 1000;

describe("my slot-change requests: view and withdraw (Reqs 41, 42)", { concurrency: false }, () => {
  let mongo;
  let server;
  let baseUrl;
  let f;

  function buildApp() {
    const app = express();
    app.use(express.json());
    app.use(async (req, res, next) => {
      const email = req.get("x-test-user");
      if (email) req.user = await User.findOne({ email }).lean();
      next();
    });
    app.use("/api/slot-change-requests", slotChangeRequestRoutes);
    return app;
  }

  async function call(method, path, { as, body } = {}) {
    const response = await fetch(`${baseUrl}/api/slot-change-requests${path}`, {
      method,
      headers: { ...(as ? { "x-test-user": as } : {}), ...(body ? { "Content-Type": "application/json" } : {}) },
      body: body ? JSON.stringify(body) : undefined,
    });
    const text = await response.text();

    return { status: response.status, body: text ? JSON.parse(text) : null };
  }

  const advising = (n, extra = {}) => ({
    fullName: `Advising ${n}`,
    email: `advising${n}@student.guc.edu.eg`,
    password: "x",
    role: "student",
    studentType: "advising",
    studentId: `64-7${String(n).padStart(4, "0")}`,
    major: "CS",
    currentSemester: 5,
    studyGroup: "5th semester",
    ...extra,
  });

  const ME = "advising1@student.guc.edu.eg";

  before(async () => {
    mongo = await MongoMemoryServer.create();
    await mongoose.connect(mongo.getUri());

    const start = new Date(Date.now() - 10 * DAY);
    const at = (n) => new Date(start.getTime() + n * DAY);
    const term = await AcademicTerm.create({
      academicYear: "2026/2027",
      season: "Winter",
      termStart: start,
      termEnd: at(120),
      teachingStart: at(7),
      teachingEnd: at(110),
      advisingDeadline: at(20),
      swapDeadline: at(5),
    });

    const course = await Course.create({
      code: "CSEN 501",
      name: "Databases",
      creditHours: 6,
      curriculum: [{ major: "CS", semester: 5 }],
      offeringSeason: ["Winter"],
      lectureHours: 2,
      tutorialHours: 2,
    });
    const offering = await CourseOffering.create({
      course: course._id,
      term: term._id,
      instructors: ["Dr. Salma"],
      eligibleGroups: [{ major: "CS", semester: 5 }],
      published: true,
    });
    const slot = (type, groupNumber, day, startTime, endTime, room) =>
      Slot.create({ offering: offering._id, course: course._id, term: term._id, type, groupNumber, day, startTime, endTime, room, maxCapacity: 30 });
    const lecture = await slot("Lecture", 1, "Saturday", "08:15", "09:45", "H1");
    const tutorial = await slot("Tutorial", 1, "Sunday", "10:00", "11:30", "C3.101");
    const lab = await slot("Lab", 1, "Monday", "13:45", "15:15", "L2");
    const newTutorial = await slot("Tutorial", 2, "Monday", "10:00", "11:30", "C3.102");

    const [advisor] = await User.create([
      { fullName: "Dina Samir", email: "dina@guc.edu.eg", password: "x", role: "advisor", inAdvisingSystem: true },
    ]);
    const students = await User.create([advising(1, { assignedAdvisor: advisor._id }), advising(2), { ...advising(3), studentType: "normal", email: "normal3@student.guc.edu.eg" }]);

    const schedule = await StudentSchedule.create({
      student: students[0]._id,
      term: term._id,
      studentType: "advising",
      status: "Change Request Pending",
      courses: [course._id],
      slots: [lecture._id, tutorial._id, lab._id],
    });
    const otherSchedule = await StudentSchedule.create({
      student: students[1]._id,
      term: term._id,
      studentType: "advising",
      status: "Change Request Pending",
      courses: [course._id],
      slots: [lecture._id],
    });

    const base = { student: students[0]._id, advisor: advisor._id, term: term._id, schedule: schedule._id, course: course._id };
    const day = (n) => new Date(Date.now() - n * DAY);

    // Oldest first here; the list must come back newest first
    const approved = await SlotChangeRequest.create({
      ...base, slotType: "Tutorial", currentSlot: tutorial._id, note: "Prefer Monday", submittedAt: day(5),
      status: "Approved", resolvedAt: day(4), resolvedBy: advisor._id, responseNote: "Moved to tutorial 2", replacementSlot: newTutorial._id,
    });
    const rejected = await SlotChangeRequest.create({
      ...base, slotType: "Lab", currentSlot: lab._id, note: "", submittedAt: day(3),
      status: "Rejected", resolvedAt: day(2), resolvedBy: advisor._id, responseNote: "The lab group is full",
    });
    const withdrawn = await SlotChangeRequest.create({
      ...base, slotType: "Lecture", currentSlot: lecture._id, submittedAt: day(2), status: "Withdrawn", resolvedAt: day(1), resolvedBy: students[0]._id,
    });
    const pending = await SlotChangeRequest.create({
      ...base, slotType: "Tutorial", currentSlot: tutorial._id, note: "Any Sunday slot", submittedAt: day(1),
    });
    const strangers = await SlotChangeRequest.create({
      student: students[1]._id, term: term._id, schedule: otherSchedule._id, course: course._id,
      slotType: "Lecture", currentSlot: lecture._id, note: "not mine",
    });

    f = { term, advisor, students, schedule, otherSchedule, lecture, tutorial, lab, newTutorial, approved, rejected, withdrawn, pending, strangers };

    server = buildApp().listen(0);
    await new Promise((resolve) => server.once("listening", resolve));
    baseUrl = `http://127.0.0.1:${server.address().port}`;
  });

  after(async () => {
    server?.close();
    await mongoose.disconnect();
    await mongo?.stop();
  });

  test("only advising students may see or withdraw requests", async () => {
    assert.equal((await call("GET", "/mine")).status, 401);
    assert.equal((await call("GET", "/mine", { as: "normal3@student.guc.edu.eg" })).status, 403);
    assert.equal((await call("GET", "/mine", { as: "dina@guc.edu.eg" })).status, 403);
    assert.equal((await call("POST", `/${f.pending._id}/withdraw`, { as: "dina@guc.edu.eg" })).status, 403);
  });

  test("lists my requests newest first and none of anybody else's", async () => {
    const { status, body } = await call("GET", "/mine", { as: ME });

    assert.equal(status, 200);
    assert.deepEqual(body.requests.map((r) => r.status), ["Pending", "Withdrawn", "Rejected", "Approved"]);
    assert.ok(body.requests.every((r) => r.note !== "not mine"));
  });

  test("each request shows its course, component and the slot it concerns", async () => {
    const { body } = await call("GET", "/mine", { as: ME });
    const pending = body.requests[0];

    assert.equal(pending.course.code, "CSEN 501");
    assert.equal(pending.slotType, "Tutorial");
    assert.equal(pending.currentSlot.day, "Sunday");
    assert.equal(pending.currentSlot.room, "C3.101");
    assert.equal(pending.note, "Any Sunday slot");
    assert.equal(pending.response, null);
  });

  test("an approved request names the replacement slot and who answered", async () => {
    const { body } = await call("GET", "/mine", { as: ME });
    const approved = body.requests.find((r) => r.status === "Approved");

    assert.equal(approved.response.note, "Moved to tutorial 2");
    assert.equal(approved.response.answeredBy.fullName, "Dina Samir");
    assert.equal(approved.response.replacementSlot.groupNumber, 2);
    assert.equal(approved.response.replacementSlot.day, "Monday");
  });

  test("a rejected request shows the response note and no replacement", async () => {
    const { body } = await call("GET", "/mine", { as: ME });
    const rejected = body.requests.find((r) => r.status === "Rejected");

    assert.equal(rejected.response.note, "The lab group is full");
    assert.equal(rejected.response.replacementSlot, null);
  });

  test("a withdrawn request shows when it was withdrawn", async () => {
    const { body } = await call("GET", "/mine", { as: ME });
    const withdrawn = body.requests.find((r) => r.status === "Withdrawn");

    assert.ok(withdrawn.withdrawnAt);
    assert.equal(withdrawn.response, null);
  });

  test("only a pending request can be withdrawn, and the others stay as they are", async () => {
    for (const request of [f.approved, f.rejected, f.withdrawn]) {
      const { status, body } = await call("POST", `/${request._id}/withdraw`, { as: ME });

      assert.equal(status, 409);
      assert.equal(body.code, "REQUEST_NOT_PENDING");
      assert.match(body.message, new RegExp(`already ${request.status.toLowerCase()}`));
      assert.equal((await SlotChangeRequest.findById(request._id)).status, request.status);
    }
  });

  test("somebody else's request, or one that does not exist, cannot be withdrawn", async () => {
    assert.equal((await call("POST", `/${f.strangers._id}/withdraw`, { as: ME })).status, 404);
    assert.equal((await call("POST", `/${new mongoose.Types.ObjectId()}/withdraw`, { as: ME })).status, 404);
    assert.equal((await call("POST", "/not-an-id/withdraw", { as: ME })).status, 404);
    assert.equal((await SlotChangeRequest.findById(f.strangers._id)).status, "Pending");
  });

  test("withdrawing the only open request puts the schedule back to Ready for Student Review", async () => {
    const { status, body } = await call("POST", `/${f.pending._id}/withdraw`, { as: ME });

    assert.equal(status, 200);
    assert.equal(body.request.status, "Withdrawn");

    const saved = await SlotChangeRequest.findById(f.pending._id).lean();
    assert.equal(saved.status, "Withdrawn");
    assert.ok(saved.resolvedAt);
    assert.equal(String(saved.resolvedBy), String(f.students[0]._id));

    const schedule = await StudentSchedule.findById(f.schedule._id).lean();
    assert.equal(schedule.status, "Ready for Student Review");
    assert.equal(schedule.blockingStep, "Student to review the schedule");
  });

  test("it cannot be withdrawn twice", async () => {
    const { status, body } = await call("POST", `/${f.pending._id}/withdraw`, { as: ME });

    assert.equal(status, 409);
    assert.match(body.message, /already withdrawn/);
  });

  test("while another request is still open, the schedule keeps showing a pending change", async () => {
    await StudentSchedule.updateOne({ _id: f.schedule._id }, { status: "Change Request Pending" });
    const first = await SlotChangeRequest.create({
      student: f.students[0]._id, term: f.term._id, schedule: f.schedule._id, course: f.pending.course,
      slotType: "Lecture", currentSlot: f.lecture._id,
    });
    const second = await SlotChangeRequest.create({
      student: f.students[0]._id, term: f.term._id, schedule: f.schedule._id, course: f.pending.course,
      slotType: "Lab", currentSlot: f.lab._id,
    });

    await call("POST", `/${first._id}/withdraw`, { as: ME });
    assert.equal((await StudentSchedule.findById(f.schedule._id)).status, "Change Request Pending");

    await call("POST", `/${second._id}/withdraw`, { as: ME });
    assert.equal((await StudentSchedule.findById(f.schedule._id)).status, "Ready for Student Review");
  });

  test("after withdrawing, the same slot can be requested again", async () => {
    const { status } = await call("POST", "", { as: ME, body: { slotId: String(f.tutorial._id), note: "Second try" } });

    assert.equal(status, 201);
  });
});
