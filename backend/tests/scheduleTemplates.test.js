import { after, before, describe, test } from "node:test";
import assert from "node:assert/strict";
import express from "express";
import mongoose from "mongoose";
import { MongoMemoryServer } from "mongodb-memory-server";

import Course from "../models/Course.js";
import AcademicTerm from "../models/AcademicTerm.js";
import CourseOffering from "../models/CourseOffering.js";
import Slot from "../models/Slot.js";
import ScheduleTemplate from "../models/ScheduleTemplate.js";
import scheduleTemplateRoutes from "../routes/scheduleTemplateRoutes.js";

const DAY = 24 * 60 * 60 * 1000;

describe("schedule templates built from course offerings (Reqs 28, 29)", { concurrency: false }, () => {
  let mongo;
  let server;
  let baseUrl;
  let f;

  async function request(method, body) {
    const response = await fetch(`${baseUrl}/api/schedule-templates`, {
      method,
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });

    return { status: response.status, body: await response.json() };
  }

  async function offeringWithSlots(code, published, slotSpecs) {
    const course = await Course.create({
      code,
      name: code,
      creditHours: 6,
      curriculum: [{ major: "CS", semester: 5 }],
      offeringSeason: ["Winter"],
      lectureHours: 2,
      tutorialHours: 2,
    });
    const offering = await CourseOffering.create({
      course: course._id,
      term: f.term._id,
      instructors: ["Dr. A"],
      eligibleGroups: [{ major: "CS", semester: 5 }],
      published,
    });
    const slots = [];

    for (const spec of slotSpecs) {
      slots.push(
        await Slot.create({
          offering: offering._id,
          course: course._id,
          term: f.term._id,
          startTime: "08:15",
          endTime: "09:45",
          maxCapacity: 25,
          assignedCount: 0,
          groupNumber: 1,
          ...spec,
        })
      );
    }

    return { offering, slots };
  }

  const body = (slots, extra = {}) => ({
    term: f.term._id,
    major: "CS",
    semester: 5,
    groupNumber: 1,
    slots: slots.map((s) => s._id),
    ...extra,
  });

  before(async () => {
    mongo = await MongoMemoryServer.create();
    await mongoose.connect(mongo.getUri());

    const start = new Date(Date.now() + 30 * DAY);
    const at = (d) => new Date(start.getTime() + d * DAY);
    const term = await AcademicTerm.create({
      academicYear: "2030/2031",
      season: "Winter",
      termStart: start,
      termEnd: at(120),
      teachingStart: at(7),
      teachingEnd: at(110),
      advisingDeadline: at(20),
      swapDeadline: at(25),
    });

    f = { term };
    f.a = await offeringWithSlots("AAA 501", true, [
      { type: "Lecture", day: "Saturday", room: "H1" },
      { type: "Tutorial", groupNumber: 1, day: "Sunday", room: "T1" },
      { type: "Tutorial", groupNumber: 2, day: "Sunday", room: "T2", startTime: "10:00", endTime: "11:30" },
    ]);
    f.b = await offeringWithSlots("BBB 501", true, [
      { type: "Lecture", day: "Saturday", room: "H2" },
      { type: "Lecture", groupNumber: 2, day: "Monday", room: "H3", maxCapacity: 1, assignedCount: 1 },
      { type: "Lecture", groupNumber: 3, day: "Tuesday", room: "H4", startTime: "10:00", endTime: "11:30" },
    ]);
    f.d = await offeringWithSlots("DDD 501", true, [
      { type: "Lecture", day: "Thursday", room: "H6" },
      { type: "Tutorial", groupNumber: 1, lectureGroup: 1, day: "Thursday", room: "T6", startTime: "10:00", endTime: "11:30" },
      { type: "Tutorial", groupNumber: 2, lectureGroup: 2, day: "Thursday", room: "T7", startTime: "11:45", endTime: "13:15" },
    ]);
    f.hidden = await offeringWithSlots("CCC 501", false, [{ type: "Lecture", day: "Wednesday", room: "H5" }]);

    const app = express();
    app.use(express.json());
    app.use((req, res, next) => {
      req.user = { _id: new mongoose.Types.ObjectId(), role: "coordinator" };
      next();
    });
    app.use("/api/schedule-templates", scheduleTemplateRoutes);
    server = app.listen(0);
    await new Promise((resolve) => server.once("listening", resolve));
    baseUrl = `http://127.0.0.1:${server.address().port}`;
  });

  after(async () => {
    server?.close();
    await mongoose.disconnect();
    await mongo?.stop();
  });

  test("a template cannot use a slot from an unpublished offering", async () => {
    const { status, body: res } = await request("POST", body(f.hidden.slots));
    assert.equal(status, 400);
    assert.match(res.message, /published course offerings/);
  });

  test("a template rejects overlapping slots", async () => {
    const { status, body: res } = await request("POST", body([f.a.slots[0], f.b.slots[0]]));
    assert.equal(status, 400);
    assert.match(res.message, /Schedule conflict/);
  });

  test("a template rejects a slot with no seats left", async () => {
    const { status, body: res } = await request("POST", body([f.a.slots[0], f.b.slots[1]]));
    assert.equal(status, 400);
    assert.match(res.message, /maximum capacity/);
  });

  test("a template rejects two groups of the same course component", async () => {
    const { status, body: res } = await request("POST", body([f.a.slots[1], f.a.slots[2]]));
    assert.equal(status, 400);
    assert.match(res.message, /Only one tutorial number/);
  });

  test("tutorials of different courses must have the same tutorial number", async () => {
    // AAA tutorial 1 (Sunday) with DDD tutorial 2 (Thursday): different numbers
    const { status, body: res } = await request("POST", body([f.a.slots[1], f.d.slots[2]]));
    assert.equal(status, 400);
    assert.match(res.message, /Only one tutorial number/);
  });

  test("a course's lecture and tutorial in one template must come from the same lecture group", async () => {
    const wrong = await request("POST", body([f.d.slots[0], f.d.slots[2]]));
    assert.equal(wrong.status, 400);
    assert.match(wrong.body.message, /cannot mix lecture groups/);

    const right = await request("POST", body([f.d.slots[0], f.d.slots[1]], { groupNumber: 1 }));
    assert.equal(right.status, 201);
    await ScheduleTemplate.deleteOne({ _id: right.body.template._id });
  });

  test("a valid template is created, and updating can swap in another group", async () => {
    const created = await request("POST", body([f.a.slots[0], f.b.slots[2]]));
    assert.equal(created.status, 201);

    const duplicate = await request("POST", body([f.a.slots[0]]));
    assert.equal(duplicate.status, 409);

    const updated = await request("PATCH", body([f.a.slots[0], f.a.slots[1], f.b.slots[2]]));
    assert.equal(updated.status, 200);
    assert.equal(updated.body.template.slots.length, 3);
    assert.equal(await ScheduleTemplate.countDocuments(), 1);

    const full = await request("PATCH", body([f.a.slots[0], f.b.slots[1]]));
    assert.equal(full.status, 400);
  });
});
