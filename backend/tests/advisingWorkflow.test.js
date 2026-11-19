import { after, before, describe, test } from "node:test";
import assert from "node:assert/strict";
import express from "express";
import mongoose from "mongoose";
import { MongoMemoryServer } from "mongodb-memory-server";

import AcademicTerm from "../models/AcademicTerm.js";
import Course from "../models/Course.js";
import CourseOffering from "../models/CourseOffering.js";
import Notification from "../models/Notification.js";
import ScheduleActivity from "../models/ScheduleActivity.js";
import ScheduleHistory from "../models/ScheduleHistory.js";
import SlotChangeRequest from "../models/SlotChangeRequest.js";
import Slot from "../models/Slot.js";
import StudentSchedule from "../models/StudentSchedule.js";
import User from "../models/User.js";
import advisingScheduleRoutes from "../routes/advisingScheduleRoutes.js";

const DAY = 24 * 60 * 60 * 1000;

describe("ready for review, process and reopen an advising schedule (Reqs 80-82)", { concurrency: false }, () => {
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
    app.use("/api/advising-schedules", advisingScheduleRoutes);
    return app;
  }

  const DINA = "dina@guc.edu.eg";
  const KARIM = "karim@guc.edu.eg";
  const COORD = "coordinator@guc.edu.eg";

  async function call(method, path, { as = DINA, body } = {}) {
    const response = await fetch(`${baseUrl}/api/advising-schedules${path}`, {
      method,
      headers: { ...(as ? { "x-test-user": as } : {}), ...(body ? { "Content-Type": "application/json" } : {}) },
      body: body ? JSON.stringify(body) : undefined,
    });
    const text = await response.text();

    return { status: response.status, body: text ? JSON.parse(text) : null };
  }

  const advising = (n, extra = {}) => ({
    fullName: `Student ${n}`,
    email: `s${n}@student.guc.edu.eg`,
    password: "x",
    role: "student",
    studentType: "advising",
    studentId: `64-4${String(n).padStart(4, "0")}`,
    major: "CS",
    currentSemester: 5,
    studyGroup: "5th semester",
    ...extra,
  });

  const S = (n) => `64-4000${n}`;
  const schedule = (n) => StudentSchedule.findOne({ student: f.students[n - 1]._id });
  const url = (n, tail) => `/students/${S(n)}/${tail}`;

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

    const mk = (code, name, hours) =>
      Course.create({ code, name, creditHours: 6, curriculum: [{ major: "CS", semester: 5 }], offeringSeason: ["Winter"], ...hours });
    const csen = await mk("CSEN 501", "Databases", { lectureHours: 2, tutorialHours: 2 });
    const math = await mk("MATH 501", "Discrete Math", { lectureHours: 2 });

    const offer = (course) =>
      CourseOffering.create({ course: course._id, term: term._id, instructors: ["Dr. A"], eligibleGroups: [{ major: "CS", semester: 5 }], published: true });
    const [csenO, mathO] = [await offer(csen), await offer(math)];

    const slot = (offering, course, type, groupNumber, day, startTime, endTime, room) =>
      Slot.create({ offering: offering._id, course: course._id, term: term._id, type, groupNumber, day, startTime, endTime, room, maxCapacity: 30, assignedCount: 0 });

    const s = {
      csenL: await slot(csenO, csen, "Lecture", 1, "Saturday", "08:15", "09:45", "H1"),
      csenT: await slot(csenO, csen, "Tutorial", 1, "Sunday", "10:00", "11:30", "C3.101"),
      mathL: await slot(mathO, math, "Lecture", 1, "Monday", "13:45", "15:15", "H2"),
      mathClash: await slot(mathO, math, "Lecture", 2, "Saturday", "09:00", "10:30", "H2"), // overlaps CSEN lecture
    };

    const [dina, karim] = await User.create([
      { fullName: "Dina Samir", email: DINA, password: "x", role: "advisor", inAdvisingSystem: true },
      { fullName: "Karim Adel", email: KARIM, password: "x", role: "advisor", inAdvisingSystem: true },
    ]);
    await User.create([
      { fullName: "Project Coordinator", email: COORD, password: "x", role: "coordinator" },
      { fullName: "System Administrator", email: "admin@guc.edu.eg", password: "x", role: "administrator" },
    ]);

    const students = await User.create([
      advising(1, { assignedAdvisor: dina._id }), // the main walk-through
      advising(2, { assignedAdvisor: dina._id }), // an empty draft
      advising(3, { assignedAdvisor: dina._id }), // a complete draft with an overlap
      advising(4, { assignedAdvisor: dina._id }), // statuses that block processing
      advising(5, { assignedAdvisor: karim._id }), // somebody else's student
    ]);

    const make = (student, status, slots = []) =>
      StudentSchedule.create({ student: student._id, term: term._id, studentType: "advising", status, courses: [csen._id, math._id], slots: slots.map((x) => x._id) });

    await make(students[0], "Draft", [s.csenL, s.csenT, s.mathL]); // complete and valid
    await make(students[1], "Draft", []);
    await make(students[2], "Draft", [s.csenL, s.csenT, s.mathClash]); // complete but overlapping
    await make(students[3], "Ready for Student Review", [s.csenL, s.csenT, s.mathL]);
    await make(students[4], "Draft", [s.csenL, s.csenT, s.mathL]);

    f = { term, csen, math, s, students, dina, karim };

    server = buildApp().listen(0);
    await new Promise((resolve) => server.once("listening", resolve));
    baseUrl = `http://127.0.0.1:${server.address().port}`;
  });

  after(async () => {
    server?.close();
    await mongoose.disconnect();
    await mongo?.stop();
  });

  test("only advisors and coordinators, and an advisor only for their own students", async () => {
    assert.equal((await call("GET", url(1, "workflow"), { as: null })).status, 401);
    assert.equal((await call("GET", url(1, "workflow"), { as: "s1@student.guc.edu.eg" })).status, 403);
    assert.equal((await call("GET", url(1, "workflow"), { as: "admin@guc.edu.eg" })).status, 403);
    assert.equal((await call("GET", url(5, "workflow"), { as: DINA })).status, 404);
    assert.equal((await call("POST", url(5, "ready"), { as: DINA })).status, 404);
    assert.equal((await call("POST", url(5, "process"), { as: DINA })).status, 404);
    assert.equal((await call("POST", url(5, "reopen"), { as: DINA, body: { reason: "x" } })).status, 404);
    assert.equal((await call("GET", url(5, "workflow"), { as: COORD })).status, 200);
  });

  test("an incomplete draft lists what is still missing and cannot be marked ready", async () => {
    const { body } = await call("GET", url(2, "workflow"));

    assert.equal(body.status, "Draft");
    assert.equal(body.actions.markReady.allowed, false);
    assert.deepEqual(
      body.issues.map((i) => `${i.course} ${i.type}`).sort(),
      ["CSEN 501 Lecture", "CSEN 501 Tutorial", "MATH 501 Lecture"]
    );
    assert.equal(body.actions.process.allowed, false);
    assert.equal(body.actions.reopen.allowed, false);

    const refused = await call("POST", url(2, "ready"));

    assert.equal(refused.status, 409);
    assert.equal(refused.body.code, "SCHEDULE_NOT_READY");
    assert.equal(refused.body.issues.length, 3);
    assert.equal((await schedule(2)).status, "Draft");
  });

  test("slots that overlap block it, even when every component is assigned", async () => {
    const { body } = await call("GET", url(3, "workflow"));

    assert.deepEqual(body.issues.map((i) => i.code), ["SLOT_CLASH"]);
    assert.match(body.issues[0].message, /overlaps/);

    const refused = await call("POST", url(3, "ready"));
    assert.equal(refused.status, 409);
    assert.equal(refused.body.code, "SCHEDULE_NOT_READY");
  });

  test("Req 80: a complete, valid draft is marked ready for the student's review", async () => {
    const before = await call("GET", url(1, "workflow"));
    assert.deepEqual(before.body.issues, []);
    assert.equal(before.body.actions.markReady.allowed, true);

    const { status, body } = await call("POST", url(1, "ready"));

    assert.equal(status, 200);
    assert.equal(body.status, "Ready for Student Review");

    const saved = await schedule(1);
    assert.equal(saved.status, "Ready for Student Review");
    assert.equal(saved.blockingStep, "Student to review the schedule");

    // Req 117: the advising student is told the schedule is ready for review
    const notes = await Notification.find({ recipient: f.students[0]._id, type: "advisingScheduleReadyForReview" }).lean();
    assert.equal(notes.length, 1);
  });

  test("after that the slots are read-only and it cannot be marked ready twice", async () => {
    const again = await call("POST", url(1, "ready"));

    assert.equal(again.status, 409);
    assert.match(again.body.message, /already ready/);

    const edit = await call("DELETE", `/students/${S(1)}/courses/${f.math._id}/slots/Lecture`);

    assert.equal(edit.status, 409);
    assert.equal(edit.body.code, "SCHEDULE_LOCKED");
  });

  test("Req 81: a draft cannot be processed before it is ready for review", async () => {
    const { status, body } = await call("POST", url(2, "process"));

    assert.equal(status, 409);
    assert.equal(body.code, "NOT_READY");
    assert.match(body.message, /ready for the student's review first/);
  });

  test("processing is blocked while a slot-change request is pending", async () => {
    await SlotChangeRequest.create({
      student: f.students[0]._id,
      term: f.term._id,
      schedule: (await schedule(1))._id,
      course: f.csen._id,
      slotType: "Tutorial",
      currentSlot: f.s.csenT._id,
    });
    await StudentSchedule.updateOne({ student: f.students[0]._id }, { status: "Change Request Pending" });

    const view = await call("GET", url(1, "workflow"));
    assert.equal(view.body.pendingRequests, 1);
    assert.equal(view.body.actions.process.allowed, false);

    const { status, body } = await call("POST", url(1, "process"));

    assert.equal(status, 409);
    assert.equal(body.code, "PENDING_REQUESTS");
    assert.match(body.message, /1 slot-change request is still pending/);
    assert.equal((await schedule(1)).status, "Change Request Pending");
  });

  test("a pending approval or an unmade payment choice also blocks processing", async () => {
    for (const [status, code] of [["Pending Approval", "APPROVAL_PENDING"], ["Awaiting Payment Choice", "PAYMENT_CHOICE_PENDING"]]) {
      await StudentSchedule.updateOne({ student: f.students[3]._id }, { status });

      const result = await call("POST", url(4, "process"));

      assert.equal(result.status, 409, status);
      assert.equal(result.body.code, code, status);
      assert.equal((await schedule(4)).status, status);
    }

    await StudentSchedule.updateOne({ student: f.students[3]._id }, { status: "Ready for Student Review" });
  });

  test("once the request is answered, the schedule can be processed", async () => {
    await SlotChangeRequest.updateMany({ student: f.students[0]._id }, { status: "Withdrawn" });
    await StudentSchedule.updateOne({ student: f.students[0]._id }, { status: "Ready for Student Review" });

    const { status, body } = await call("POST", url(1, "process"));

    assert.equal(status, 200);
    assert.equal(body.status, "Processed");

    const saved = await schedule(1);
    assert.equal(saved.status, "Processed");
    assert.ok(saved.processedAt);
    assert.equal(String(saved.processedBy), String(f.dina._id));
    assert.equal(saved.blockingStep, undefined);

    // Req 117: the advising student is told the schedule was processed
    assert.equal(await Notification.countDocuments({ recipient: f.students[0]._id, type: "advisingScheduleProcessed" }), 1);
  });

  test("processing is written to the schedule history", async () => {
    const activity = await ScheduleActivity.find({ student: f.students[0]._id }).lean();

    assert.equal(activity.length, 1);
    assert.equal(activity[0].action, "Processed");
    assert.equal(String(activity[0].actor), String(f.dina._id));
    assert.equal(activity[0].actorRole, "advisor");

    // The History Schedules page (Req 123-126) reads its own model, which must get the same entry
    const page = await ScheduleHistory.find({ student: f.students[0]._id }).lean();

    assert.equal(page.length, 1);
    assert.equal(page[0].action, "Processed");
    assert.equal(String(page[0].performedBy), String(f.dina._id));
  });

  test("a processed schedule cannot be processed again", async () => {
    const { status, body } = await call("POST", url(1, "process"));

    assert.equal(status, 409);
    assert.equal(body.code, "ALREADY_PROCESSED");
    assert.equal(await ScheduleActivity.countDocuments({ student: f.students[0]._id }), 1);
  });

  test("Req 82: reopening needs a reason", async () => {
    for (const body of [undefined, {}, { reason: "   " }]) {
      const result = await call("POST", url(1, "reopen"), { body });

      assert.equal(result.status, 400);
      assert.equal(result.body.code, "REASON_REQUIRED");
    }

    const tooLong = await call("POST", url(1, "reopen"), { body: { reason: "x".repeat(501) } });
    assert.equal(tooLong.body.code, "REASON_TOO_LONG");
    assert.equal((await schedule(1)).status, "Processed");
  });

  test("only a processed schedule can be reopened", async () => {
    const { status, body } = await call("POST", url(2, "reopen"), { body: { reason: "Just checking" } });

    assert.equal(status, 409);
    assert.equal(body.code, "NOT_PROCESSED");
    assert.equal((await schedule(2)).status, "Draft");
  });

  test("a processed schedule is reopened as a draft, with the reason recorded", async () => {
    const { status, body } = await call("POST", url(1, "reopen"), { body: { reason: "  The student needs a different lab  " } });

    assert.equal(status, 200);
    assert.equal(body.status, "Draft");
    assert.equal(body.version, 2);

    const saved = await schedule(1);
    assert.equal(saved.status, "Draft");
    assert.equal(saved.version, 2);
    assert.equal(saved.processedAt, undefined);
    assert.equal(saved.processedBy, undefined);
    assert.equal(saved.blockingStep, "Advisor to complete and validate the draft");

    const history = await ScheduleActivity.find({ student: f.students[0]._id, action: "Reopened" }).lean();
    assert.equal(history.length, 1);
    assert.equal(history[0].reason, "The student needs a different lab");
    assert.equal(history[0].version, 2);

    const page = await ScheduleHistory.find({ student: f.students[0]._id, action: "Reopened" }).lean();

    assert.equal(page.length, 1);
    assert.equal(page[0].reason, "The student needs a different lab");
    assert.equal(page[0].scheduleVersion, 2);

    // Req 117: the student is told it was reopened, with the reason
    const reopened = await Notification.find({ recipient: f.students[0]._id, type: "advisingScheduleReopened" }).lean();
    assert.equal(reopened.length, 1);
    assert.match(reopened[0].message, /different lab/);
  });

  test("a reopened draft can be edited again and goes through the steps once more", async () => {
    const removed = await call("DELETE", `/students/${S(1)}/courses/${f.math._id}/slots/Lecture`);
    assert.equal(removed.status, 200);

    const blocked = await call("POST", url(1, "ready"));
    assert.equal(blocked.status, 409);
    assert.equal(blocked.body.issues[0].type, "Lecture");

    const assigned = await call("POST", `/students/${S(1)}/courses/${f.math._id}/slots`, { body: { type: "Lecture", groupNumber: 1 } });
    assert.equal(assigned.status, 201);

    assert.equal((await call("POST", url(1, "ready"))).status, 200);
  });

  test("a coordinator can run the same steps, and the history names who did what", async () => {
    assert.equal((await call("POST", url(1, "process"), { as: COORD })).status, 200);

    const { body } = await call("GET", url(1, "workflow"), { as: COORD });

    assert.equal(body.status, "Processed");
    assert.equal(body.actions.reopen.allowed, true);
    assert.deepEqual(body.history.map((h) => h.action), ["Processed", "Reopened", "Processed"]);
    assert.equal(body.history[0].by.fullName, "Project Coordinator");
    assert.equal(body.history[1].by.fullName, "Dina Samir");
    assert.equal(body.history[1].reason, "The student needs a different lab");
  });
});
