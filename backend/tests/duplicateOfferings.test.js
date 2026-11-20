import { after, before, describe, test } from "node:test";
import assert from "node:assert/strict";
import express from "express";
import mongoose from "mongoose";
import { MongoMemoryServer } from "mongodb-memory-server";

import Course from "../models/Course.js";
import AcademicTerm from "../models/AcademicTerm.js";
import CourseOffering from "../models/CourseOffering.js";
import Slot from "../models/Slot.js";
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
    swapDeadline: at(5),
  };
}

describe("duplicate offerings from an earlier term (Req 24)", { concurrency: false }, () => {
  let mongo;
  let server;
  let baseUrl;
  let f;

  function buildApp() {
    const app = express();
    app.use(express.json());
    app.use((req, res, next) => {
      req.user = { _id: new mongoose.Types.ObjectId(), role: req.get("x-test-role") || "administrator" };
      next();
    });
    app.use("/api/course-offerings", courseOfferingRoutes);
    return app;
  }

  async function duplicate(body, headers = {}) {
    const response = await fetch(`${baseUrl}/api/course-offerings/duplicate`, {
      method: "POST",
      headers: { "Content-Type": "application/json", ...headers },
      body: JSON.stringify(body),
    });
    const text = await response.text();

    return { status: response.status, body: text ? JSON.parse(text) : null };
  }

  const slot = (offering, term, overrides = {}) =>
    Slot.create({
      offering: offering._id,
      course: offering.course,
      term: term._id,
      type: "Lecture",
      groupNumber: 1,
      day: "Saturday",
      startTime: "08:15",
      endTime: "09:45",
      room: "H1",
      maxCapacity: 100,
      assignedCount: 0,
      ...overrides,
    });

  before(async () => {
    mongo = await MongoMemoryServer.create();
    await mongoose.connect(mongo.getUri());

    const csen = await Course.create({
      code: "CSEN 501",
      name: "Databases",
      creditHours: 6,
      curriculum: [{ major: "CS", semester: 5 }],
      offeringSeason: ["Winter", "Spring"],
      lectureHours: 4,
      tutorialHours: 2,
    });
    const math = await Course.create({
      code: "MATH 501",
      name: "Math",
      creditHours: 6,
      curriculum: [{ major: "CS", semester: 5 }],
      offeringSeason: ["Winter"],
      lectureHours: 2,
    });

    const oldWinter = await AcademicTerm.create({ academicYear: "2028/2029", season: "Winter", ...termDates(-400) });
    const newWinter = await AcademicTerm.create({ academicYear: "2030/2031", season: "Winter", ...termDates(60) });
    const newSpring = await AcademicTerm.create({ academicYear: "2030/2031", season: "Spring", ...termDates(240) });
    const started = await AcademicTerm.create({ academicYear: "2029/2030", season: "Winter", ...termDates(-5) });

    // The source term: a published, partly filled offering with a lecture and a tutorial
    const csenOld = await CourseOffering.create({
      course: csen._id,
      term: oldWinter._id,
      instructors: ["Dr. Salma"],
      eligibleGroups: [{ major: "CS", semester: 5 }],
      published: true,
    });
    await slot(csenOld, oldWinter, { assignedCount: 40 });
    await slot(csenOld, oldWinter, {
      type: "Tutorial",
      groupNumber: 1,
      lectureGroup: 1,
      day: "Sunday",
      startTime: "10:00",
      endTime: "11:30",
      room: "C3.101",
      maxCapacity: 25,
      assignedCount: 25,
    });

    const mathOld = await CourseOffering.create({
      course: math._id,
      term: oldWinter._id,
      instructors: ["Dr. Salma"],
      eligibleGroups: [{ major: "CS", semester: 5 }],
      published: true,
    });
    await slot(mathOld, oldWinter, { startTime: "10:00", endTime: "11:30", room: "H2" });

    // The target already offers MATH 501, in the very room and hour the copied lecture will use
    const mathNew = await CourseOffering.create({
      course: math._id,
      term: newWinter._id,
      instructors: ["Dr. Salma"],
      eligibleGroups: [{ major: "CS", semester: 5 }],
      published: true,
    });
    await slot(mathNew, newWinter);

    f = { csen, math, oldWinter, newWinter, newSpring, started, csenOld, mathNew };

    server = buildApp().listen(0);
    await new Promise((resolve) => server.once("listening", resolve));
    baseUrl = `http://127.0.0.1:${server.address().port}`;
  });

  after(async () => {
    server?.close();
    await mongoose.disconnect();
    await mongo?.stop();
  });

  test("only administrators may duplicate offerings", async () => {
    const { status } = await duplicate(
      { sourceTerm: f.oldWinter._id, targetTerm: f.newWinter._id },
      { "x-test-role": "coordinator" }
    );

    assert.equal(status, 403);
  });

  test("both terms are required and must differ", async () => {
    assert.equal((await duplicate({ sourceTerm: f.oldWinter._id })).status, 400);
    assert.equal((await duplicate({ sourceTerm: f.oldWinter._id, targetTerm: f.oldWinter._id })).status, 400);
  });

  test("the source term must be earlier than the target term", async () => {
    const { status, body } = await duplicate({ sourceTerm: f.newWinter._id, targetTerm: f.oldWinter._id });

    assert.equal(status, 400);
    assert.match(body.message, /earlier term/);
  });

  test("a target term that has already started is refused", async () => {
    const { status } = await duplicate({ sourceTerm: f.oldWinter._id, targetTerm: f.started._id });

    assert.equal(status, 409);
  });

  test("a dry run previews the copy without writing anything", async () => {
    const before = await CourseOffering.countDocuments({ term: f.newWinter._id });
    const { status, body } = await duplicate({
      sourceTerm: f.oldWinter._id,
      targetTerm: f.newWinter._id,
      dryRun: true,
    });

    assert.equal(status, 200);
    assert.equal(body.dryRun, true);
    assert.equal(body.created.length, 1);
    assert.equal(body.created[0].slots, 2);
    assert.deepEqual(body.created[0].instructors, ["Dr. Salma"]);
    assert.equal(body.skipped.length, 1);
    assert.equal(await CourseOffering.countDocuments({ term: f.newWinter._id }), before);
  });

  test("copies the structure as unpublished drafts with empty seats and skips what exists", async () => {
    const { status, body } = await duplicate({ sourceTerm: f.oldWinter._id, targetTerm: f.newWinter._id });

    assert.equal(status, 201);
    assert.equal(body.created.length, 1);
    assert.match(body.created[0].course, /CSEN 501/);
    assert.equal(body.created[0].slots, 2);

    // MATH 501 already exists in the target: skipped, never overwritten
    assert.equal(body.skipped.length, 1);
    assert.match(body.skipped[0].reason, /Already has an offering/);

    const copy = await CourseOffering.findById(body.created[0].offeringId).lean();
    assert.equal(copy.published, false);
    assert.equal(String(copy.term), String(f.newWinter._id));
    assert.deepEqual(copy.instructors, ["Dr. Salma"]);
    assert.deepEqual(copy.eligibleGroups, [{ major: "CS", semester: 5 }]);

    const slots = await Slot.find({ offering: copy._id }).sort({ type: 1 }).lean();
    assert.equal(slots.length, 2);

    for (const s of slots) {
      assert.equal(s.assignedCount, 0);
      assert.equal(String(s.term), String(f.newWinter._id));
    }

    const lecture = slots.find((s) => s.type === "Lecture");
    assert.equal(lecture.maxCapacity, 100);
    assert.equal(lecture.day, "Saturday");
    assert.equal(lecture.room, "H1");

    const tutorial = slots.find((s) => s.type === "Tutorial");
    assert.equal(tutorial.maxCapacity, 25);
    assert.equal(tutorial.lectureGroup, 1);
    assert.equal(tutorial.startTime, "10:00");
  });

  test("the source offerings and their seat counts are left untouched", async () => {
    const source = await Slot.find({ offering: f.csenOld._id }).sort({ type: 1 }).lean();

    assert.deepEqual(source.map((s) => s.assignedCount).sort(), [25, 40]);
    assert.equal((await CourseOffering.findById(f.csenOld._id).lean()).published, true);
  });

  test("room and instructor clashes with the target term are flagged, not hidden", async () => {
    const { body } = await duplicate({ sourceTerm: f.oldWinter._id, targetTerm: f.newWinter._id });

    // The second run copies nothing, so look at the earlier copy through a fresh conflicts check
    assert.equal(body.created.length, 0);

    const response = await fetch(`${baseUrl}/api/course-offerings/conflicts?term=${f.newWinter._id}`);
    const conflicts = await response.json();
    const kinds = conflicts.conflicts.map((c) => c.kind);

    assert.ok(kinds.includes("room"));
    assert.ok(kinds.includes("instructor"));
  });

  test("the copy response reports the clashes it caused", async () => {
    // Remove the copy and copy again so this call is the one that creates it
    await Slot.deleteMany({ term: f.newWinter._id, course: f.csen._id });
    await CourseOffering.deleteOne({ term: f.newWinter._id, course: f.csen._id });

    const { status, body } = await duplicate({ sourceTerm: f.oldWinter._id, targetTerm: f.newWinter._id });

    assert.equal(status, 201);
    assert.equal(body.created.length, 1);
    assert.ok(body.conflictCount >= 2);
    assert.ok(body.conflicts.some((c) => c.kind === "room"));
    assert.ok(body.conflicts.some((c) => c.kind === "instructor"));
  });

  test("a dry run previews the clashes before anything is copied", async () => {
    await Slot.deleteMany({ term: f.newWinter._id, course: f.csen._id });
    await CourseOffering.deleteOne({ term: f.newWinter._id, course: f.csen._id });

    const { status, body } = await duplicate({ sourceTerm: f.oldWinter._id, targetTerm: f.newWinter._id, dryRun: true });

    assert.equal(status, 200);
    assert.equal(body.created.length, 1);
    assert.ok(body.conflictCount >= 2, "the preview must show the room and instructor clash the copy would cause");
    assert.ok(body.created[0].clashes >= 2);
    assert.equal(await CourseOffering.countDocuments({ term: f.newWinter._id, course: f.csen._id }), 0, "a dry run writes nothing");
  });

  test("with onConflict skip, a course that would clash is left out and the reason is listed", async () => {
    const dry = await duplicate({ sourceTerm: f.oldWinter._id, targetTerm: f.newWinter._id, dryRun: true, onConflict: "skip" });
    const skippedCsen = dry.body.skipped.find((item) => item.course.startsWith("CSEN 501"));

    assert.equal(dry.body.created.length, 0);
    assert.ok(skippedCsen, "CSEN 501 would clash, so it is skipped");
    assert.match(skippedCsen.reason, /clash/i);
    assert.equal(dry.body.conflictCount, 0);

    const real = await duplicate({ sourceTerm: f.oldWinter._id, targetTerm: f.newWinter._id, onConflict: "skip" });

    assert.equal(real.status, 201);
    assert.equal(real.body.created.length, 0);
    assert.equal(real.body.conflictCount, 0);
    assert.equal(await CourseOffering.countDocuments({ term: f.newWinter._id, course: f.csen._id }), 0);

    // Put the copy back the default way, so the tests after this one see the state they expect
    const back = await duplicate({ sourceTerm: f.oldWinter._id, targetTerm: f.newWinter._id });

    assert.equal(back.body.created.length, 1);
  });

  test("running it twice copies nothing the second time", async () => {
    const { body } = await duplicate({ sourceTerm: f.oldWinter._id, targetTerm: f.newWinter._id });

    assert.equal(body.created.length, 0);
    assert.equal(body.skipped.length, 2);
  });

  test("copying between two different seasons is refused with one message and no list of skipped courses", async () => {
    const { status, body } = await duplicate({ sourceTerm: f.oldWinter._id, targetTerm: f.newSpring._id });

    assert.equal(status, 400);
    assert.equal(body.code, "DIFFERENT_SEASONS");
    assert.match(body.message, /cannot be copied between different seasons/);
    assert.equal(body.skipped, undefined);
    assert.equal(body.created, undefined);

    // nothing was copied, not even as a preview
    assert.equal(await CourseOffering.countDocuments({ term: f.newSpring._id }), 0);
    const preview = await duplicate({ sourceTerm: f.oldWinter._id, targetTerm: f.newSpring._id, dryRun: true });
    assert.equal(preview.status, 400);
  });
});
