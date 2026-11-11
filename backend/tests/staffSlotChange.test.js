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

describe("advisor / coordinator slot-change requests: list, search, filter, open (Reqs 43-46)", { concurrency: false }, () => {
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

  async function call(path, as) {
    const response = await fetch(`${baseUrl}/api/slot-change-requests${path}`, { headers: as ? { "x-test-user": as } : {} });
    const text = await response.text();

    return { status: response.status, body: text ? JSON.parse(text) : null };
  }

  const advising = (n, extra = {}) => ({
    fullName: `Student ${n}`,
    email: `s${n}@student.guc.edu.eg`,
    password: "x",
    role: "student",
    studentType: "advising",
    studentId: `64-6${String(n).padStart(4, "0")}`,
    major: "CS",
    currentSemester: 5,
    studyGroup: "5th semester",
    ...extra,
  });

  const DINA = "dina@guc.edu.eg";
  const KARIM = "karim@guc.edu.eg";
  const COORD = "coordinator@guc.edu.eg";

  const idsOf = (body) => body.requests.map((r) => r.student.studentId).sort();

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

    const csen = await Course.create({ code: "CSEN 501", name: "Databases", creditHours: 6, curriculum: [{ major: "CS", semester: 5 }], offeringSeason: ["Winter"], lectureHours: 2, tutorialHours: 2 });
    const math = await Course.create({ code: "MATH 501", name: "Discrete Math", creditHours: 4, curriculum: [{ major: "CS", semester: 5 }], offeringSeason: ["Winter"], lectureHours: 2 });

    const offering = (course) => CourseOffering.create({ course: course._id, term: term._id, instructors: ["Dr. A"], eligibleGroups: [{ major: "CS", semester: 5 }], published: true });
    const csenOffering = await offering(csen);
    const mathOffering = await offering(math);
    const slot = (off, course, type, groupNumber, day, startTime, endTime, room) =>
      Slot.create({ offering: off._id, course: course._id, term: term._id, type, groupNumber, day, startTime, endTime, room, maxCapacity: 30, assignedCount: 12 });
    const csenLecture = await slot(csenOffering, csen, "Lecture", 1, "Saturday", "08:15", "09:45", "H1");
    const csenTutorial = await slot(csenOffering, csen, "Tutorial", 1, "Sunday", "10:00", "11:30", "C3.101");
    const mathLecture = await slot(mathOffering, math, "Lecture", 1, "Monday", "08:15", "09:45", "H2");
    const newTutorial = await slot(csenOffering, csen, "Tutorial", 2, "Monday", "10:00", "11:30", "C3.102");

    const [dina, karim] = await User.create([
      { fullName: "Dina Samir", email: DINA, password: "x", role: "advisor", inAdvisingSystem: true },
      { fullName: "Karim Adel", email: KARIM, password: "x", role: "advisor", inAdvisingSystem: true },
    ]);
    await User.create([
      { fullName: "Project Coordinator", email: COORD, password: "x", role: "coordinator" },
      { fullName: "System Administrator", email: "admin@guc.edu.eg", password: "x", role: "administrator" },
    ]);

    const students = await User.create([
      advising(1, { assignedAdvisor: dina._id, fullName: "Hana Khaled" }),
      advising(2, { assignedAdvisor: dina._id, fullName: "Omar Fathy" }),
      advising(3, { assignedAdvisor: karim._id, fullName: "Laila Amr" }),
      advising(4, { fullName: "Youssef Nabil" }), // no advisor
      { ...advising(5), studentType: "normal", email: "normal5@student.guc.edu.eg" },
    ]);

    const scheduleFor = (student, slots) =>
      StudentSchedule.create({ student: student._id, term: term._id, studentType: "advising", status: "Change Request Pending", courses: [csen._id, math._id], slots: slots.map((s) => s._id) });
    const schedules = [
      await scheduleFor(students[0], [csenLecture, csenTutorial, mathLecture]),
      await scheduleFor(students[1], [csenLecture, mathLecture]),
      await scheduleFor(students[2], [csenLecture, csenTutorial]),
      await scheduleFor(students[3], [mathLecture]),
    ];

    const request = (studentIndex, course, slotDoc, extra = {}) =>
      SlotChangeRequest.create({
        student: students[studentIndex]._id,
        advisor: studentIndex === 3 ? undefined : studentIndex === 2 ? karim._id : dina._id,
        term: term._id,
        schedule: schedules[studentIndex]._id,
        course: course._id,
        slotType: slotDoc.type,
        currentSlot: slotDoc._id,
        note: extra.note ?? "",
        ...extra,
      });

    // Fixed at midday UTC so a date filter never depends on the time the test runs
    const day = (n) => {
      const d = new Date(Date.now() - n * DAY);
      d.setUTCHours(12, 0, 0, 0);
      return d;
    };
    const r = {
      hanaTutorial: await request(0, csen, csenTutorial, { note: "Prefer Monday", submittedAt: day(6) }),
      hanaMath: await request(0, math, mathLecture, { submittedAt: day(1), status: "Approved", resolvedAt: day(0.5), resolvedBy: dina._id, responseNote: "Done", replacementSlot: newTutorial._id }),
      omarLecture: await request(1, csen, csenLecture, { submittedAt: day(4) }),
      lailaTutorial: await request(2, csen, csenTutorial, { submittedAt: day(3), status: "Rejected", resolvedAt: day(2), resolvedBy: karim._id, responseNote: "Full" }),
      youssefMath: await request(3, math, mathLecture, { submittedAt: day(2), status: "Withdrawn", resolvedAt: day(1) }),
    };

    f = { term, dina, karim, students, csen, math, schedules, r, newTutorial };

    server = buildApp().listen(0);
    await new Promise((resolve) => server.once("listening", resolve));
    baseUrl = `http://127.0.0.1:${server.address().port}`;
  });

  after(async () => {
    server?.close();
    await mongoose.disconnect();
    await mongo?.stop();
  });

  test("only advisors and coordinators may open it", async () => {
    assert.equal((await call("/staff")).status, 401);

    for (const email of ["s1@student.guc.edu.eg", "admin@guc.edu.eg"]) {
      assert.equal((await call("/staff", email)).status, 403, email);
      assert.equal((await call("/staff/filters", email)).status, 403, email);
      assert.equal((await call(`/staff/${f.r.hanaTutorial._id}`, email)).status, 403, email);
    }
  });

  test("an advisor sees only the requests of their assigned students", async () => {
    const { status, body } = await call("/staff", DINA);

    assert.equal(status, 200);
    assert.equal(body.scope, "assigned");
    assert.deepEqual(idsOf(body), ["64-60001", "64-60001", "64-60002"]);
    assert.ok(body.requests.every((x) => x.advisor?.fullName === "Dina Samir"));
  });

  test("a coordinator sees every advising student's requests", async () => {
    const { body } = await call("/staff", COORD);

    assert.equal(body.scope, "all");
    assert.equal(body.requests.length, 5);
    assert.deepEqual(body.counts, { All: 5, Pending: 2, Approved: 1, Rejected: 1, Withdrawn: 1 });
  });

  test("each row carries the student, advisor, course, component, slot and note", async () => {
    const { body } = await call("/staff", COORD);
    const row = body.requests.find((x) => x.id === String(f.r.hanaTutorial._id));

    assert.equal(row.student.fullName, "Hana Khaled");
    assert.equal(row.student.major, "CS");
    assert.equal(row.advisor.fullName, "Dina Samir");
    assert.equal(row.course.code, "CSEN 501");
    assert.equal(row.slotType, "Tutorial");
    assert.equal(row.currentSlot.day, "Sunday");
    assert.equal(row.note, "Prefer Monday");
  });

  test("requests still waiting for an answer come first", async () => {
    const { body } = await call("/staff", COORD);
    const statuses = body.requests.map((x) => x.status);

    assert.deepEqual(statuses.slice(0, 2), ["Pending", "Pending"]);
    assert.ok(statuses.slice(2).every((s) => s !== "Pending"));
  });

  test("search finds a student by ID, by name and by course code, ignoring case", async () => {
    assert.deepEqual(idsOf((await call("/staff?q=64-60003", COORD)).body), ["64-60003"]);
    assert.deepEqual(idsOf((await call("/staff?q=hana", COORD)).body), ["64-60001", "64-60001"]);
    assert.deepEqual(idsOf((await call("/staff?q=LAILA%20AMR", COORD)).body), ["64-60003"]);

    const byCourse = (await call("/staff?q=math", COORD)).body;
    assert.equal(byCourse.requests.length, 2);
    assert.ok(byCourse.requests.every((x) => x.course.code === "MATH 501"));
  });

  test("search characters like ( or . are treated as text, not as a pattern", async () => {
    const { status, body } = await call("/staff?q=%28%2A", COORD);

    assert.equal(status, 200);
    assert.equal(body.requests.length, 0);
    assert.equal((await call("/staff?q=.", COORD)).body.requests.length, 0);
  });

  test("an advisor's search stays inside their own students", async () => {
    assert.equal((await call("/staff?q=Laila", DINA)).body.requests.length, 0);
    assert.equal((await call("/staff?q=Omar", DINA)).body.requests.length, 1);
  });

  test("filters by status", async () => {
    const { body } = await call("/staff?status=Pending", COORD);

    assert.equal(body.requests.length, 2);
    assert.ok(body.requests.every((x) => x.status === "Pending"));
    // the pills still show what each choice would give
    assert.equal(body.counts.All, 5);
  });

  test("filters by course", async () => {
    const { body } = await call(`/staff?courseId=${f.math._id}`, COORD);

    assert.equal(body.requests.length, 2);
    assert.ok(body.requests.every((x) => x.course.code === "MATH 501"));
  });

  test("a coordinator filters by advisor, including students without one", async () => {
    assert.equal((await call(`/staff?advisorId=${f.karim._id}`, COORD)).body.requests.length, 1);
    assert.equal((await call(`/staff?advisorId=${f.dina._id}`, COORD)).body.requests.length, 3);

    const none = (await call("/staff?advisorId=none", COORD)).body;
    assert.deepEqual(idsOf(none), ["64-60004"]);
  });

  test("an advisor cannot use the advisor filter to look at somebody else's students", async () => {
    const { body } = await call(`/staff?advisorId=${f.karim._id}`, DINA);

    assert.equal(body.requests.length, 3);
    assert.ok(body.requests.every((x) => x.advisor.fullName === "Dina Samir"));
  });

  test("filters by submission date, both ends included", async () => {
    const iso = (days) => new Date(Date.now() - days * DAY).toISOString().slice(0, 10);
    const { body } = await call(`/staff?from=${iso(4)}&to=${iso(2)}`, COORD);

    // submitted 4, 3 and 2 days ago
    assert.equal(body.requests.length, 3);

    // from 3 days ago onwards: 3, 2 and 1 days ago
    const open = await call(`/staff?from=${iso(3)}`, COORD);
    assert.equal(open.body.requests.length, 3);

    // up to 4 days ago: 6 and 4 days ago
    const upTo = await call(`/staff?to=${iso(4)}`, COORD);
    assert.equal(upTo.body.requests.length, 2);
  });

  test("filters combine", async () => {
    const { body } = await call(`/staff?status=Pending&courseId=${f.csen._id}&q=hana`, COORD);

    assert.equal(body.requests.length, 1);
    assert.equal(body.requests[0].student.fullName, "Hana Khaled");
  });

  test("wrong filter values are refused with a clear message", async () => {
    assert.equal((await call("/staff?status=Done", COORD)).body.code, "INVALID_STATUS");
    assert.equal((await call("/staff?from=yesterday", COORD)).body.code, "INVALID_DATE");
    assert.equal((await call("/staff?from=2026-12-01&to=2026-11-01", COORD)).body.code, "INVALID_DATE_RANGE");
    assert.equal((await call("/staff?courseId=abc", COORD)).body.code, "INVALID_FILTER");
  });

  test("the filter drop-downs list only advisors and courses that appear", async () => {
    const coordinator = (await call("/staff/filters", COORD)).body;

    assert.deepEqual(coordinator.statuses, ["Pending", "Approved", "Rejected", "Withdrawn"]);
    assert.deepEqual(coordinator.courses.map((c) => c.code), ["CSEN 501", "MATH 501"]);
    assert.deepEqual(coordinator.advisors.map((a) => a.fullName), ["Dina Samir", "Karim Adel"]);
    assert.equal(coordinator.withoutAdvisor, true);

    const advisor = (await call("/staff/filters", DINA)).body;
    assert.deepEqual(advisor.advisors, []);
    assert.equal(advisor.withoutAdvisor, false);
    assert.deepEqual(advisor.courses.map((c) => c.code), ["CSEN 501", "MATH 501"]);
  });

  test("opening a request shows the student, the slot with its seats, the term and the schedule status", async () => {
    const { status, body } = await call(`/staff/${f.r.hanaTutorial._id}`, COORD);

    assert.equal(status, 200);

    const request = body.request;
    assert.equal(request.student.email, "s1@student.guc.edu.eg");
    assert.equal(request.student.semester, 5);
    assert.equal(request.currentSlot.maxCapacity, 30);
    assert.equal(request.currentSlot.assignedCount, 12);
    assert.equal(request.term.label, "Winter 2026/2027");
    assert.equal(request.schedule.status, "Change Request Pending");
    assert.equal(request.response, null);
  });

  test("an answered request shows the response and the replacement slot", async () => {
    const { body } = await call(`/staff/${f.r.hanaMath._id}`, DINA);

    assert.equal(body.request.status, "Approved");
    assert.equal(body.request.response.note, "Done");
    assert.equal(body.request.response.answeredBy.fullName, "Dina Samir");
    assert.equal(body.request.response.replacementSlot.groupNumber, 2);
  });

  test("an advisor cannot open another advisor's request, and unknown ids are not found", async () => {
    assert.equal((await call(`/staff/${f.r.lailaTutorial._id}`, DINA)).status, 404);
    assert.equal((await call(`/staff/${f.r.youssefMath._id}`, DINA)).status, 404);
    assert.equal((await call(`/staff/${new mongoose.Types.ObjectId()}`, COORD)).status, 404);
    assert.equal((await call("/staff/not-an-id", COORD)).status, 404);
    assert.equal((await call(`/staff/${f.r.lailaTutorial._id}`, KARIM)).status, 200);
  });
});
