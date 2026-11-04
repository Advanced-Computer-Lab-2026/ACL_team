import { after, before, describe, test } from "node:test";
import assert from "node:assert/strict";
import express from "express";
import mongoose from "mongoose";
import { MongoMemoryServer } from "mongodb-memory-server";

import AcademicTerm from "../models/AcademicTerm.js";
import StudentSchedule from "../models/StudentSchedule.js";
import User from "../models/User.js";
import pendingWorkRoutes from "../routes/pendingWorkRoutes.js";

const DAY = 24 * 60 * 60 * 1000;

describe("coordinator pending-work dashboard (Req 122)", { concurrency: false }, () => {
  let mongo;
  let server;
  let baseUrl;
  let f;

  function buildApp() {
    const app = express();
    app.use(express.json());
    app.use((req, res, next) => {
      const role = req.get("x-test-role");
      if (role) req.user = { _id: new mongoose.Types.ObjectId(), role };
      next();
    });
    app.use("/api/pending-work", pendingWorkRoutes);
    return app;
  }

  async function request(method, role = "coordinator") {
    const response = await fetch(`${baseUrl}/api/pending-work`, {
      method,
      headers: role ? { "x-test-role": role } : {},
    });
    const text = await response.text();
    let body = null;

    try {
      body = text ? JSON.parse(text) : null;
    } catch {
      body = text; // e.g. Express's own "Cannot POST" page
    }

    return { status: response.status, body };
  }

  const student = (n, type, extra = {}) => ({
    fullName: `Student ${n}`,
    email: `student${n}@student.guc.edu.eg`,
    password: "x",
    role: "student",
    studentType: type,
    studentId: `64-9${String(n).padStart(4, "0")}`,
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

    const [dina, karim] = await User.create([
      { fullName: "Dina Samir", email: "dina@guc.edu.eg", password: "x", role: "advisor", inAdvisingSystem: true },
      { fullName: "Karim Adel", email: "karim@guc.edu.eg", password: "x", role: "advisor", inAdvisingSystem: true },
    ]);

    const made = await User.create([
      student(1, "normal"), // schedule assigned
      student(2, "normal"), // no schedule at all
      student(3, "normal"), // open swap
      student(4, "advising", { assignedAdvisor: dina._id }), // draft
      student(5, "advising", { assignedAdvisor: dina._id }), // pending approval
      student(6, "advising", { assignedAdvisor: karim._id }), // processed
      student(7, "advising"), // no advisor, no schedule
      student(8, "advising", { assignedAdvisor: karim._id }), // change request pending
      student(9, "advising", { assignedAdvisor: dina._id }), // ready for student review
      student(10, "advising", { active: false }), // deactivated: not counted
    ]);

    const give = (index, studentType, status, extra = {}) =>
      StudentSchedule.create({ student: made[index]._id, term: term._id, studentType, status, ...extra });

    await give(0, "normal", "Schedule Assigned");
    await give(2, "normal", "Swap Request Open");
    await give(3, "advising", "Draft");
    await give(4, "advising", "Pending Approval", { blockingStep: "Coordinator approval for mandatory-course removal" });
    await give(5, "advising", "Processed");
    await give(7, "advising", "Change Request Pending");
    await give(8, "advising", "Ready for Student Review");
    await give(9, "advising", "Draft");

    f = { dina, karim };

    server = buildApp().listen(0);
    await new Promise((resolve) => server.once("listening", resolve));
    baseUrl = `http://127.0.0.1:${server.address().port}`;
  });

  after(async () => {
    server?.close();
    await mongoose.disconnect();
    await mongo?.stop();
  });

  test("only coordinators may open it", async () => {
    for (const role of ["student", "advisor", "administrator"]) {
      assert.equal((await request("GET", role)).status, 403, role);
    }

    assert.equal((await request("GET", null)).status, 401);
    assert.equal((await request("GET", "coordinator")).status, 200);
  });

  test("statuses cannot be changed from here: there is no write route", async () => {
    for (const method of ["POST", "PUT", "PATCH", "DELETE"]) {
      assert.equal((await request(method)).status, 404, method);
    }
  });

  test("counts every active student once, split by who still has work to do", async () => {
    const { body } = await request("GET");

    assert.equal(body.term.label, "Winter 2026/2027");
    assert.equal(body.term.phase, "in progress");
    assert.equal(body.totals.students, 9); // the deactivated student is left out
    assert.equal(body.totals.normal, 3);
    assert.equal(body.totals.advising, 6);
    assert.equal(body.totals.awaitingAction + body.totals.upToDate, 9);
    assert.equal(body.rows.length, 9);
    assert.equal(body.rows.filter((r) => r.awaitingAction).length, body.totals.awaitingAction);
  });

  test("a student with no schedule is derived as Not Assigned or Not Started", async () => {
    const { body } = await request("GET");
    const byId = (id) => body.rows.find((r) => r.studentId === id);

    assert.equal(byId("64-90002").workflowStatus, "Not Assigned");
    assert.equal(byId("64-90002").waitingOn, "Coordinator");
    assert.equal(byId("64-90007").workflowStatus, "Not Started");
    assert.equal(byId("64-90007").blockingStep, "Advisor to create draft schedule");
  });

  test("a stored blocking step wins over the default text", async () => {
    const { body } = await request("GET");
    const row = body.rows.find((r) => r.studentId === "64-90005");

    assert.equal(row.workflowStatus, "Pending Approval");
    assert.equal(row.blockingStep, "Coordinator approval for mandatory-course removal");
    assert.equal(row.waitingOn, "Coordinator");
  });

  test("groups by student type", async () => {
    const { body } = await request("GET");
    const advising = body.byStudentType.find((g) => g.type === "advising");
    const normal = body.byStudentType.find((g) => g.type === "normal");

    assert.equal(advising.total, 6);
    assert.equal(normal.total, 3);
    assert.equal(normal.awaiting, 2); // no group yet + open swap
    assert.deepEqual(
      advising.statuses.find((s) => s.status === "Draft"),
      { status: "Draft", count: 1, awaiting: true } // the deactivated student's draft is not counted
    );
    assert.equal(advising.statuses.find((s) => s.status === "Processed").awaiting, false);
  });

  test("groups by request type with who must act", async () => {
    const { body } = await request("GET");
    const type = (name) => body.byRequestType.find((g) => g.requestType === name);

    assert.equal(type("Slot-change request").awaiting, 1);
    assert.deepEqual(type("Slot-change request").waitingOn, ["Advisor"]);
    assert.equal(type("Approval").awaiting, 1);
    assert.deepEqual(type("Approval").waitingOn, ["Coordinator"]);
    assert.equal(type("Group swap").total, 1);
    assert.deepEqual(type("Group swap").waitingOn, ["Another student"]);
    assert.deepEqual(type("Student review").waitingOn, ["Student"]);
    // Processed work is listed but nobody is waiting on it
    assert.equal(type("Processing").awaiting, 0);
  });

  test("groups advising students by advisor, including those without one", async () => {
    const { body } = await request("GET");
    const dina = body.byAdvisor.find((g) => g.advisor?.fullName === "Dina Samir");
    const karim = body.byAdvisor.find((g) => g.advisor?.fullName === "Karim Adel");
    const none = body.byAdvisor.find((g) => g.advisor === null);

    assert.equal(dina.total, 3); // a draft, a pending approval and a schedule ready for review
    assert.equal(karim.total, 2);
    assert.equal(karim.awaiting, 1); // processed needs nothing
    assert.equal(none.total, 1);
    assert.equal(body.byAdvisor.reduce((sum, g) => sum + g.total, 0), 6);
  });

  test("the people who have waited longest come first, finished work last", async () => {
    const { body } = await request("GET");
    const flags = body.rows.map((r) => r.awaitingAction);
    const firstDone = flags.indexOf(false);

    assert.ok(firstDone > 0);
    assert.ok(flags.slice(firstDone).every((flag) => flag === false));
  });
});
