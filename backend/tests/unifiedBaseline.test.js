import { after, before, describe, test } from "node:test";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";
import express from "express";
import mongoose from "mongoose";
import { MongoMemoryServer } from "mongodb-memory-server";

import GraduationPlan from "../models/GraduationPlan.js";
import ExitExamRequest from "../models/ExitExamRequest.js";
import authenticate from "../middleware/authenticate.js";
import authRoutes from "../routes/authRoutes.js";
import courseRoutes from "../routes/courseRoutes.js";
import academicTermRoutes from "../routes/academicTermRoutes.js";
import courseOfferingRoutes from "../routes/courseOfferingRoutes.js";
import scheduleRoutes from "../routes/scheduleRoutes.js";
import registeredCoursesRoutes from "../routes/registeredCoursesRoutes.js";
import courseSlotRoutes from "../routes/courseSlotRoutes.js";
import studentDirectoryRoutes from "../routes/studentDirectoryRoutes.js";
import advisingRoutes from "../routes/advisingRoutes.js";
import draftScheduleRoutes from "../routes/draftScheduleRoutes.js";
import schedulingPreferenceRoutes from "../routes/schedulingPreferenceRoutes.js";
import walletRoutes from "../routes/walletRoutes.js";
import notificationRoutes from "../routes/notificationRoutes.js";
import graduationPlanRoutes from "../routes/graduationPlanRoutes.js";
import exitExamRoutes from "../routes/exitExamRoutes.js";
import { rewriteDatabaseName } from "../seed/unified/safety.js";

const PASSWORD = "foundation-test";

function runSeed(args, env) {
  return new Promise((resolve) => {
    const child = spawn(process.execPath, ["seed/unified/run.js", ...args], {
      cwd: fileURLToPath(new URL("..", import.meta.url)),
      env: {
        PATH: process.env.PATH,
        HOME: process.env.HOME,
        ...env,
      },
    });
    let stdout = "";
    let stderr = "";
    child.stdout.on("data", (chunk) => { stdout += chunk; });
    child.stderr.on("data", (chunk) => { stderr += chunk; });
    child.on("close", (code) => resolve({ code, stdout, stderr }));
  });
}

