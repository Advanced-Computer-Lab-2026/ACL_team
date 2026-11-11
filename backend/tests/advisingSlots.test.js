import { after, before, describe, test } from "node:test";
import assert from "node:assert/strict";
import express from "express";
import mongoose from "mongoose";
import { MongoMemoryServer } from "mongodb-memory-server";

import AcademicTerm from "../models/AcademicTerm.js";
import Course from "../models/Course.js";
import CourseOffering from "../models/CourseOffering.js";
import Slot from "../models/Slot.js";
import StudentSchedule from "../models/StudentSchedule.js";
import User from "../models/User.js";
import advisingScheduleRoutes from "../routes/advisingScheduleRoutes.js";

const DAY = 24 * 60 * 60 * 1000;

describe("assign, change and remove slots in an advising draft (Reqs 75-78)", { concurrency: false }, () => {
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

  async function call(method, path, { as = DINA, body } = {}) {
    const response = await fetch(`${baseUrl}/api/advising-schedules${path}`, {
      method,
      headers: { ...(as ? { "x-test-user": as } : {}), ...(body ? { "Content-Type": "application/json" } : {}) },
      body: body ? JSON.stringify(body) : undefined,
    });
    const text = await response.text();

    return { status: response.status, body: text ? JSON.parse(text) : null };
  }

  const DINA = "dina@guc.edu.eg";
  const KARIM = "karim@guc.edu.eg";
  const COORD = "coordinator@guc.edu.eg";

  const advising = (n, extra = {}) => ({
    fullName: `Student ${n}`,
    email: `s${n}@student.guc.edu.eg`,
    password: "x",
    role: "student",
    studentType: "advising",
    studentId: `64-5${String(n).padStart(4, "0")}`,
    major: "CS",
    currentSemester: 5,
    studyGroup: "5th semester",
    ...extra,
  });

  const S1 = "64-50001";
  const S2 = "64-50002";
  const S3 = "64-50003";
  const S4 = "64-50004";

  const seats = async (slot) => (await Slot.findById(slot._id).lean()).assignedCount;
  const scheduleOf = (student) => StudentSchedule.findOne({ student: student._id }).lean();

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
    const net = await mk("CSEN 502", "Networks", { lectureHours: 4, labHours: 2 });

    const offer = (course) =>
      CourseOffering.create({ course: course._id, term: term._id, instructors: ["Dr. A"], eligibleGroups: [{ major: "CS", semester: 5 }], published: true });
    const [csenO, mathO, netO] = [await offer(csen), await offer(math), await offer(net)];

    const slot = (offering, course, type, groupNumber, day, startTime, endTime, room, max = 30, taken = 0) =>
      Slot.create({ offering: offering._id, course: course._id, term: term._id, type, groupNumber, day, startTime, endTime, room, maxCapacity: max, assignedCount: taken });

    const s = {
      csenL1: await slot(csenO, csen, "Lecture", 1, "Saturday", "08:15", "09:45", "H1", 30, 10),
      csenL2: await slot(csenO, csen, "Lecture", 2, "Sunday", "08:15", "09:45", "H1", 30, 10),
      csenT1: await slot(csenO, csen, "Tutorial", 1, "Sunday", "10:00", "11:30", "C3.101", 2, 1),
      csenT2: await slot(csenO, csen, "Tutorial", 2, "Monday", "10:00", "11:30", "C3.102", 20, 0),
      mathL1: await slot(mathO, math, "Lecture", 1, "Saturday", "09:00", "10:30", "H2", 30, 0), // overlaps CSEN lecture 1
      mathL2: await slot(mathO, math, "Lecture", 2, "Monday", "13:45", "15:15", "H2", 30, 0),
      netL1a: await slot(netO, net, "Lecture", 1, "Tuesday", "08:15", "09:45", "H3", 30, 0), // one group, two meetings
      netL1b: await slot(netO, net, "Lecture", 1, "Wednesday", "08:15", "09:45", "H3", 30, 0),
      netLab1: await slot(netO, net, "Lab", 1, "Thursday", "10:00", "11:30", "L2", 20, 0),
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
      advising(1, { assignedAdvisor: dina._id }),
      advising(2, { assignedAdvisor: dina._id }),
      advising(3, { assignedAdvisor: dina._id }), // a schedule that is no longer a draft
      advising(4, { assignedAdvisor: dina._id }), // no schedule at all
      advising(5, { assignedAdvisor: karim._id }), // somebody else's student
      { ...advising(6), studentType: "normal", email: "normal6@student.guc.edu.eg" },
    ]);

    const give = (student, status) =>
      StudentSchedule.create({ student: student._id, term: term._id, studentType: "advising", status, courses: [csen._id, math._id, net._id], slots: [] });

    await give(students[0], "Draft");
    await give(students[1], "Draft");
    await give(students[2], "Ready for Student Review");
    await give(students[4], "Draft");

    f = { term, csen, math, net, s, students };

    server = buildApp().listen(0);
    await new Promise((resolve) => server.once("listening", resolve));
    baseUrl = `http://127.0.0.1:${server.address().port}`;
  });

  after(async () => {
    server?.close();
    await mongoose.disconnect();
    await mongo?.stop();
  });

  const slotsUrl = (studentId, course, type) => `/students/${studentId}/courses/${course._id}/slots${type ? `/${type}` : ""}`;

  test("only advisors and coordinators, and an advisor only for their own students", async () => {
    assert.equal((await call("GET", `/students/${S1}`, { as: null })).status, 401);
    assert.equal((await call("GET", `/students/${S1}`, { as: "s1@student.guc.edu.eg" })).status, 403);
    assert.equal((await call("GET", `/students/${S1}`, { as: "admin@guc.edu.eg" })).status, 403);
    assert.equal((await call("GET", `/students/${S1}`, { as: COORD })).status, 200);
    assert.equal((await call("GET", `/students/${S1}`, { as: DINA })).status, 200);

    // Karim's student looks like a student who does not exist
    assert.equal((await call("GET", "/students/64-50005", { as: DINA })).status, 404);
    assert.equal((await call("GET", "/students/64-50005", { as: KARIM })).status, 200);
    assert.equal((await call("GET", "/students/not-an-id")).status, 400);
    assert.equal((await call("GET", "/students/64-50006")).status, 404); // a normal student
  });

  test("a student without a draft says so", async () => {
    const { status, body } = await call("GET", `/students/${S4}`);

    assert.equal(status, 404);
    assert.equal(body.code, "NO_SCHEDULE");
  });

  test("the overview lists the chosen courses and the components each one needs", async () => {
    const { body } = await call("GET", `/students/${S1}`);

    assert.equal(body.editable, true);
    assert.equal(body.schedule.status, "Draft");
    assert.deepEqual(body.progress, { assigned: 0, required: 5 });

    const byCode = Object.fromEntries(body.courses.map((c) => [c.code, c]));
    assert.deepEqual(byCode["CSEN 501"].components.map((c) => c.type), ["Lecture", "Tutorial"]);
    assert.deepEqual(byCode["MATH 501"].components.map((c) => c.type), ["Lecture"]);
    assert.deepEqual(byCode["CSEN 502"].components.map((c) => c.type), ["Lecture", "Lab"]);
    assert.ok(body.courses.every((c) => c.complete === false));
  });

  test("Req 75: a course shows its groups with capacity and remaining seats", async () => {
    const { status, body } = await call("GET", slotsUrl(S1, f.csen));

    assert.equal(status, 200);
    assert.equal(body.course.code, "CSEN 501");

    const lecture = body.components.find((c) => c.type === "Lecture");
    assert.deepEqual(lecture.groups.map((g) => [g.groupNumber, g.capacity, g.remaining, g.full]), [
      [1, 30, 20, false],
      [2, 30, 20, false],
    ]);

    const tutorial = body.components.find((c) => c.type === "Tutorial");
    assert.deepEqual(tutorial.groups.map((g) => [g.groupNumber, g.remaining]), [[1, 1], [2, 20]]);
    assert.equal(tutorial.groups[0].meetings[0].room, "C3.101");
  });

  test("a course that is not in the student's schedule is not found", async () => {
    const other = await Course.create({ code: "PHYS 101", name: "Physics", creditHours: 4, lectureHours: 2 });

    assert.equal((await call("GET", slotsUrl(S1, other))).status, 404);
    assert.equal((await call("POST", slotsUrl(S1, other), { body: { type: "Lecture", groupNumber: 1 } })).status, 404);
  });

  test("Req 76: assigning a group takes one seat and adds the slot to the draft", async () => {
    const { status, body } = await call("POST", slotsUrl(S1, f.csen), { body: { type: "Lecture", groupNumber: 1 } });

    assert.equal(status, 201);
    assert.match(body.message, /CSEN 501 lecture group 1/);
    assert.equal(await seats(f.s.csenL1), 11);

    const schedule = await scheduleOf(f.students[0]);
    assert.deepEqual(schedule.slots.map(String), [String(f.s.csenL1._id)]);

    const overview = (await call("GET", `/students/${S1}`)).body;
    assert.deepEqual(overview.progress, { assigned: 1, required: 5 });
    assert.equal(overview.courses.find((c) => c.code === "CSEN 501").components[0].assigned.groupNumber, 1);
  });

  test("a component can only be assigned once: use change instead", async () => {
    const { status, body } = await call("POST", slotsUrl(S1, f.csen), { body: { type: "Lecture", groupNumber: 2 } });

    assert.equal(status, 409);
    assert.equal(body.code, "ALREADY_ASSIGNED");
    assert.equal(await seats(f.s.csenL2), 10);
  });

  test("an overlapping slot is refused, and no seat is taken", async () => {
    const { status, body } = await call("POST", slotsUrl(S1, f.math), { body: { type: "Lecture", groupNumber: 1 } });

    assert.equal(status, 409);
    assert.equal(body.code, "SLOT_CLASH");
    assert.match(body.message, /overlaps CSEN 501 lecture group 1/);
    assert.equal(body.clashes.length, 1);
    assert.equal(await seats(f.s.mathL1), 0);
  });

  test("the group list warns about the clash before anyone tries", async () => {
    const { body } = await call("GET", slotsUrl(S1, f.math));
    const groups = body.components[0].groups;

    assert.equal(groups.find((g) => g.groupNumber === 1).clashes.length, 1);
    assert.equal(groups.find((g) => g.groupNumber === 2).clashes.length, 0);
  });

  test("a group that does not clash can be assigned", async () => {
    const { status } = await call("POST", slotsUrl(S1, f.math), { body: { type: "Lecture", groupNumber: 2 } });

    assert.equal(status, 201);
    assert.equal(await seats(f.s.mathL2), 1);
  });

  test("a group that meets twice a week takes a seat in both meetings", async () => {
    const { status } = await call("POST", slotsUrl(S1, f.net), { body: { type: "Lecture", groupNumber: 1 } });

    assert.equal(status, 201);
    assert.equal(await seats(f.s.netL1a), 1);
    assert.equal(await seats(f.s.netL1b), 1);

    const schedule = await scheduleOf(f.students[0]);
    assert.equal(schedule.slots.length, 4);
  });

  test("Req 77: changing a group gives the old seat back and takes the new one", async () => {
    const { status, body } = await call("PATCH", slotsUrl(S1, f.csen, "Lecture"), { body: { groupNumber: 2 } });

    assert.equal(status, 200);
    assert.match(body.message, /moved to group 2/);
    assert.equal(await seats(f.s.csenL1), 10);
    assert.equal(await seats(f.s.csenL2), 11);

    const ids = (await scheduleOf(f.students[0])).slots.map(String);
    assert.ok(ids.includes(String(f.s.csenL2._id)));
    assert.ok(!ids.includes(String(f.s.csenL1._id)));
  });

  test("a change is compared with the rest of the schedule, not with the group it replaces", async () => {
    // lecture 2 (Sunday) is assigned now, so MATH group 1 (Saturday 09:00) no longer clashes
    const { status } = await call("PATCH", slotsUrl(S1, f.math, "Lecture"), { body: { groupNumber: 1 } });

    assert.equal(status, 200);
    assert.equal(await seats(f.s.mathL1), 1);
    assert.equal(await seats(f.s.mathL2), 0);
  });

  test("a change that would overlap is refused and nothing moves", async () => {
    // lecture group 1 is Saturday 08:15-09:45 and MATH group 1 is Saturday 09:00-10:30
    const { status, body } = await call("PATCH", slotsUrl(S1, f.csen, "Lecture"), { body: { groupNumber: 1 } });

    assert.equal(status, 409);
    assert.equal(body.code, "SLOT_CLASH");
    assert.equal(await seats(f.s.csenL1), 10);
    assert.equal(await seats(f.s.csenL2), 11);
  });

  test("changing to the same group, or when nothing is assigned, is refused", async () => {
    assert.equal((await call("PATCH", slotsUrl(S1, f.csen, "Lecture"), { body: { groupNumber: 2 } })).body.code, "SAME_GROUP");
    assert.equal((await call("PATCH", slotsUrl(S1, f.csen, "Tutorial"), { body: { groupNumber: 2 } })).body.code, "NOT_ASSIGNED");
  });

  test("Req 78: removing a group frees every seat it held", async () => {
    const { status } = await call("DELETE", slotsUrl(S1, f.net, "Lecture"));

    assert.equal(status, 200);
    assert.equal(await seats(f.s.netL1a), 0);
    assert.equal(await seats(f.s.netL1b), 0);

    const ids = (await scheduleOf(f.students[0])).slots.map(String);
    assert.ok(!ids.includes(String(f.s.netL1a._id)) && !ids.includes(String(f.s.netL1b._id)));
  });

  test("nothing assigned means nothing to remove", async () => {
    const { status, body } = await call("DELETE", slotsUrl(S1, f.net, "Lecture"));

    assert.equal(status, 409);
    assert.equal(body.code, "NOT_ASSIGNED");
    assert.equal(await seats(f.s.netL1a), 0);
  });

  test("a schedule that is no longer a draft cannot be edited", async () => {
    for (const [method, path, body] of [
      ["POST", slotsUrl(S3, f.csen), { type: "Lecture", groupNumber: 1 }],
      ["PATCH", slotsUrl(S3, f.csen, "Lecture"), { groupNumber: 2 }],
      ["DELETE", slotsUrl(S3, f.csen, "Lecture"), undefined],
    ]) {
      const result = await call(method, path, { body });

      assert.equal(result.status, 409, method);
      assert.equal(result.body.code, "SCHEDULE_LOCKED", method);
    }

    assert.equal((await call("GET", `/students/${S3}`)).body.editable, false);
  });

  test("wrong input gets a clear answer", async () => {
    assert.equal((await call("POST", slotsUrl(S2, f.csen), { body: { type: "Seminar", groupNumber: 1 } })).body.code, "INVALID_TYPE");
    assert.equal((await call("POST", slotsUrl(S2, f.csen), { body: { type: "Lecture", groupNumber: "x" } })).body.code, "INVALID_GROUP");
    assert.equal((await call("POST", slotsUrl(S2, f.csen), { body: { type: "Lecture", groupNumber: 99 } })).body.code, "GROUP_NOT_FOUND");
    // MATH 501 has no tutorial hours
    assert.equal((await call("POST", slotsUrl(S2, f.math), { body: { type: "Tutorial", groupNumber: 1 } })).body.code, "COMPONENT_NOT_NEEDED");
  });

  test("a full group is refused and the seat count stays put", async () => {
    await Slot.updateOne({ _id: f.s.csenT1._id }, { assignedCount: 2 });

    const { status, body } = await call("POST", slotsUrl(S2, f.csen), { body: { type: "Tutorial", groupNumber: 1 } });

    assert.equal(status, 409);
    assert.equal(body.code, "GROUP_FULL");
    assert.equal(await seats(f.s.csenT1), 2);

    const groups = (await call("GET", slotsUrl(S2, f.csen))).body.components.find((c) => c.type === "Tutorial").groups;
    assert.equal(groups[0].full, true);
    assert.equal(groups[0].remaining, 0);

    await Slot.updateOne({ _id: f.s.csenT1._id }, { assignedCount: 1 });
  });

  test("two people going for the last seat: exactly one gets it", async () => {
    // tutorial group 1 has capacity 2 and 1 taken, so one seat is left
    const [first, second] = await Promise.all([
      call("POST", slotsUrl(S1, f.csen), { body: { type: "Tutorial", groupNumber: 1 } }),
      call("POST", slotsUrl(S2, f.csen), { body: { type: "Tutorial", groupNumber: 1 }, as: COORD }),
    ]);

    assert.deepEqual([first.status, second.status].sort(), [201, 409]);
    assert.equal(await seats(f.s.csenT1), 2);

    const lost = [first, second].find((r) => r.status === 409);
    assert.equal(lost.body.code, "GROUP_FULL");

    // the schedule that lost has no tutorial and holds no seat
    const holders = await StudentSchedule.countDocuments({ slots: f.s.csenT1._id });
    assert.equal(holders, 1);
  });
});
