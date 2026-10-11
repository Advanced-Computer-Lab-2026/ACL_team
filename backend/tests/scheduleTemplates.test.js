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

  test("a template's tutorials and labs share one number: tutorial 2 goes with lab 2", async () => {
    const lab = (groupNumber, day, room) =>
      Slot.create({
        offering: f.a.offering._id,
        course: f.a.slots[0].course,
        term: f.term._id,
        type: "Lab",
        groupNumber,
        lectureGroup: 1,
        day,
        startTime: "08:15",
        endTime: "09:45",
        room,
        maxCapacity: 25,
      });
    const lab1 = await lab(1, "Monday", "LAB-1");
    const lab2 = await lab(2, "Tuesday", "LAB-2");

    // Tutorial 1 (Sunday) with lab 2 is a mismatch
    const mismatch = await request("POST", body([f.a.slots[1], lab2]));
    assert.equal(mismatch.status, 400);
    assert.match(mismatch.body.message, /Tutorial 1 and Lab 2 do not match/);

    // Tutorial 1 with lab 1 is fine
    const match = await request("POST", body([f.a.slots[1], lab1]));
    assert.equal(match.status, 201);
    await ScheduleTemplate.deleteOne({ _id: match.body.template._id });
  });

  test("a lecture group can have several templates, one per tutorial number", async () => {
    const lecture = f.d.slots[0];
    const tutorial1 = f.d.slots[1]; // tutorial 1 of lecture group 1
    const tutorial2 = await Slot.create({
      offering: f.d.offering._id,
      course: lecture.course,
      term: f.term._id,
      type: "Tutorial",
      groupNumber: 2,
      lectureGroup: 1,
      day: "Wednesday",
      startTime: "08:15",
      endTime: "09:45",
      room: "T8",
      maxCapacity: 25,
    });

    const first = await request("POST", body([lecture, tutorial1], { groupNumber: 7 }));
    const second = await request("POST", body([lecture, tutorial2], { groupNumber: 7 }));
    assert.equal(first.status, 201);
    assert.equal(first.body.template.tutorialNumber, 1);
    assert.equal(second.status, 201);
    assert.equal(second.body.template.tutorialNumber, 2);
    assert.equal(await ScheduleTemplate.countDocuments({ groupNumber: 7 }), 2);

    // The same tutorial number twice is still a duplicate
    const duplicate = await request("POST", body([lecture, tutorial1], { groupNumber: 7 }));
    assert.equal(duplicate.status, 409);
    assert.match(duplicate.body.message, /tutorial 1 already exists/);

    // Updating needs to say which one when the group has several
    const ambiguous = await request("PATCH", body([lecture, tutorial1], { groupNumber: 7 }));
    assert.equal(ambiguous.status, 400);
    assert.match(ambiguous.body.message, /tutorialNumber/);

    const updated = await request("PATCH", body([lecture, tutorial1], { groupNumber: 7, tutorialNumber: 1 }));
    assert.equal(updated.status, 200);

    // Swapping tutorial 1's template onto tutorial 2's slots would clash with the other template
    const clash = await request("PATCH", body([lecture, tutorial2], { groupNumber: 7, tutorialNumber: 1 }));
    assert.equal(clash.status, 409);

    await ScheduleTemplate.deleteMany({ groupNumber: 7 });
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

  describe("readiness and publishing", () => {
    const dmet = (slots, extra = {}) => ({
      term: undefined,
      major: "DMET",
      semester: 3,
      groupNumber: 1,
      slots: slots.map((s) => s._id),
      ...extra,
    });

    async function readiness(slots) {
      const query = new URLSearchParams({
        term: String(f.term._id),
        major: "DMET",
        semester: "3",
        slots: slots.map((s) => s._id).join(","),
      });
      const response = await fetch(`${baseUrl}/api/schedule-templates/readiness?${query}`);

      return { status: response.status, body: await response.json() };
    }

    test("a complete DMET semester 3 template can be published, an incomplete one only saved as a draft", async () => {
      const course = await Course.create({
        code: "EEE 301",
        name: "Electronics",
        creditHours: 2,
        curriculum: [{ major: "DMET", semester: 3 }],
        lectureHours: 2,
      });
      const offering = await CourseOffering.create({
        course: course._id,
        term: f.term._id,
        instructors: ["Dr. E"],
        eligibleGroups: [{ major: "DMET", semester: 3 }],
        published: true,
      });
      const lecture = await Slot.create({
        offering: offering._id,
        course: course._id,
        term: f.term._id,
        type: "Lecture",
        groupNumber: 1,
        day: "Monday",
        startTime: "08:15",
        endTime: "09:45",
        room: "E1",
        maxCapacity: 25,
      });

      const ready = await readiness([lecture]);
      assert.equal(ready.status, 200);
      assert.equal(ready.body.complete, true);
      assert.equal(ready.body.courses[0].code, "EEE 301");

      const published = await request("POST", { ...dmet([lecture], { published: true }), term: f.term._id });
      assert.equal(published.status, 201);

      // A new course of the same semester has no published offering yet
      await Course.create({
        code: "FFF 301",
        name: "No offering yet",
        creditHours: 2,
        curriculum: [{ major: "DMET", semester: 3 }],
        lectureHours: 2,
      });

      const gaps = await readiness([lecture]);
      assert.equal(gaps.body.complete, false);
      assert.match(gaps.body.courses.find((c) => c.code === "FFF 301").missing[0], /no published offering/);

      // A published offering for the wrong major, and one that is not published yet, say so
      const wrongMajor = await Course.create({
        code: "GGG 301",
        name: "Wrong major",
        creditHours: 2,
        curriculum: [{ major: "DMET", semester: 3 }],
        lectureHours: 2,
      });
      await CourseOffering.create({
        course: wrongMajor._id,
        term: f.term._id,
        instructors: ["Dr. G"],
        eligibleGroups: [{ major: "CS", semester: 3 }],
        published: true,
      });
      const draftCourse = await Course.create({
        code: "HHH 301",
        name: "Not published",
        creditHours: 2,
        curriculum: [{ major: "DMET", semester: 3 }],
        lectureHours: 2,
      });
      await CourseOffering.create({
        course: draftCourse._id,
        term: f.term._id,
        instructors: ["Dr. H"],
        eligibleGroups: [{ major: "DMET", semester: 3 }],
        published: false,
      });

      const reasons = (await readiness([lecture])).body.courses;
      assert.match(reasons.find((c) => c.code === "GGG 301").missing[0], /not eligible for DMET semester 3/);
      assert.match(reasons.find((c) => c.code === "HHH 301").missing[0], /not published yet/);

      const blocked = await request("POST", {
        ...dmet([lecture], { published: true, groupNumber: 2 }),
        term: f.term._id,
      });
      assert.equal(blocked.status, 400);
      assert.match(blocked.body.message, /FFF 301/);

      const draft = await request("POST", { ...dmet([lecture], { groupNumber: 2 }), term: f.term._id });
      assert.equal(draft.status, 201);
      assert.equal(draft.body.template.published, false);

      // Publishing the draft is blocked for the same reason; unpublishing is not
      const publishDraft = await request("PATCH", {
        term: f.term._id,
        major: "DMET",
        semester: 3,
        groupNumber: 2,
        published: true,
      });
      assert.equal(publishDraft.status, 400);

      // An already published template can still be edited
      const edit = await request("PATCH", {
        term: f.term._id,
        major: "DMET",
        semester: 3,
        groupNumber: 1,
        slots: [lecture._id],
      });
      assert.equal(edit.status, 200);
    });
  });
});
