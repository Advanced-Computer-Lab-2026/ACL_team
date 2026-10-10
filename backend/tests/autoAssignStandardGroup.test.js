import { after, before, describe, test } from "node:test";
import assert from "node:assert/strict";
import express from "express";
import mongoose from "mongoose";
import { MongoMemoryServer } from "mongodb-memory-server";

import User from "../models/User.js";
import Course from "../models/Course.js";
import AcademicTerm from "../models/AcademicTerm.js";
import CourseOffering from "../models/CourseOffering.js";
import Slot from "../models/Slot.js";
import ScheduleTemplate from "../models/ScheduleTemplate.js";
import StudentSchedule from "../models/StudentSchedule.js";
import Notification from "../models/Notification.js";
import assignStandardGroupRoutes from "../routes/assignStandardGroupRoutes.js";
import { autoAssignUnscheduledStudents } from "../services/assignStandardGroupService.js";

const DAY = 24 * 60 * 60 * 1000;

describe("random assignment after the term starts", { concurrency: false }, () => {
  let mongo;
  let server;
  let baseUrl;
  let f;

  async function request(method, path, email) {
    process.env.DEV_USER_EMAIL = email;
    const response = await fetch(`${baseUrl}${path}`, { method });
    const text = await response.text();

    return { status: response.status, body: text ? JSON.parse(text) : null };
  }

  const person = (studentId, fullName, extra = {}) => ({
    fullName,
    email: `${fullName.toLowerCase().replace(" ", ".")}@student.guc.edu.eg`,
    password: "x",
    role: "student",
    studentType: "normal",
    studentId,
    major: "CS",
    currentSemester: 5,
    studyGroup: "5th semester",
    ...extra,
  });

  before(async () => {
    mongo = await MongoMemoryServer.create();
    await mongoose.connect(mongo.getUri());

    const now = Date.now();
    const term = await AcademicTerm.create({
      academicYear: "2026/2027",
      season: "Winter",
      termStart: new Date(now - 10 * DAY),
      termEnd: new Date(now + 120 * DAY),
      teachingStart: new Date(now - 5 * DAY),
      teachingEnd: new Date(now + 100 * DAY),
      advisingDeadline: new Date(now + 15 * DAY),
      swapDeadline: new Date(now + 20 * DAY),
    });
    const course = await Course.create({ code: "CSEN 501", name: "Databases", creditHours: 6 });
    const offering = await CourseOffering.create({
      course: course._id,
      term: term._id,
      instructors: ["Dr. A"],
      eligibleGroups: [{ major: "CS", semester: 5 }],
      published: true,
    });

    // Two groups with exactly ONE seat each
    const seat = (groupNumber, day, room) =>
      Slot.create({
        offering: offering._id,
        course: course._id,
        term: term._id,
        type: "Lecture",
        groupNumber,
        day,
        startTime: "08:15",
        endTime: "09:45",
        room,
        maxCapacity: 1,
        assignedCount: 0,
      });
    const slotA = await seat(1, "Saturday", "H1");
    const slotB = await seat(2, "Sunday", "H2");
    const templateOf = (groupNumber, slot, published = true) =>
      ScheduleTemplate.create({ term: term._id, major: "CS", semester: 5, groupNumber, slots: [slot._id], published });
    const templates = [await templateOf(1, slotA), await templateOf(2, slotB)];

    const [coordinator] = await User.create([
      { fullName: "Project Coordinator", email: "coordinator@guc.edu.eg", password: "x", role: "coordinator" },
      { fullName: "Some Student", email: "some.student@student.guc.edu.eg", password: "x", role: "student", studentType: "normal", studentId: "64-10000", major: "CS", currentSemester: 5 },
    ]);
    const students = await User.create([
      person("64-20001", "Adam One"),
      person("64-20002", "Bella Two"),
      person("64-20003", "Carl Three"),
      person("64-20004", "Dina Four", { major: "DMET" }),
      person("64-20005", "Eman Five", { active: false }),
      person("64-20006", "Farah Six", { studentType: "advising" }),
      person("64-20007", "Gamal Seven"),
    ]);

    // Gamal already has a schedule and must be left alone
    await StudentSchedule.create({
      student: students[6]._id,
      term: term._id,
      studentType: "normal",
      template: templates[0]._id,
      courses: [course._id],
      slots: [slotA._id],
      status: "Schedule Assigned",
    });
    await Slot.updateOne({ _id: slotA._id }, { assignedCount: 1 });

    f = { term, course, slotA, slotB, templates, coordinator, students };

    const app = express();
    app.use(express.json());
    app.use("/api/schedules", assignStandardGroupRoutes);
    server = app.listen(0);
    await new Promise((resolve) => server.once("listening", resolve));
    baseUrl = `http://127.0.0.1:${server.address().port}`;
  });

  after(async () => {
    delete process.env.DEV_USER_EMAIL;
    server?.close();
    await mongoose.disconnect();
    await mongo?.stop();
  });

  test("only a coordinator can run it", async () => {
    const asStudent = await request("POST", "/api/schedules/auto-assign", f.students[0].email);
    assert.equal(asStudent.status, 403);
  });

  test("a lecture group lists every one of its slots, even tutorials no template uses yet", async () => {
    // A tutorial of lecture group 1 that is in no template
    const tutorial = await Slot.create({
      offering: f.slotA.offering,
      course: f.course._id,
      term: f.term._id,
      type: "Tutorial",
      groupNumber: 1,
      lectureGroup: 1,
      day: "Monday",
      startTime: "10:00",
      endTime: "11:30",
      room: "T-A",
      maxCapacity: 6,
      assignedCount: 0,
    });

    const lookup = await request("GET", "/api/schedules/students/64-10000/standard-group", "coordinator@guc.edu.eg");
    assert.equal(lookup.status, 200);

    const group1 = lookup.body.lectureGroups.find((g) => g.lectureGroup === 1);
    const ids = group1.slots.map((s) => s.id);
    assert.ok(ids.includes(String(f.slotA._id)), "the lecture");
    assert.ok(ids.includes(String(tutorial._id)), "the tutorial that no template uses");
    assert.deepEqual(lookup.body.lectureGroups.map((g) => g.lectureGroup), [1, 2]);

    // The templates are still the tutorial options a student can be assigned to
    assert.deepEqual(lookup.body.groups.map((g) => g.lectureGroup), [1, 2]);
    assert.equal(lookup.body.groups[0].tutorialNumber, null);

    await Slot.deleteOne({ _id: tutorial._id });
  });

  test("unscheduled active normal students get a random template with free seats, never past capacity", async () => {
    const result = await request("POST", "/api/schedules/auto-assign", "coordinator@guc.edu.eg");

    assert.equal(result.status, 200);

    // Group 1 is already full (Gamal), so only group 2's single seat is free
    assert.equal(result.body.assigned.length, 1);
    assert.equal(result.body.assigned[0].groupNumber, 2);
    assert.equal(result.body.assigned[0].templateId, String(f.templates[1]._id));

    // The rest are reported with the reason and stay unscheduled
    const reasons = Object.fromEntries(result.body.unassigned.map((s) => [s.studentId, s.reason]));
    const waiting = ["64-20001", "64-20002", "64-20003"].filter((id) => id !== result.body.assigned[0].studentId);
    for (const id of waiting) assert.equal(reasons[id], "Every matching template is full.");
    assert.match(reasons["64-20004"], /No published template for DMET semester 5/);

    // Inactive, advising and already scheduled students are not touched
    assert.equal(reasons["64-20005"], undefined);
    assert.equal(reasons["64-20006"], undefined);
    assert.equal(await StudentSchedule.countDocuments({ student: f.students[4]._id }), 0);
    assert.equal(await StudentSchedule.countDocuments({ student: f.students[5]._id }), 0);

    // No slot is ever over capacity
    for (const slot of await Slot.find({ term: f.term._id })) {
      assert.ok(slot.assignedCount <= slot.maxCapacity, `slot ${slot.groupNumber} over capacity`);
    }
    assert.equal((await Slot.findById(f.slotB._id)).assignedCount, 1);

    // The placed student is marked as auto-assigned and told
    const placed = await StudentSchedule.findOne({ autoAssigned: true }).lean();
    assert.equal(String(placed.template), String(f.templates[1]._id));
    assert.equal(placed.status, "Schedule Assigned");
    assert.equal(await Notification.countDocuments({ title: "Your schedule was assigned automatically" }), 1);
  });

  test("running it again places nobody new while no seats are free", async () => {
    const again = await autoAssignUnscheduledStudents({ coordinatorId: f.coordinator._id });

    assert.equal(again.assigned.length, 0);
    assert.equal(await StudentSchedule.countDocuments({ autoAssigned: true }), 1);
  });

  test("with free seats the placements are spread across the templates that have room", async () => {
    // Open 5 more seats in each group, then place the three waiting students
    await Slot.updateMany({ term: f.term._id }, { $set: { maxCapacity: 6 } });

    const result = await autoAssignUnscheduledStudents({ coordinatorId: f.coordinator._id });
    assert.equal(result.assigned.length, 3);

    const used = new Set(result.assigned.map((s) => s.groupNumber));
    assert.ok([...used].every((g) => g === 1 || g === 2));

    for (const slot of await Slot.find({ term: f.term._id })) {
      assert.ok(slot.assignedCount <= slot.maxCapacity);
    }
  });
});
