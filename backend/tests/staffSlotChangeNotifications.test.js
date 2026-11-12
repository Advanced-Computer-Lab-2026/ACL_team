import { after, before, beforeEach, describe, test } from "node:test";
import assert from "node:assert/strict";
import mongoose from "mongoose";
import { MongoMemoryReplSet } from "mongodb-memory-server";

import AcademicTerm from "../models/AcademicTerm.js";
import Course from "../models/Course.js";
import Notification from "../models/Notification.js";
import Slot from "../models/Slot.js";
import SlotChangeRequest from "../models/SlotChangeRequest.js";
import StudentSchedule from "../models/StudentSchedule.js";
import User from "../models/User.js";
import {
  createSlotChangeRequest,
  withdrawSlotChangeRequest,
} from "../services/slotChangeRequestService.js";
import { resolveSlotChangeRequest } from "../services/staffSlotChangeService.js";

describe("advising slot-change notifications", { concurrency: false }, () => {
  let replSet;
  let advisor;
  let student;
  let request;
  let schedule;

  before(async () => {
    replSet = await MongoMemoryReplSet.create({ replSet: { count: 1 } });
    await mongoose.connect(replSet.getUri());
  });

  after(async () => {
    await mongoose.disconnect();
    await replSet?.stop();
  });

  beforeEach(async () => {
    await mongoose.connection.db.dropDatabase();
    advisor = await User.create({
      fullName: "Assigned Advisor",
      email: "advisor@guc.edu.eg",
      password: "unused",
      role: "advisor",
    });
    student = await User.create({
      fullName: "Advising Student",
      email: "student@student.guc.edu.eg",
      password: "unused",
      role: "student",
      studentType: "advising",
      studentId: "64-12345",
      assignedAdvisor: advisor._id,
    });
    const now = new Date();
    const term = await AcademicTerm.create({
      academicYear: "2026/2027",
      season: "Winter",
      termStart: new Date(now.getTime() - 10 * 86400000),
      termEnd: new Date(now.getTime() + 100 * 86400000),
      teachingStart: new Date(now.getTime() - 5 * 86400000),
      teachingEnd: new Date(now.getTime() + 90 * 86400000),
      advisingDeadline: new Date(now.getTime() + 20 * 86400000),
      swapDeadline: new Date(now.getTime() + 10 * 86400000),
    });
    const course = await Course.create({ code: "CSEN 501", name: "Databases", creditHours: 4 });
    const slot = await Slot.create({
      offering: new mongoose.Types.ObjectId(),
      course: course._id,
      term: term._id,
      type: "Lecture",
      groupNumber: 1,
      day: "Saturday",
      startTime: "08:15",
      endTime: "09:45",
      room: "H1",
      maxCapacity: 30,
    });
    schedule = await StudentSchedule.create({
      student: student._id,
      term: term._id,
      studentType: "advising",
      status: "Change Request Pending",
      slots: [slot._id],
    });
    request = await SlotChangeRequest.create({
      student: student._id,
      advisor: advisor._id,
      term: term._id,
      schedule: schedule._id,
      course: course._id,
      slotType: "Lecture",
      currentSlot: slot._id,
    });
  });

  test("a decision and the resulting schedule review notification go to the student's own account", async () => {
    await resolveSlotChangeRequest(advisor, request._id, {
      status: "Rejected",
      responseNote: "The requested group is full.",
    });

    assert.equal((await StudentSchedule.findById(schedule._id)).status, "Ready for Student Review");
    const notifications = await Notification.find({ recipient: student._id }).lean();
    assert.deepEqual(
      notifications.map((notification) => notification.type).sort(),
      ["advisingScheduleReadyForReview", "slotChangeRejected"].sort()
    );
    const decision = notifications.find((notification) => notification.type === "slotChangeRejected");
    assert.match(decision.message, /requested group is full/);
  });

  test("submitting a request notifies only the assigned advisor", async () => {
    await SlotChangeRequest.updateOne({ _id: request._id }, { $set: { status: "Rejected" } });
    await StudentSchedule.updateOne(
      { _id: schedule._id },
      { $set: { status: "Ready for Student Review" } }
    );

    await createSlotChangeRequest(student, { slotId: String((await Slot.findOne())._id) });

    const notifications = await Notification.find().lean();
    assert.equal(notifications.length, 1);
    assert.equal(String(notifications[0].recipient), String(advisor._id));
    assert.equal(notifications[0].type, "slotChangeSubmitted");
  });

  test("withdrawing a request notifies the currently assigned advisor", async () => {
    await withdrawSlotChangeRequest(student, String(request._id));

    const notifications = await Notification.find().lean();
    assert.equal(notifications.length, 1);
    assert.equal(String(notifications[0].recipient), String(advisor._id));
    assert.equal(notifications[0].type, "slotChangeWithdrawn");
  });
});
