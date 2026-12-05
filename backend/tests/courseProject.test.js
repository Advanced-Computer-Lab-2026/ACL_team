import { after, before, describe, test } from "node:test";
import assert from "node:assert/strict";
import express from "express";
import mongoose from "mongoose";
import { MongoMemoryServer } from "mongodb-memory-server";

import User from "../models/User.js";
import Course from "../models/Course.js";
import AcademicTerm from "../models/AcademicTerm.js";
import CourseProject from "../models/CourseProject.js";
import StudentSchedule from "../models/StudentSchedule.js";
import GroupAuditLog from "../models/GroupAuditLog.js";

import courseProjectRoutes from "../routes/courseProjectRoutes.js";
import authenticate from "../middleware/authenticate.js";
import { signToken } from "../services/authService.js";
import { syncProjectStatuses } from "../services/courseProjectService.js";

/* Feature 3, step 1 (F3-01, F3-02): course projects that open and close by themselves on their dates. In-memory MongoDB only. */
describe("Course projects - setup, automatic opening and closing", { concurrency: false }, () => {
  let mongo;
  let server;
  let baseUrl;

  async function request(method, path, { asEmail, body } = {}) {
    const headers = {};
    if (body !== undefined) headers["Content-Type"] = "application/json";
    if (asEmail) headers.Authorization = `Bearer ${signToken(await User.findOne({ email: asEmail }))}`;
    const response = await fetch(`${baseUrl}/api/course-projects${path}`, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) });
    const text = await response.text();
    return { status: response.status, body: text ? JSON.parse(text) : null };
  }
  const coordinator = (method, path, body) => request(method, path, { asEmail: "coord@guc.edu.eg", body });

  const day = 24 * 60 * 60 * 1000;
  const inDays = (n) => new Date(Date.now() + n * day).toISOString();

  before(async () => {
    process.env.JWT_SECRET = process.env.JWT_SECRET || "course-project-test-secret";
    mongo = await MongoMemoryServer.create();
    await mongoose.connect(mongo.getUri());

    await User.create([
      { fullName: "Coordinator", email: "coord@guc.edu.eg", password: "x", role: "coordinator", active: true },
      { fullName: "Admin", email: "admin@guc.edu.eg", password: "x", role: "administrator", active: true },
      { fullName: "Student", email: "student@student.guc.edu.eg", password: "x", role: "student", studentType: "advising", studentId: "64-90001", active: true },
    ]);
    await Course.create([
      { code: "CSEN 603", name: "Software Engineering", creditHours: 4 },
      { code: "CSEN 901", name: "Artificial Intelligence", creditHours: 4 },
      { code: "DMET 901", name: "Computer Vision", creditHours: 4 },
    ]);
    const term = await AcademicTerm.create({
      academicYear: "2026/2027", season: "Winter",
      termStart: new Date(Date.now() - 30 * day), termEnd: new Date(Date.now() + 90 * day),
      teachingStart: new Date(Date.now() - 20 * day), teachingEnd: new Date(Date.now() + 80 * day),
      advisingDeadline: new Date(Date.now() + 10 * day), swapDeadline: new Date(Date.now() + 20 * day),
    });

    // the student takes CSEN 603 this term, and not CSEN 901
    const student = await User.findOne({ email: "student@student.guc.edu.eg" });
    const se = await Course.findOne({ code: "CSEN 603" });
    await StudentSchedule.create({ student: student._id, term: term._id, studentType: "advising", status: "Draft", courses: [se._id] });

    server = express().use(express.json()).use(authenticate).use("/api/course-projects", courseProjectRoutes).listen(0);
    await new Promise((resolve) => server.once("listening", resolve));
    baseUrl = `http://127.0.0.1:${server.address().port}`;
  });

  after(async () => {
    server?.close();
    await mongoose.disconnect();
    await mongo?.stop();
  });

  test("only the Coordinator writes; the Administrator reads; students and visitors are refused", async () => {
    assert.equal((await request("GET", "/")).status, 401);
    assert.equal((await request("GET", "/", { asEmail: "student@student.guc.edu.eg" })).status, 403);
    assert.equal((await request("GET", "/", { asEmail: "admin@guc.edu.eg" })).status, 200);
    assert.equal((await request("POST", "/", { asEmail: "admin@guc.edu.eg", body: { courseCode: "CSEN 603", formationOpensAt: inDays(1), formationDeadline: inDays(5) } })).status, 403);
  });

  describe("F3-01 create and edit a project", () => {
    test("a project is stored with the course, sizes and deadline, as Scheduled with the default sizes", async () => {
      const deadline = inDays(14);
      const response = await coordinator("POST", "/", { courseCode: "CSEN 603", title: "Software Engineering project", formationOpensAt: inDays(2), formationDeadline: deadline });

      assert.equal(response.status, 201);
      const stored = await CourseProject.findOne({ courseCode: "CSEN 603" });
      assert.equal(stored.status, "Scheduled");
      assert.equal(stored.minTeamSize, 3);
      assert.equal(stored.maxTeamSize, 5);
      assert.equal(stored.requireLeaderApproval, true);
      assert.equal(stored.formationDeadline.toISOString(), new Date(deadline).toISOString());
      assert.equal(await GroupAuditLog.countDocuments({ action: "Project created" }), 1);
    });

    test("the course must exist, the deadline must be in the future and the sizes must make sense", async () => {
      const base = { courseCode: "CSEN 901", formationOpensAt: inDays(1), formationDeadline: inDays(5) };
      assert.equal((await coordinator("POST", "/", { ...base, courseCode: "NOPE 101" })).body.error.code, "COURSE_NOT_FOUND");
      assert.equal((await coordinator("POST", "/", { ...base, formationDeadline: inDays(-1) })).body.error.code, "INVALID_DEADLINE");
      assert.equal((await coordinator("POST", "/", { ...base, formationDeadline: undefined })).body.error.code, "INVALID_DATE");
      assert.equal((await coordinator("POST", "/", { ...base, formationOpensAt: undefined })).body.error.code, "INVALID_DATE");
      assert.equal((await coordinator("POST", "/", { ...base, formationOpensAt: inDays(6) })).body.error.code, "INVALID_DEADLINE");
      assert.equal((await coordinator("POST", "/", { ...base, minTeamSize: 6, maxTeamSize: 4 })).body.error.code, "INVALID_SIZE");
      assert.equal((await coordinator("POST", "/", { ...base, maxTeamSize: 11 })).body.error.code, "INVALID_SIZE");
    });

    test("a course has one project per term", async () => {
      const again = await coordinator("POST", "/", { courseCode: "CSEN 603", formationOpensAt: inDays(1), formationDeadline: inDays(5) });
      assert.equal(again.status, 409);
      assert.equal(again.body.error.code, "PROJECT_EXISTS");
    });

    test("a Scheduled project can be edited fully", async () => {
      const project = await CourseProject.findOne({ courseCode: "CSEN 603" });
      const response = await coordinator("PATCH", `/${project._id}`, { minTeamSize: 2, maxTeamSize: 4, requireLeaderApproval: false });

      assert.equal(response.status, 200);
      assert.equal(response.body.project.maxTeamSize, 4);
      assert.equal(response.body.project.requireLeaderApproval, false);
    });

    test("the course list says which courses already have a project", async () => {
      const { courses } = (await coordinator("GET", "/courses")).body;
      assert.equal(courses.find((c) => c.code === "CSEN 603").hasProject, true);
      assert.equal(courses.find((c) => c.code === "DMET 901").hasProject, false);
    });
  });

  describe("F3-02 the project opens and closes by itself", () => {
    let project;
    before(async () => {
      project = await CourseProject.findOne({ courseCode: "CSEN 603" });
    });

    test("before its opening date the project is Scheduled and students do not get to form groups yet", async () => {
      const mine = (await request("GET", "/my", { asEmail: "student@student.guc.edu.eg" })).body.projects;
      assert.equal(mine.length, 1);
      assert.equal(mine[0].status, "Scheduled");
      assert.ok(mine[0].msUntilOpen > 0);
    });

    test("students see only the projects of the courses they take", async () => {
      await coordinator("POST", "/", { courseCode: "CSEN 901", formationOpensAt: inDays(-1), formationDeadline: inDays(9) });
      const mine = (await request("GET", "/my", { asEmail: "student@student.guc.edu.eg" })).body.projects;
      assert.deepEqual(mine.map((p) => p.courseCode), ["CSEN 603"]);
      assert.equal((await request("GET", "/my", { asEmail: "coord@guc.edu.eg" })).status, 403);
    });

    test("when the opening date comes the project opens by itself and is logged as done by the system", async () => {
      await CourseProject.updateOne({ _id: project._id }, { formationOpensAt: new Date(Date.now() - 1000) });

      assert.ok((await syncProjectStatuses()) >= 1);

      const stored = await CourseProject.findById(project._id);
      assert.equal(stored.status, "Open");
      const entry = await GroupAuditLog.findOne({ action: "Opened automatically", project: project._id });
      assert.equal(entry.actor, undefined);
      assert.equal((await request("GET", "/my", { asEmail: "student@student.guc.edu.eg" })).body.projects[0].status, "Open");
      // running it again changes nothing
      assert.equal(await syncProjectStatuses(), 0);
    });

    test("a project whose opening date was already past when created opens straight away", async () => {
      const created = await coordinator("POST", "/", { courseCode: "DMET 901", formationOpensAt: inDays(-1), formationDeadline: inDays(4) });
      assert.equal(created.body.project.status, "Open");
    });

    test("while open only the deadline, title and approval rule can change, not the sizes or the opening date", async () => {
      assert.equal((await coordinator("PATCH", `/${project._id}`, { maxTeamSize: 6 })).body.error.code, "PROJECT_OPEN");
      assert.equal((await coordinator("PATCH", `/${project._id}`, { formationOpensAt: inDays(1) })).body.error.code, "PROJECT_OPEN");
      assert.equal((await coordinator("PATCH", `/${project._id}`, { formationDeadline: inDays(10) })).status, 200);
      assert.equal((await coordinator("PATCH", `/${project._id}`, { formationDeadline: inDays(-2) })).body.error.code, "INVALID_DEADLINE");
    });

    test("when the deadline passes the project closes by itself, with no one clicking anything", async () => {
      await CourseProject.updateOne({ _id: project._id }, { formationDeadline: new Date(Date.now() - 60 * 1000) });

      assert.ok((await syncProjectStatuses()) >= 1);

      const stored = await CourseProject.findById(project._id);
      assert.equal(stored.status, "Closed");
      assert.equal(stored.closedBy, "deadline");
      const entry = await GroupAuditLog.findOne({ action: "Closed automatically", project: project._id });
      assert.equal(entry.actor, undefined);
      assert.equal(await syncProjectStatuses(), 0);
    });

    test("an expired project also shows as Closed the moment anyone looks at the list", async () => {
      await coordinator("POST", `/${project._id}/open`, { formationDeadline: inDays(3) });
      await CourseProject.updateOne({ _id: project._id }, { formationDeadline: new Date(Date.now() - 1000) });

      const list = (await coordinator("GET", "/")).body.projects;
      assert.equal(list.find((p) => p.courseCode === "CSEN 603").status, "Closed");
    });

    test("a closed project cannot be edited, and reopening needs a new deadline", async () => {
      assert.equal((await coordinator("PATCH", `/${project._id}`, { title: "x" })).body.error.code, "PROJECT_CLOSED");
      assert.equal((await coordinator("POST", `/${project._id}/open`)).body.error.code, "INVALID_DATE");

      const reopened = await coordinator("POST", `/${project._id}/open`, { formationDeadline: inDays(5) });
      assert.equal(reopened.body.project.status, "Open");
      assert.equal(reopened.body.project.closedBy, null);
    });

    test("the Coordinator can close it early, and only an open project can be closed", async () => {
      const closed = await coordinator("POST", `/${project._id}/close`);
      assert.equal(closed.body.project.status, "Closed");
      assert.equal(closed.body.project.closedBy, "coordinator");
      assert.equal((await coordinator("POST", `/${project._id}/close`)).body.error.code, "NOT_OPEN");
    });

    test("a Scheduled project can be opened early by the Coordinator", async () => {
      await Course.create({ code: "CSEN 702", name: "Computer Networks", creditHours: 4 });
      const scheduled = (await coordinator("POST", "/", { courseCode: "CSEN 702", formationOpensAt: inDays(3), formationDeadline: inDays(8) })).body.project;
      assert.equal(scheduled.status, "Scheduled");

      const early = await coordinator("POST", `/${scheduled.id}/open`);
      assert.equal(early.body.project.status, "Open");
      assert.equal((await GroupAuditLog.findOne({ action: "Project opened early" })).project.toString(), scheduled.id);
    });

    test("every change is in the activity log, newest first", async () => {
      const { entries } = (await coordinator("GET", "/audit")).body;
      const actions = entries.map((e) => e.action);
      for (const wanted of ["Project created", "Opened automatically", "Project reopened", "Project closed", "Closed automatically"]) {
        assert.ok(actions.includes(wanted), wanted);
      }
      assert.equal(entries.find((e) => e.action === "Closed automatically").actor.name, "System");
    });
  });
});
