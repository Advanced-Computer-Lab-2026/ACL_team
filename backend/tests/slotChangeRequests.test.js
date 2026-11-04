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

describe("advising student requests a slot change (Req 40)", { concurrency: false }, () => {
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
    const headers = { ...(as ? { "x-test-user": as } : {}), ...(body ? { "Content-Type": "application/json" } : {}) };
    const response = await fetch(`${baseUrl}/api/slot-change-requests${path}`, {
      method,
      headers,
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
    studentId: `64-8${String(n).padStart(4, "0")}`,
    major: "CS",
    currentSemester: 5,
    studyGroup: "5th semester",
    ...extra,
  });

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
    const slot = (type, groupNumber, day, startTime, endTime, room, extra = {}) =>
      Slot.create({
        offering: offering._id,
        course: course._id,
        term: term._id,
        type,
        groupNumber,
        day,
        startTime,
        endTime,
        room,
        maxCapacity: 30,
        assignedCount: 10,
        ...extra,
      });
    const lecture = await slot("Lecture", 1, "Saturday", "08:15", "09:45", "H1");
    const tutorial = await slot("Tutorial", 1, "Sunday", "10:00", "11:30", "C3.101", { lectureGroup: 1 });
    const otherTutorial = await slot("Tutorial", 2, "Monday", "10:00", "11:30", "C3.102", { lectureGroup: 1 });

    const [advisor] = await User.create([
      { fullName: "Dina Samir", email: "dina@guc.edu.eg", password: "x", role: "advisor", inAdvisingSystem: true },
    ]);

    const students = await User.create([
      advising(1, { assignedAdvisor: advisor._id }), // ready for review
      advising(2), // draft
      advising(3), // processed
      advising(4), // no schedule
      { ...advising(5), studentType: "normal", email: "normal5@student.guc.edu.eg" },
    ]);

    const give = (student, status, slots = []) =>
      StudentSchedule.create({
        student: student._id,
        term: term._id,
        studentType: "advising",
        status,
        courses: [course._id],
        slots,
      });

    const ready = await give(students[0], "Ready for Student Review", [lecture._id, tutorial._id]);
    await give(students[1], "Draft", [lecture._id]);
    await give(students[2], "Processed", [lecture._id]);

    f = { term, course, lecture, tutorial, otherTutorial, advisor, students, ready };

    server = buildApp().listen(0);
    await new Promise((resolve) => server.once("listening", resolve));
    baseUrl = `http://127.0.0.1:${server.address().port}`;
  });

  after(async () => {
    server?.close();
    await mongoose.disconnect();
    await mongo?.stop();
  });

  const ME = "advising1@student.guc.edu.eg";

  test("only advising students may use it", async () => {
    assert.equal((await call("GET", "/options")).status, 401);
    assert.equal((await call("GET", "/options", { as: "normal5@student.guc.edu.eg" })).status, 403);
    assert.equal((await call("GET", "/options", { as: "dina@guc.edu.eg" })).status, 403);
    assert.equal((await call("POST", "", { as: "dina@guc.edu.eg", body: { slotId: String(f.lecture._id) } })).status, 403);
  });

  test("the page is open and lists the assigned slots while the schedule is Ready for Student Review", async () => {
    const { status, body } = await call("GET", "/options", { as: ME });

    assert.equal(status, 200);
    assert.equal(body.eligible, true);
    assert.equal(body.reason, null);
    assert.equal(body.status, "Ready for Student Review");
    assert.equal(body.term.label, "Winter 2026/2027");
    assert.equal(body.slots.length, 2);
    assert.deepEqual(body.slots.map((s) => s.type).sort(), ["Lecture", "Tutorial"]);
    assert.ok(body.slots.every((s) => s.pendingRequest === null && s.course.code === "CSEN 501"));
  });

  test("a request needs a slot", async () => {
    assert.equal((await call("POST", "", { as: ME, body: {} })).status, 400);
    const { status, body } = await call("POST", "", { as: ME, body: { slotId: "not-an-id" } });

    assert.equal(status, 400);
    assert.equal(body.code, "SLOT_REQUIRED");
  });

  test("the slot must belong to the student's own schedule", async () => {
    const { status, body } = await call("POST", "", { as: ME, body: { slotId: String(f.otherTutorial._id) } });

    assert.equal(status, 400);
    assert.equal(body.code, "SLOT_NOT_IN_SCHEDULE");
  });

  test("the preference note is limited to 500 characters", async () => {
    const { status, body } = await call("POST", "", {
      as: ME,
      body: { slotId: String(f.tutorial._id), note: "x".repeat(501) },
    });

    assert.equal(status, 400);
    assert.equal(body.code, "NOTE_TOO_LONG");
  });

  test("sends a request with the course, component and current slot, and an optional note", async () => {
    const { status, body } = await call("POST", "", {
      as: ME,
      body: { slotId: String(f.tutorial._id), note: "  I would prefer tutorial 2 or a Monday slot  " },
    });

    assert.equal(status, 201);
    assert.equal(body.request.status, "Pending");
    assert.equal(body.request.note, "I would prefer tutorial 2 or a Monday slot");
    assert.equal(body.request.course.code, "CSEN 501");
    assert.equal(body.request.slotType, "Tutorial");
    assert.equal(body.request.currentSlot.day, "Sunday");

    const saved = await SlotChangeRequest.findById(body.request.id).lean();
    assert.equal(String(saved.student), String(f.students[0]._id));
    assert.equal(String(saved.advisor), String(f.advisor._id));
    assert.equal(String(saved.currentSlot), String(f.tutorial._id));
  });

  test("the schedule shows the open request: status and blocking step", async () => {
    const schedule = await StudentSchedule.findById(f.ready._id).lean();

    assert.equal(schedule.status, "Change Request Pending");
    assert.equal(schedule.blockingStep, "Advisor to resolve the slot-change request");

    const { body } = await call("GET", "/options", { as: ME });
    const tutorial = body.slots.find((s) => s.type === "Tutorial");

    assert.ok(tutorial.pendingRequest);
    assert.equal(body.eligible, true); // another slot can still be requested
  });

  test("the student cannot change the slot directly: nothing moves", async () => {
    const schedule = await StudentSchedule.findById(f.ready._id).lean();
    const tutorial = await Slot.findById(f.tutorial._id).lean();
    const other = await Slot.findById(f.otherTutorial._id).lean();

    assert.deepEqual(schedule.slots.map(String).sort(), [String(f.lecture._id), String(f.tutorial._id)].sort());
    assert.equal(tutorial.assignedCount, 10);
    assert.equal(other.assignedCount, 10);
  });

  test("a second open request for the same slot is refused", async () => {
    const { status, body } = await call("POST", "", { as: ME, body: { slotId: String(f.tutorial._id) } });

    assert.equal(status, 409);
    assert.equal(body.code, "REQUEST_ALREADY_PENDING");
  });

  test("a different slot can be requested while one request is open, with no note", async () => {
    const { status, body } = await call("POST", "", { as: ME, body: { slotId: String(f.lecture._id) } });

    assert.equal(status, 201);
    assert.equal(body.request.note, "");
    assert.equal(await SlotChangeRequest.countDocuments({ student: f.students[0]._id, status: "Pending" }), 2);
  });

  test("it is closed while the schedule is still a draft or already processed", async () => {
    const draft = await call("POST", "", { as: "advising2@student.guc.edu.eg", body: { slotId: String(f.lecture._id) } });
    assert.equal(draft.status, 409);
    assert.equal(draft.body.code, "SLOT_CHANGE_CLOSED");
    assert.match(draft.body.message, /still preparing/);

    const processed = await call("POST", "", { as: "advising3@student.guc.edu.eg", body: { slotId: String(f.lecture._id) } });
    assert.equal(processed.status, 409);
    assert.match(processed.body.message, /already been processed/);

    const view = await call("GET", "/options", { as: "advising3@student.guc.edu.eg" });
    assert.equal(view.body.eligible, false);
    assert.equal(view.body.slots.length, 1); // the schedule is still visible, just not changeable
  });

  test("a student without a schedule is told so", async () => {
    const { status, body } = await call("GET", "/options", { as: "advising4@student.guc.edu.eg" });

    assert.equal(status, 200);
    assert.equal(body.eligible, false);
    assert.match(body.reason, /do not have a schedule/);
    assert.deepEqual(body.slots, []);
  });

  test("it closes after the advising deadline", async () => {
    await StudentSchedule.updateOne({ _id: f.ready._id }, { status: "Ready for Student Review" });
    await AcademicTerm.updateOne({ _id: f.term._id }, { advisingDeadline: new Date(Date.now() - DAY) });

    const options = await call("GET", "/options", { as: ME });
    assert.equal(options.body.eligible, false);
    assert.match(options.body.reason, /advising deadline/);

    const { status, body } = await call("POST", "", { as: ME, body: { slotId: String(f.otherTutorial._id) } });
    assert.equal(status, 409);
    assert.equal(body.code, "SLOT_CHANGE_CLOSED");
  });
});