describe("unified baseline initialization", { concurrency: false }, () => {
  let mongo;
  let uri;

  before(async () => {
    mongo = await MongoMemoryServer.create();
    uri = rewriteDatabaseName(mongo.getUri(), "scheduleDB_v2");
  });

  after(async () => {
    await mongoose.disconnect();
    await mongo?.stop();
  });

  test("initializes an isolated scheduleDB_v2 and keeps the safety gates", async () => {
    const env = { MONGO_URI: uri, UNIFIED_SEED_PASSWORD: PASSWORD };
    const created = await runSeed(["--init", "--database", "scheduleDB_v2"], env);
    assert.equal(created.code, 0, created.stderr);
    assert.match(created.stdout, /wrote=true/);
    assert.match(created.stdout, /"schedules":13/);
    assert.match(created.stdout, /"records":695/);
    assert.doesNotMatch(created.stdout + created.stderr, /mongodb:\/\//);

    const checked = await runSeed(["--integrity", "--database", "scheduleDB_v2"], env);
    assert.equal(checked.code, 0, checked.stderr);
    assert.match(checked.stdout, /integrity=ok/);

    const again = await runSeed(["--init", "--database", "scheduleDB_v2"], env);
    assert.equal(again.code, 1);
    assert.match(again.stderr, /already contains collections/);
    assert.doesNotMatch(again.stdout + again.stderr, /dropped=true/);

    const dry = await runSeed(["--dry-run", "--database", "scheduleDB_v2"], env);
    assert.equal(dry.code, 0, dry.stderr);
    assert.match(dry.stdout, /connected=false wrote=false/);

    const preserved = await runSeed(["--integrity", "--database", "scheduleDB_v2"], env);
    assert.equal(preserved.code, 0, preserved.stderr);

    const original = await runSeed(
      ["--init", "--database", "scheduleDB"],
      { MONGO_URI: uri.replace("scheduleDB_v2", "scheduleDB"), UNIFIED_SEED_PASSWORD: PASSWORD }
    );
    assert.equal(original.code, 1);
    assert.match(original.stderr, /Refusing to use scheduleDB/);

    const reset = await runSeed(["--reset", "--database", "scheduleDB_v2"], env);
    assert.equal(reset.code, 1);
    assert.match(reset.stderr, /without confirmation/);

    const stillThere = await runSeed(["--integrity", "--database", "scheduleDB_v2"], env);
    assert.equal(stillThere.code, 0, stillThere.stderr);
  });

  test("the API serves the initialized baseline", async () => {
    process.env.JWT_SECRET = "baseline-smoke-secret";
    delete process.env.DEV_USER_EMAIL;
    delete process.env.DISABLE_AUTH;
    await mongoose.connect(uri);

    const app = express();
    app.use(express.json());
    app.use("/api/auth", authRoutes);
    app.use(authenticate);
    app.use("/api/courses", courseRoutes);
    app.use("/api/terms", academicTermRoutes);
    app.use("/api/course-offerings", courseOfferingRoutes);
    app.use("/api/schedules", scheduleRoutes);
    app.use("/api/me/registered-courses", registeredCoursesRoutes);
    app.use("/api/registered-courses", courseSlotRoutes);
    app.use("/api/student-management", studentDirectoryRoutes);
    app.use("/api/advising", advisingRoutes);
    app.use("/api/drafts", draftScheduleRoutes);
    app.use("/api/scheduling-preferences", schedulingPreferenceRoutes);
    app.use("/api/me/wallet", walletRoutes);
    app.use("/api/notifications", notificationRoutes);
    app.use("/api/graduation-plans", graduationPlanRoutes);
    app.use("/api/exit-exams", exitExamRoutes);
    const server = app.listen(0);
    await new Promise((resolve) => server.once("listening", resolve));
    const base = `http://127.0.0.1:${server.address().port}`;

    try {

    async function login(email) {
      const response = await fetch(`${base}/api/auth/login`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ email, password: PASSWORD }),
      });
      const body = await response.json();
      assert.equal(response.status, 200, JSON.stringify(body));
      return body.token;
    }

    async function get(path, token) {
      const response = await fetch(`${base}${path}`, { headers: { authorization: `Bearer ${token}` } });
      const text = await response.text();
      return { status: response.status, body: text ? JSON.parse(text) : null };
    }

    const admin = await login("admin@guc.edu.eg");
    const coordinator = await login("coordinator@guc.edu.eg");
    const hana = await login("hana.khaled@student.guc.edu.eg");
    const salma = await login("salma.adel@student.guc.edu.eg");
    const youssef = await login("youssef.samir@student.guc.edu.eg");
    const dina = await login("dina.samir@guc.edu.eg");
    const mohamed = await login("mohamed.hassan@guc.edu.eg");
    const sara = await login("sara.ahmed@guc.edu.eg");

    const directory = await get("/api/student-management/students", coordinator);
    assert.equal(directory.status, 200);
    const students = directory.body.students;
    assert.ok(students.length >= 17);
    const youssefId = students.find((student) => student.studentId === "64-12349").id;
    const mariamId = students.find((student) => student.studentId === "64-12346").id;

    const advisorStudents = await get("/api/advising/advisor/students", mohamed);
    assert.equal(advisorStudents.status, 200);

    const catalogue = await get("/api/courses", admin);
    assert.equal(catalogue.status, 200);
    const courseList = catalogue.body.courses ?? catalogue.body;
    assert.equal(courseList.length, 75);

    const terms = await get("/api/terms", coordinator);
    assert.equal(terms.status, 200);
    const termList = terms.body.terms ?? terms.body;
    assert.equal(termList.length, 5);
    const winter = termList.find((term) => term.season === "Winter" && term.academicYear === "2026/2027");
    const spring = termList.find((term) => term.season === "Spring" && term.academicYear === "2026/2027");
    assert.ok(winter && spring);

    const offerings = await get(`/api/course-offerings?term=${winter._id}`, admin);
    assert.equal(offerings.status, 200);

    const weekly = await get("/api/schedules/me", hana);
    assert.equal(weekly.status, 200);
    assert.equal(weekly.body.status, "Schedule Assigned");

    const registered = await get("/api/me/registered-courses", hana);
    assert.equal(registered.status, 200);
    assert.equal(registered.body.totalCreditHours, 28);

    const slots = await get(`/api/registered-courses/${registered.body.courses[0].id ?? registered.body.courses[0]._id}/slots`, hana);
    assert.equal(slots.status, 200);

    const hidden = await get("/api/schedules/me", youssef);
    assert.equal(hidden.status, 404);
    assert.equal(hidden.body.code, "SCHEDULE_NOT_READY");

    const visible = await get("/api/schedules/me", salma);
    assert.equal(visible.status, 200);
    assert.equal(visible.body.status, "Ready for Student Review");

    const draft = await get(`/api/drafts/students/${youssefId}?termId=${winter._id}`, dina);
    assert.equal(draft.status, 200);
    assert.equal(draft.body.draft.status, "Draft");

    const ready = await get(`/api/schedules/students/64-12350`, sara);
    assert.equal(ready.status, 200);
    assert.equal(ready.body.status, "Ready for Student Review");

    const preference = await get(`/api/scheduling-preferences/students/${mariamId}/${winter._id}`, mohamed);
    assert.equal(preference.status, 200);
    assert.equal(preference.body.submitted, true);

    const wallet = await get("/api/me/wallet", youssef);
    assert.equal(wallet.status, 200);
    assert.equal(wallet.body.balance, 5000);
    assert.equal(wallet.body.transactions.length, 1);
    assert.equal(wallet.body.transactions[0].type, "credit");

    const notes = await get("/api/notifications", hana);
    assert.equal(notes.status, 200);
    const noteList = notes.body.notifications ?? notes.body;
    assert.ok(noteList.length >= 1);

    const graduation = await get(`/api/graduation-plans/advisor/students/${youssefId}`, dina);
    const exitExam = await get(`/api/exit-exams/advisor/students/${youssefId}`, dina);
    assert.equal(graduation.status, 200, JSON.stringify(graduation.body));
    assert.equal(exitExam.status, 200, JSON.stringify(exitExam.body));
    assert.equal(exitExam.body.eligibleCourse?.code, "CHEMt 102");
    assert.equal(await GraduationPlan.countDocuments(), 0);
    assert.equal(await ExitExamRequest.countDocuments(), 0);
    } finally {
      await new Promise((resolve) => server.close(resolve));
    }
  });
});
