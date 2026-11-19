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
      req.user = {
        _id: new mongoose.Types.ObjectId(),
        role: req.get("x-test-role") || "administrator",
      };
      next();
    });
    app.use("/api/course-offerings", courseOfferingRoutes);
    return app;
  }

  async function request(method, path, body, extraHeaders = {}) {
    const response = await fetch(`${baseUrl}${path}`, {
      method,
      headers:
        body === undefined && Object.keys(extraHeaders).length === 0
          ? undefined
          : { ...(body === undefined ? {} : { "Content-Type": "application/json" }), ...extraHeaders },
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
      // Lecture group 2, so only the room clash applies (not the same students)
      slots: [slotBody({ groupNumber: 2 })],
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
      groupNumber: 1,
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

  test("slots of one lecture group cannot overlap, whether created together or added later", async () => {
    const url = `/api/course-offerings/${f.offering._id}/slots`;

    // A tutorial of lecture group 1 at the same time as lecture group 1 (Saturday 08:15)
    const withLecture = await request("POST", url, {
      type: "Tutorial",
      groupNumber: 5,
      lectureGroup: 1,
      day: "Saturday",
      startTime: "08:15",
      endTime: "09:45",
      room: "T-9",
      maxCapacity: 5,
    });
    assert.equal(withLecture.status, 409);
    assert.match(withLecture.body.message, /would both meet/);

    // Tutorial 5 at the same time as tutorial 1 (Sunday 10:00): a different number is a
    // different section of students, so the same slot is fine
    const withTutorial = await request("POST", url, {
      type: "Tutorial",
      groupNumber: 5,
      lectureGroup: 1,
      day: "Sunday",
      startTime: "10:00",
      endTime: "11:30",
      room: "T-10",
      maxCapacity: 5,
    });
    assert.equal(withTutorial.status, 201);
    await Slot.deleteOne({ _id: withTutorial.body.slot._id });

    // The same time is fine for another lecture group
    const otherGroup = await request("POST", url, {
      type: "Lecture",
      groupNumber: 2,
      day: "Sunday",
      startTime: "10:00",
      endTime: "11:30",
      room: "H-7",
      maxCapacity: 120,
    });
    assert.equal(otherGroup.status, 201);
    await Slot.deleteOne({ _id: otherGroup.body.slot._id });

    // Creating an offering with a clashing lecture and tutorial is rejected as a whole
    const created = await createOffering({
      term: f.spring._id,
      eligibleGroups: [{ major: "CS", semester: 6 }],
      slots: [
        slotBody({ room: "L-1" }),
        { type: "Tutorial", groupNumber: 1, lectureGroup: 1, day: "Saturday", startTime: "08:15", endTime: "09:45", room: "L-2" },
      ],
    });
    assert.equal(created.status, 409);
    assert.match(created.body.message, /would both meet/);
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

  test("a coordinator can copy a full slot into a new group, but not add other slots", async () => {
    const url = `/api/course-offerings/${f.offering._id}`;
    const coordinator = { "x-test-role": "coordinator" };
    const lectureId = f.offering.slots.find((s) => s.type === "Lecture")._id;

    // Not full yet
    const notFull = await request("POST", `${url}/overflow-group`, { slotId: lectureId }, coordinator);
    assert.equal(notFull.status, 409);
    assert.match(notFull.body.message, /still has free seats/);

    // Full: the coordinator gets a copy as the next lecture group
    await Slot.updateOne({ _id: lectureId }, { assignedCount: 120 });
    const created = await request("POST", `${url}/overflow-group`, { slotId: lectureId }, coordinator);
    assert.equal(created.status, 201);
    assert.equal(created.body.slot.groupNumber, 2);
    assert.equal(created.body.slot.maxCapacity, 120);
    assert.equal(created.body.slot.assignedCount, 0);

    // Another tutorial would push the lecture group's tutorial seats over its capacity
    await Slot.updateOne({ _id: f.tutorial._id }, { assignedCount: 25 });
    const tooMany = await request("POST", `${url}/overflow-group`, { slotId: f.tutorial._id }, coordinator);
    assert.equal(tooMany.status, 400);
    assert.match(tooMany.body.message, /more than the lecture group's maximum capacity/);

    // Everything else about offerings stays administrator-only
    const addSlot = await request("POST", `${url}/slots`, slotBody({ day: "Thursday", room: "ZZ" }), coordinator);
    assert.equal(addSlot.status, 403);

    const student = await request("POST", `${url}/overflow-group`, { slotId: lectureId }, { "x-test-role": "student" });
    assert.equal(student.status, 403);
  });

  test("numbers are created in order and lab N goes with tutorial N", async () => {
    const course = await Course.create({
      code: "LAB 201",
      name: "Lab course",
      creditHours: 6,
      curriculum: [{ major: "CS", semester: 5 }],
      offeringSeason: ["Winter"],
      lectureHours: 2,
      tutorialHours: 2,
      labHours: 2,
    });
    const lecture = slotBody({ day: "Tuesday", startTime: "10:00", endTime: "11:30", room: "LB1" });
    const tutorial = (n, day, room) => ({
      type: "Tutorial", groupNumber: n, lectureGroup: 1, day, startTime: "11:45", endTime: "13:15", room, maxCapacity: 25,
    });
    const lab = (n, day, room, lectureGroup = 1) => ({
      type: "Lab", groupNumber: n, lectureGroup, day, startTime: "13:45", endTime: "15:15", room, maxCapacity: 25,
    });
    const make = (slots) =>
      createOffering({ course: course._id, instructors: ["Dr. Lab"], eligibleGroups: [{ major: "CS", semester: 5 }], slots });

    // Tutorial 2 cannot come before tutorial 1
    const skipped = await make([lecture, tutorial(2, "Wednesday", "LB2")]);
    assert.equal(skipped.status, 400);
    assert.match(skipped.body.message, /cannot be created before tutorial 1/);

    const created = await make([lecture, tutorial(1, "Wednesday", "LB2")]);
    assert.equal(created.status, 201);
    const url = `/api/course-offerings/${created.body.offering._id}`;

    // Lab 2 before lab 1, and a lab in a lecture group that does not exist
    const labSkipped = await request("POST", `${url}/slots`, lab(2, "Thursday", "LB3"));
    assert.equal(labSkipped.status, 400);
    assert.match(labSkipped.body.message, /cannot be created before lab 1/);

    const labWrongGroup = await request("POST", `${url}/slots`, lab(1, "Thursday", "LB3", 2));
    assert.equal(labWrongGroup.status, 400);
    assert.match(labWrongGroup.body.message, /Lecture group 2 does not exist yet/);

    assert.equal((await request("POST", `${url}/slots`, lab(1, "Thursday", "LB3"))).status, 201);

    // Tutorial 2 now exists without lab 2, so the offering cannot be published yet
    assert.equal((await request("POST", `${url}/slots`, tutorial(2, "Sunday", "LB4"))).status, 201);
    const incomplete = await request("PATCH", `${url}/publication`, { published: true });
    assert.equal(incomplete.status, 409);
    assert.match(incomplete.body.message, /tutorial 2 of lecture group 1 has no lab 2/);

    assert.equal((await request("POST", `${url}/slots`, lab(2, "Monday", "LB5"))).status, 201);
    assert.equal((await request("PATCH", `${url}/publication`, { published: true })).status, 200);
  });

  test("tutorial and lab numbers continue across lecture groups", async () => {
    const course = await Course.create({
      code: "RST 301",
      name: "Continuing numbers",
      creditHours: 6,
      curriculum: [{ major: "CS", semester: 5 }],
      offeringSeason: ["Winter"],
      lectureHours: 2,
      tutorialHours: 2,
      labHours: 2,
    });
    const lecture = (n, day, room) => ({ type: "Lecture", groupNumber: n, day, startTime: "10:00", endTime: "11:30", room, maxCapacity: 120 });
    const section = (type, n, lectureGroup, day, time, room) => ({
      type, groupNumber: n, lectureGroup, day, startTime: time[0], endTime: time[1], room, maxCapacity: 25,
    });
    const tut = ["11:45", "13:15"];
    const lab = ["15:45", "17:15"];

    // Lecture group 1 has tutorials 1-2 and labs 1-2; lecture group 2 continues with 3-4
    const created = await createOffering({
      course: course._id,
      instructors: ["Dr. Restart"],
      eligibleGroups: [{ major: "CS", semester: 5 }],
      slots: [
        lecture(1, "Saturday", "R-L1"), lecture(2, "Sunday", "R-L2"),
        section("Tutorial", 1, 1, "Monday", tut, "R-T1"), section("Tutorial", 2, 1, "Tuesday", tut, "R-T2"),
        section("Tutorial", 3, 2, "Wednesday", tut, "R-T3"), section("Tutorial", 4, 2, "Thursday", tut, "R-T4"),
        section("Lab", 1, 1, "Monday", lab, "R-B1"), section("Lab", 2, 1, "Tuesday", lab, "R-B2"),
        section("Lab", 3, 2, "Wednesday", lab, "R-B3"), section("Lab", 4, 2, "Thursday", lab, "R-B4"),
      ],
    });
    assert.equal(created.status, 201);
    assert.deepEqual(
      (await Slot.distinct("groupNumber", { offering: created.body.offering._id, type: "Tutorial", lectureGroup: 2 })).sort(),
      [3, 4]
    );

    const url = `/api/course-offerings/${created.body.offering._id}`;
    assert.equal((await request("PATCH", `${url}/publication`, { published: true })).status, 200);

    // The next tutorial after 4 is 5, so tutorial 6 cannot be created before it
    const skipped = await request("POST", `${url}/slots`, section("Tutorial", 6, 2, "Saturday", tut, "R-T5"));
    assert.equal(skipped.status, 400);
    assert.match(skipped.body.message, /cannot be created before tutorial 5/);

    // Starting again at 1 in another lecture group is not how numbering works any more
    const restart = await request("POST", `${url}/slots`, section("Tutorial", 5, 2, "Saturday", tut, "R-T6"));
    assert.equal(restart.status, 201);
  });

  test("a course with no lectures is assigned to a lecture group without creating a lecture first", async () => {
    const acl = await Course.create({
      code: "ACL 201",
      name: "Advanced Computer Lab",
      creditHours: 2,
      curriculum: [{ major: "CS", semester: 5 }],
      offeringSeason: ["Winter"],
      labHours: 2,
    });
    const lab = (n, lectureGroup, day, room, capacity = 25) => ({
      type: "Lab", groupNumber: n, lectureGroup, day, startTime: "13:45", endTime: "15:15", room, maxCapacity: capacity,
    });

    // Lab 1 of lecture groups 1 and 2 with no lecture anywhere in the offering (each group restarts at 1)
    const created = await createOffering({
      course: acl._id,
      instructors: ["Dr. Acl"],
      eligibleGroups: [{ major: "CS", semester: 5 }],
      slots: [lab(1, 1, "Saturday", "ACL-1"), lab(1, 2, "Sunday", "ACL-2")],
    });
    assert.equal(created.status, 201);
    assert.deepEqual(created.body.offering.slots.map((s) => [s.groupNumber, s.lectureGroup]), [[1, 1], [1, 2]]);

    // Lab 1 of group 3 can be added, and the lab still needs a lecture group number
    const url = `/api/course-offerings/${created.body.offering._id}/slots`;
    assert.equal((await request("POST", url, lab(1, 3, "Monday", "ACL-3"))).status, 201);

    // Lecture group 1 holds 120 seats in the other subjects of CS semester 5, so the
    // labs of group 1 (25 so far) can add up to 120 but no more
    const tooMany = await request("POST", url, lab(2, 1, "Tuesday", "ACL-5", 100));
    assert.equal(tooMany.status, 400);
    assert.match(tooMany.body.message, /other subjects of this semester \(120\)/);
    assert.equal((await request("POST", url, lab(2, 1, "Tuesday", "ACL-5", 95))).status, 201);

    const noGroup = await request("POST", url, { ...lab(1, 4, "Tuesday", "ACL-4"), lectureGroup: undefined });
    assert.equal(noGroup.status, 400);
    assert.match(noGroup.body.message, /lecture group/);

    // It can be published without any lecture
    const published = await request("PATCH", `/api/course-offerings/${created.body.offering._id}/publication`, { published: true });
    assert.equal(published.status, 200);
  });

  test("a tutorial and its lab with the same number share one capacity, in either order", async () => {
    const course = await Course.create({
      code: "PAIR 301",
      name: "Paired sections",
      creditHours: 6,
      curriculum: [{ major: "CS", semester: 5 }],
      offeringSeason: ["Winter"],
      lectureHours: 2,
      tutorialHours: 2,
      labHours: 2,
    });
    const slot = (type, n, day, room, capacity) => ({
      type, groupNumber: n, ...(type === "Lecture" ? {} : { lectureGroup: 1 }),
      day, startTime: "08:15", endTime: "09:45", room, maxCapacity: capacity,
    });

    // Created together: the lab takes the tutorial's capacity (30), not its own (10)
    const created = await createOffering({
      course: course._id,
      instructors: ["Dr. Pair"],
      eligibleGroups: [{ major: "CS", semester: 5 }],
      slots: [
        slot("Lecture", 1, "Thursday", "PR-1", 120),
        slot("Lab", 1, "Tuesday", "PR-2", 10),
        slot("Tutorial", 1, "Wednesday", "PR-3", 30),
      ],
    });
    assert.equal(created.status, 201);
    const capacityOf = (type, n) =>
      created.body.offering.slots.find((s) => s.type === type && s.groupNumber === n)?.maxCapacity;
    assert.equal(capacityOf("Tutorial", 1), 30);
    assert.equal(capacityOf("Lab", 1), 30);

    const url = `/api/course-offerings/${created.body.offering._id}`;

    // Lab 2 first, then tutorial 2: the tutorial automatically holds the lab's capacity (12)
    const lab2 = await request("POST", `${url}/slots`, slot("Lab", 2, "Sunday", "PR-4", 12));
    assert.equal(lab2.status, 201);
    assert.equal(lab2.body.slot.maxCapacity, 12);

    const tutorial2 = await request("POST", `${url}/slots`, slot("Tutorial", 2, "Tuesday", "PR-5", 99));
    assert.equal(tutorial2.status, 201);
    assert.equal(tutorial2.body.slot.maxCapacity, 12);

    // Changing one changes the other
    const resized = await request("PATCH", `${url}/slots/${tutorial2.body.slot._id}`, { maxCapacity: 20 });
    assert.equal(resized.status, 200);
    assert.equal((await Slot.findById(lab2.body.slot._id)).maxCapacity, 20);

    // ...unless the partner already holds more students than the new capacity
    await Slot.updateOne({ _id: lab2.body.slot._id }, { assignedCount: 15 });
    const tooSmall = await request("PATCH", `${url}/slots/${tutorial2.body.slot._id}`, { maxCapacity: 10 });
    assert.equal(tooSmall.status, 409);
    assert.match(tooSmall.body.message, /already has 15 student/);
    assert.equal((await Slot.findById(tutorial2.body.slot._id)).maxCapacity, 20);
  });

  test("offerings of the same term and semester cannot put the same students in two places", async () => {
    const spring = f.spring._id;
    const makeCourse = (code, semester, extra = {}) =>
      Course.create({
        code,
        name: code,
        creditHours: 4,
        curriculum: [{ major: "CS", semester }],
        offeringSeason: ["Spring"],
        lectureHours: 2,
        ...extra,
      });
    const offer = (course, instructor, slots, semester = 6) =>
      createOffering({
        course: course._id,
        term: spring,
        instructors: [instructor],
        eligibleGroups: [{ major: "CS", semester }],
        slots,
      });
    const tutorial = (n, day, startTime, endTime, room) => ({
      type: "Tutorial", groupNumber: n, lectureGroup: 1, day, startTime, endTime, room, maxCapacity: 25,
    });

    // CSEN 602 (CS semester 6): lecture group 1 on Saturday 08:15 in room S-1
    const first = await offer(f.springOnly, "Dr. S602", [slotBody({ room: "S-1" })]);
    assert.equal(first.status, 201);

    // CSEN 501 (same cohort): lecture group 1 at the same time = the same students
    const sameLecture = await offer(f.csen, "Dr. S501", [slotBody({ room: "S-2" })]);
    assert.equal(sameLecture.status, 409);
    assert.match(sameLecture.body.message, /CSEN 602 Lecture 1/);
    assert.match(sameLecture.body.message, /the same lecture group 1/);

    // ...but another time is fine
    const csen = await offer(f.csen, "Dr. S501", [slotBody({ day: "Sunday", room: "S-2" })]);
    assert.equal(csen.status, 201);
    const csenUrl = `/api/course-offerings/${csen.body.offering._id}/slots`;

    // A tutorial of lecture group 1 cannot meet while CSEN 602's lecture 1 does
    const withOtherLecture = await request("POST", csenUrl, tutorial(1, "Saturday", "08:15", "09:45", "S-3"));
    assert.equal(withOtherLecture.status, 409);
    assert.match(withOtherLecture.body.message, /CSEN 602 Lecture 1/);
    assert.match(withOtherLecture.body.message, /lecture group 1/);

    const csenTutorial = await request("POST", csenUrl, tutorial(1, "Monday", "08:15", "09:45", "S-3"));
    assert.equal(csenTutorial.status, 201);

    // Editing is checked the same way: moving that tutorial onto CSEN 602's lecture is rejected
    const moved = await request("PATCH", `${csenUrl}/${csenTutorial.body.slot._id}`, { day: "Saturday" });
    assert.equal(moved.status, 409);
    assert.match(moved.body.message, /CSEN 602 Lecture 1/);
    assert.equal((await Slot.findById(csenTutorial.body.slot._id)).day, "Monday");

    // SEC 601 (same cohort): its tutorial 1 at the same time as CSEN 501's tutorial 1 = the same section
    const sec = await makeCourse("SEC 601", 6, { tutorialHours: 2 });
    const sameSection = await offer(sec, "Dr. S601", [
      slotBody({ day: "Tuesday", room: "S-4" }),
      tutorial(1, "Monday", "08:15", "09:45", "S-5"),
    ]);
    assert.equal(sameSection.status, 409);
    assert.match(sameSection.body.message, /CSEN 501 Tutorial 1/);
    assert.match(sameSection.body.message, /the same section number 1/);

    const secOffer = await offer(sec, "Dr. S601", [
      slotBody({ day: "Tuesday", room: "S-4" }),
      tutorial(1, "Monday", "10:00", "11:30", "S-5"),
    ]);
    assert.equal(secOffer.status, 201);

    // A different tutorial number at the same slot is fine (a separate section of students)
    const secUrl = `/api/course-offerings/${secOffer.body.offering._id}/slots`;
    assert.equal((await request("POST", secUrl, tutorial(2, "Monday", "10:00", "11:30", "S-6"))).status, 201);

    // Another semester (CS 8) can use the same lecture group at the same time
    const sem8 = await makeCourse("SEM 801", 8);
    const otherSemester = await offer(sem8, "Dr. S801", [slotBody({ room: "S-7" })], 8);
    assert.equal(otherSemester.status, 201);

    // ...but a room is taken for the whole term, whatever the semester and however it is written
    const sem4 = await makeCourse("SEM 401", 4);
    const roomTaken = await offer(sem4, "Dr. S401", [slotBody({ groupNumber: 2, room: "s 1" })], 4);
    assert.equal(roomTaken.status, 409);
    assert.match(roomTaken.body.message, /Room S-1 is already booked/);
  });

  test("clashes already saved are listed, and an offering that has one cannot be published until it is fixed", async () => {
    const term = await AcademicTerm.create({ academicYear: "2040/2041", season: "Winter", ...termDates(5000) });
    const make = async (code, instructor, room) => {
      const course = await Course.create({
        code,
        name: code,
        creditHours: 2,
        curriculum: [{ major: "CS", semester: 1 }],
        offeringSeason: ["Winter"],
        lectureHours: 2,
      });
      const offering = await CourseOffering.create({
        course: course._id,
        term: term._id,
        instructors: [instructor],
        eligibleGroups: [{ major: "CS", semester: 1 }],
      });
      // Saved straight to the database, like data from before the clash rules existed
      const slot = await Slot.create({
        offering: offering._id,
        course: course._id,
        term: term._id,
        type: "Lecture",
        groupNumber: 1,
        day: "Saturday",
        startTime: "08:15",
        endTime: "09:45",
        room,
        maxCapacity: 120,
      });

      return { offering, slot };
    };

    const one = await make("CLASH 101", "Dr. X1", "CL-1");
    const two = await make("CLASH 102", "Dr. X2", "CL-2");

    // Two lectures of lecture group 1, same semester, same time: the same students
    const listed = await request("GET", `/api/course-offerings/conflicts?term=${term._id}`);
    assert.equal(listed.status, 200);
    assert.equal(listed.body.count, 1);
    assert.equal(listed.body.conflicts[0].kind, "students");
    assert.match(listed.body.conflicts[0].detail, /the same lecture group 1/);

    const blocked = await request("PATCH", `/api/course-offerings/${one.offering._id}/publication`, { published: true });
    assert.equal(blocked.status, 409);
    assert.match(blocked.body.message, /its slots clash with other slots/);
    assert.match(blocked.body.message, /CLASH 102/);

    // Fixing it (moving one lecture to another day) clears the list and allows publishing
    const fixed = await request("PATCH", `/api/course-offerings/${two.offering._id}/slots/${two.slot._id}`, { day: "Sunday" });
    assert.equal(fixed.status, 200);
    assert.equal((await request("GET", `/api/course-offerings/conflicts?term=${term._id}`)).body.count, 0);

    const published = await request("PATCH", `/api/course-offerings/${one.offering._id}/publication`, { published: true });
    assert.equal(published.status, 200);

    // Only the administrator can read the list
    const asCoordinator = await request("GET", `/api/course-offerings/conflicts?term=${term._id}`, undefined, {
      "x-test-role": "coordinator",
    });
    assert.equal(asCoordinator.status, 403);
  });

  test("English and German courses have tutorials with no lecture group, while a lab-only course still needs one", async () => {
    const make = (code, extra) =>
      Course.create({
        code,
        name: code,
        creditHours: 2,
        curriculum: [{ major: "CS", semester: 1 }],
        offeringSeason: ["Winter"],
        ...extra,
      });
    const as = await make("AS 102", { tutorialHours: 2 });
    const labOnly = await make("ZZL 101", { labHours: 2 });
    const slot = (type, extra = {}) => ({
      type, groupNumber: 1, day: "Sunday", startTime: "10:00", endTime: "11:30", room: `SP-${type}`, maxCapacity: 25, ...extra,
    });
    const offer = (course, instructor, slots, eligibleGroups = [{ major: "CS", semester: 1 }]) =>
      createOffering({ course: course._id, instructors: [instructor], eligibleGroups, slots });

    // A special course: the tutorial needs no lecture group and the offering can be published
    const special = await offer(as, "Ms. Special", [slot("Tutorial")]);
    assert.equal(special.status, 201);
    assert.equal(special.body.offering.slots[0].lectureGroup, undefined);
    assert.equal(
      (await request("PATCH", `/api/course-offerings/${special.body.offering._id}/publication`, { published: true })).status,
      200
    );

    // A lab-only course is not special: its lab must say which lecture group it belongs to
    const missing = await offer(labOnly, "Dr. Lab Only", [slot("Lab", { room: "SP-L2", day: "Monday" })]);
    assert.equal(missing.status, 400);
    assert.match(missing.body.message, /lecture group/);

    const given = await offer(labOnly, "Dr. Lab Only", [slot("Lab", { room: "SP-L2", day: "Monday", lectureGroup: 1 })]);
    assert.equal(given.status, 201);
    assert.equal(given.body.offering.slots[0].lectureGroup, 1);
  });

  test("an offering with assigned students cannot be deleted", async () => {
    const { status } = await request("DELETE", `/api/course-offerings/${f.offering._id}`);
    assert.equal(status, 409);
    assert.equal(await CourseOffering.countDocuments({ _id: f.offering._id }), 1);
  });
});
