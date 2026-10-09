import { after, before, describe, test } from "node:test";
import assert from "node:assert/strict";
import express from "express";
import mongoose from "mongoose";
import { MongoMemoryServer } from "mongodb-memory-server";

import Course from "../models/Course.js";
import AcademicTerm from "../models/AcademicTerm.js";
import CourseOffering from "../models/CourseOffering.js";
import Slot from "../models/Slot.js";
import StudentSchedule from "../models/StudentSchedule.js";
import courseOfferingRoutes from "../routes/courseOfferingRoutes.js";

const DAY = 24 * 60 * 60 * 1000;

function termDates(startOffsetDays) {
  const start = new Date(Date.now() + startOffsetDays * DAY);
  const at = (days) => new Date(start.getTime() + days * DAY);

  return {
    termStart: start,
    termEnd: at(120),
    teachingStart: at(7),
    teachingEnd: at(110),
    advisingDeadline: at(20),
    swapDeadline: at(25),
  };
}

const slotBody = (overrides = {}) => ({
  type: "Lecture",
  groupNumber: 1,
  day: "Saturday",
  startTime: "08:15",
  endTime: "09:45",
  room: "H1",
  ...overrides,
});

describe("course offerings (Reqs 22, 23, 25, 26, 27)", { concurrency: false }, () => {
  let mongo;
  let server;
  let baseUrl;
  let f;

  function buildApp() {
    const app = express();
    app.use(express.json());
    app.use((req, res, next) => {
      req.user = { _id: new mongoose.Types.ObjectId(), role: "administrator" };
      next();
    });
    app.use("/api/course-offerings", courseOfferingRoutes);
    return app;
  }

  async function request(method, path, body) {
    const response = await fetch(`${baseUrl}${path}`, {
      method,
      headers: body === undefined ? undefined : { "Content-Type": "application/json" },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    const text = await response.text();

    return { status: response.status, body: text ? JSON.parse(text) : null };
  }

  const createOffering = (overrides = {}) =>
    request("POST", "/api/course-offerings", {
      course: f.csen._id,
      term: f.winter._id,
      instructors: ["Dr. Salma"],
      eligibleGroups: [{ major: "CS", semester: 5 }],
      slots: [slotBody()],
      ...overrides,
    });

  before(async () => {
    mongo = await MongoMemoryServer.create();
    await mongoose.connect(mongo.getUri());

    const csen = await Course.create({
      code: "CSEN 501",
      name: "Databases",
      creditHours: 6,
      curriculum: [{ major: "CS", semester: 5 }, { major: "CS", semester: 6 }],
      offeringSeason: ["Winter", "Spring"],
      lectureHours: 4,
      tutorialHours: 2,
    });
    const springOnly = await Course.create({
      code: "CSEN 602",
      name: "Spring only",
      creditHours: 6,
      curriculum: [{ major: "CS", semester: 6 }],
      offeringSeason: ["Spring"],
      lectureHours: 2,
    });
    const math = await Course.create({
      code: "MATH 501",
      name: "Math",
      creditHours: 6,
      curriculum: [{ major: "CS", semester: 5 }],
      offeringSeason: ["Winter"],
      lectureHours: 2,
    });

    const winter = await AcademicTerm.create({ academicYear: "2030/2031", season: "Winter", ...termDates(30) });
    const spring = await AcademicTerm.create({ academicYear: "2030/2031", season: "Spring", ...termDates(200) });
    const started = await AcademicTerm.create({ academicYear: "2020/2021", season: "Winter", ...termDates(-10) });

    f = { csen, springOnly, math, winter, spring, started };

    server = buildApp().listen(0);
    await new Promise((resolve) => server.once("listening", resolve));
    baseUrl = `http://127.0.0.1:${server.address().port}`;
  });

  after(async () => {
    server?.close();
    await mongoose.disconnect();
    await mongo?.stop();
  });

  test("creates an unpublished offering with the default capacity and zero assigned students", async () => {
    const { status, body } = await createOffering();

    assert.equal(status, 201);
    assert.equal(body.offering.published, false);
    assert.equal(body.offering.slots.length, 1);
    assert.equal(body.offering.slots[0].maxCapacity, 120);
    assert.equal(body.offering.slots[0].assignedCount, 0);
    assert.equal(body.offering.slots[0].remainingCapacity, 120);
    f.offering = body.offering;
  });

  test("the same course cannot be offered twice in one term", async () => {
    const { status } = await createOffering();
    assert.equal(status, 409);
  });

  test("offerings cannot be created for a term that has already started", async () => {
    const { status, body } = await createOffering({ term: f.started._id });

    assert.equal(status, 400);
    assert.match(body.message, /already started/);
  });

  test("a course not taught in the term's season is rejected", async () => {
    const { status, body } = await createOffering({
      course: f.springOnly._id,
      eligibleGroups: [{ major: "CS", semester: 6 }],
    });

    assert.equal(status, 400);
    assert.match(body.message, /only taught in Spring/);
  });

  test("an even semester cannot be eligible in a Winter term", async () => {
    const { status, body } = await createOffering({
      course: f.math._id,
      eligibleGroups: [{ major: "CS", semester: 6 }],
    });

    assert.equal(status, 400);
  });

  test("the same group cannot meet twice at the same time in one offering", async () => {
    // CSEN 501 allows 2 lecture slots per group, so only the overlap can fail
    const { status, body } = await createOffering({
      term: f.spring._id,
      eligibleGroups: [{ major: "CS", semester: 6 }],
      slots: [slotBody({ room: "A1" }), slotBody({ room: "A2" })],
    });

    assert.equal(status, 400);
    assert.match(body.message, /Duplicate|already scheduled/);
  });

  test("another offering cannot book a room that is already taken", async () => {
    const { status, body } = await createOffering({
      course: f.math._id,
      instructors: ["Dr. Other"],
      slots: [slotBody({ groupNumber: 1 })],
    });

    assert.equal(status, 409);
    assert.match(body.message, /Room H1 is already booked/);
  });

  test("an instructor cannot teach two slots at the same time", async () => {
    const { status, body } = await createOffering({
      course: f.math._id,
      instructors: ["Dr. Salma"],
      slots: [slotBody({ room: "H9" })],
    });

    assert.equal(status, 409);
    assert.match(body.message, /Instructor Dr. Salma already teaches/);
  });

  test("adding a slot works and the same group cannot be added at the same time", async () => {
    const id = f.offering._id;

    const noLectureGroup = await request("POST", `/api/course-offerings/${id}/slots`, {
      type: "Tutorial",
      groupNumber: 1,
      day: "Sunday",
      startTime: "10:00",
      endTime: "11:30",
      room: "C3.101",
    });

    assert.equal(noLectureGroup.status, 400);
    assert.match(noLectureGroup.body.message, /lecture group/);

    const ok = await request("POST", `/api/course-offerings/${id}/slots`, {
      type: "Tutorial",
      groupNumber: 1,
      lectureGroup: 1,
      day: "Sunday",
      startTime: "10:00",
      endTime: "11:30",
      room: "C3.101",
    });

    assert.equal(ok.status, 201);
    assert.equal(ok.body.slot.maxCapacity, 25);

    // Lecture group 1 already meets Saturday 08:15 and has room for a second slot
    const duplicate = await request("POST", `/api/course-offerings/${id}/slots`, slotBody({ room: "H8" }));

    assert.equal(duplicate.status, 409);
    f.tutorial = ok.body.slot;
  });

  test("editing a slot's room changes that slot and never creates a new one", async () => {
    const before = await Slot.countDocuments({ offering: f.offering._id });

    const { status, body } = await request(
      "PATCH",
      `/api/course-offerings/${f.offering._id}/slots/${f.tutorial._id}`,
      { room: "C3.999" }
    );

    assert.equal(status, 200);
    assert.equal(body.slot.room, "C3.999");
    assert.equal(String(body.slot._id), String(f.tutorial._id));
    assert.equal(await Slot.countDocuments({ offering: f.offering._id }), before);
  });

  test("more tutorial numbers than the hours suggest are allowed until they exceed the lecture group's capacity", async () => {
    // Lecture group 1 holds 120 seats and tutorial 1 already takes 25.
    // CSEN 501 has 2 tutorial hours (one tutorial), yet more numbers are accepted.
    const days = ["Monday", "Tuesday", "Wednesday"];

    for (let n = 2; n <= 4; n++) {
      const res = await request("POST", `/api/course-offerings/${f.offering._id}/slots`, {
        type: "Tutorial",
        groupNumber: n,
        lectureGroup: 1,
        day: days[n - 2],
        startTime: "11:45",
        endTime: "13:15",
        room: `T-${n}`,
        maxCapacity: 25,
      });

      assert.equal(res.status, 201, `tutorial ${n}`);
      assert.equal(res.body.slot.lectureGroup, 1);
    }

    // 4 x 25 = 100 seats so far; a fifth would make 125 > 120
    const tooMany = await request("POST", `/api/course-offerings/${f.offering._id}/slots`, {
      type: "Tutorial",
      groupNumber: 5,
      lectureGroup: 1,
      day: "Thursday",
      startTime: "11:45",
      endTime: "13:15",
      room: "T-5",
      maxCapacity: 25,
    });

    assert.equal(tooMany.status, 400);
    assert.match(tooMany.body.message, /more than the lecture group's maximum capacity/);

    // A tutorial cannot point at a lecture group that does not exist
    const noLecture = await request("POST", `/api/course-offerings/${f.offering._id}/slots`, {
      type: "Tutorial",
      groupNumber: 6,
      lectureGroup: 9,
      day: "Thursday",
      startTime: "13:45",
      endTime: "15:15",
      room: "T-6",
      maxCapacity: 25,
    });

    assert.equal(noLecture.status, 400);
    assert.match(noLecture.body.message, /does not exist yet/);
  });

  test("a slot in a group that is already at its limit can still be edited", async () => {
    // Lecture group 1 is allowed 2 slots (4 lecture hours): fill it, then edit
    const second = await request("POST", `/api/course-offerings/${f.offering._id}/slots`, slotBody({
      day: "Monday",
      room: "H2",
    }));
    assert.equal(second.status, 201);

    const third = await request("POST", `/api/course-offerings/${f.offering._id}/slots`, slotBody({
      day: "Tuesday",
      room: "H3",
    }));
    assert.equal(third.status, 400);

    const edit = await request(
      "PATCH",
      `/api/course-offerings/${f.offering._id}/slots/${second.body.slot._id}`,
      { room: "H4" }
    );
    assert.equal(edit.status, 200);
  });

  test("capacity cannot drop below the assigned count and an assigned slot cannot move", async () => {
    await Slot.updateOne({ _id: f.tutorial._id }, { assignedCount: 3 });
    const url = `/api/course-offerings/${f.offering._id}/slots/${f.tutorial._id}`;

    assert.equal((await request("PATCH", url, { maxCapacity: 2 })).status, 409);
    assert.equal((await request("PATCH", url, { day: "Monday" })).status, 409);
    assert.equal((await request("DELETE", url)).status, 409);
  });

  test("publish needs every required component, and unpublish is blocked by any schedule holding a slot", async () => {
    const id = f.offering._id;

    const published = await request("PATCH", `/api/course-offerings/${id}/publication`, { published: true });
    assert.equal(published.status, 200);
    assert.equal(published.body.offering.published, true);

    await StudentSchedule.create({
      student: new mongoose.Types.ObjectId(),
      term: f.winter._id,
      studentType: "normal",
      status: "Swap Expired",
      slots: [f.tutorial._id],
    });

    const blocked = await request("PATCH", `/api/course-offerings/${id}/publication`, { published: false });
    assert.equal(blocked.status, 409);
  });

  test("an offering with assigned students cannot be deleted", async () => {
    const { status } = await request("DELETE", `/api/course-offerings/${f.offering._id}`);
    assert.equal(status, 409);
    assert.equal(await CourseOffering.countDocuments({ _id: f.offering._id }), 1);
  });
});
