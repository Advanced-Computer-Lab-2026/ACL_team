import { after, before, beforeEach, describe, test } from "node:test";
import assert from "node:assert/strict";
import mongoose from "mongoose";
import { MongoMemoryReplSet } from "mongodb-memory-server";

import AcademicTerm from "../models/AcademicTerm.js";
import Course from "../models/Course.js";
import Slot from "../models/Slot.js";
import SlotChangeRequest from "../models/SlotChangeRequest.js";
import StudentSchedule from "../models/StudentSchedule.js";
import SwapRequest from "../models/SwapRequest.js";
import User from "../models/User.js";
import { withdrawSlotChangeRequest } from "../services/slotChangeRequestService.js";
import { getSlotChangeRequestDetail, resolveSlotChangeRequest } from "../services/staffSlotChangeService.js";
import { getPendingWork } from "../services/pendingWorkService.js";

const DAY = 86400000;

// Requirement 48: approving / rejecting must be all-or-nothing and only ever succeed once
describe("resolving a slot-change request is atomic (Req 48)", { concurrency: false }, () => {
  let replSet;
  let advisor;
  let coordinator;
  let student;
  let term;
  let current;
  let other;
  let schedule;
  let request;

  before(async () => {
    replSet = await MongoMemoryReplSet.create({ replSet: { count: 1 } });
    await mongoose.connect(replSet.getUri());
  });

  after(async () => {
    await mongoose.disconnect();
    await replSet?.stop();
  });

  const slotOf = (extra) => ({
    offering: current?.offering ?? new mongoose.Types.ObjectId(),
    course: extra.course,
    term: term._id,
    type: "Tutorial",
    lectureGroup: 1,
    startTime: "10:00",
    endTime: "11:30",
    maxCapacity: 30,
    ...extra,
  });

  beforeEach(async () => {
    await mongoose.connection.db.dropDatabase();
    await Promise.all([Slot.syncIndexes(), SlotChangeRequest.syncIndexes()]);

    advisor = await User.create({ fullName: "Advisor", email: "adv@guc.edu.eg", password: "x", role: "advisor" });
    coordinator = await User.create({ fullName: "Coord", email: "coord@guc.edu.eg", password: "x", role: "coordinator" });
    student = await User.create({
      fullName: "Advising Student",
      email: "s@student.guc.edu.eg",
      password: "x",
      role: "student",
      studentType: "advising",
      studentId: "64-11111",
      assignedAdvisor: advisor._id,
    });

    const now = Date.now();
    term = await AcademicTerm.create({
      academicYear: "2026/2027",
      season: "Winter",
      termStart: new Date(now - 10 * DAY),
      termEnd: new Date(now + 100 * DAY),
      teachingStart: new Date(now - 5 * DAY),
      teachingEnd: new Date(now + 90 * DAY),
      advisingDeadline: new Date(now + 20 * DAY),
      swapDeadline: new Date(now + 10 * DAY),
    });

    const course = await Course.create({ code: "CSEN 501", name: "Databases", creditHours: 4 });
    current = null;
    current = await Slot.create(slotOf({ course: course._id, groupNumber: 1, day: "Saturday", room: "C1", assignedCount: 1 }));
    other = await Slot.create(slotOf({ course: course._id, type: "Lecture", lectureGroup: null, groupNumber: 1, day: "Monday", room: "H1", assignedCount: 1 }));

    schedule = await StudentSchedule.create({
      student: student._id,
      term: term._id,
      studentType: "advising",
      status: "Change Request Pending",
      slots: [current._id, other._id],
    });

    request = await SlotChangeRequest.create({
      student: student._id,
      advisor: advisor._id,
      term: term._id,
      schedule: schedule._id,
      course: course._id,
      slotType: "Tutorial",
      currentSlot: current._id,
    });
  });

  const replacementSlot = (extra = {}) =>
    Slot.create(slotOf({ course: request.course, groupNumber: 2, day: "Sunday", room: "C2", ...extra }));

  const seats = async (slot) => (await Slot.findById(slot._id).lean()).assignedCount;
  const approve = (by, slot) => resolveSlotChangeRequest(by, request._id, { status: "Approved", replacementSlotId: String(slot._id) });

  test("an approval moves the student and both seat counts", async () => {
    const replacement = await replacementSlot();

    await approve(advisor, replacement);

    assert.equal(await seats(current), 0);
    assert.equal(await seats(replacement), 1);
    const after = await StudentSchedule.findById(schedule._id).lean();
    assert.deepEqual(after.slots.map(String).sort(), [String(replacement._id), String(other._id)].sort());
    assert.equal(after.status, "Ready for Student Review");
    assert.equal((await SlotChangeRequest.findById(request._id)).status, "Approved");
  });

  test("two staff approving at once: exactly one succeeds and each seat moves once", async () => {
    const replacement = await replacementSlot();

    const results = await Promise.allSettled([approve(advisor, replacement), approve(coordinator, replacement)]);

    assert.equal(results.filter((r) => r.status === "fulfilled").length, 1);
    assert.equal(results.find((r) => r.status === "rejected").reason.code, "REQUEST_NOT_PENDING");
    assert.equal(await seats(current), 0);
    assert.equal(await seats(replacement), 1);
  });

  test("an approval racing the student's withdrawal: only one of them wins", async () => {
    const replacement = await replacementSlot();

    const results = await Promise.allSettled([approve(advisor, replacement), withdrawSlotChangeRequest(student, request._id)]);

    assert.equal(results.filter((r) => r.status === "fulfilled").length, 1);
    const final = (await SlotChangeRequest.findById(request._id)).status;
    const slots = (await StudentSchedule.findById(schedule._id).lean()).slots.map(String);

    if (final === "Approved") {
      assert.ok(slots.includes(String(replacement._id)));
      assert.equal(await seats(replacement), 1);
    } else {
      assert.equal(final, "Withdrawn");
      assert.ok(slots.includes(String(current._id)));
      assert.equal(await seats(current), 1);
      assert.equal(await seats(replacement), 0);
    }
  });

  test("a full replacement slot changes nothing at all", async () => {
    const replacement = await replacementSlot({ maxCapacity: 1, assignedCount: 1 });

    await assert.rejects(approve(advisor, replacement), { code: "SLOT_FULL" });

    assert.equal(await seats(current), 1);
    assert.equal(await seats(replacement), 1);
    assert.equal((await SlotChangeRequest.findById(request._id)).status, "Pending");
    assert.ok((await StudentSchedule.findById(schedule._id).lean()).slots.map(String).includes(String(current._id)));
  });

  test("a replacement that clashes with another slot is refused and changes nothing", async () => {
    const replacement = await replacementSlot({ day: "Monday" });

    await assert.rejects(approve(advisor, replacement), { code: "TIMETABLE_CLASH" });

    assert.equal(await seats(current), 1);
    assert.equal(await seats(replacement), 0);
    assert.equal((await SlotChangeRequest.findById(request._id)).status, "Pending");
  });

  test("a processed schedule cannot be changed by an approval", async () => {
    const replacement = await replacementSlot();
    await StudentSchedule.updateOne({ _id: schedule._id }, { status: "Processed" });

    await assert.rejects(approve(advisor, replacement), { code: "SCHEDULE_NOT_OPEN" });

    assert.ok((await StudentSchedule.findById(schedule._id).lean()).slots.map(String).includes(String(current._id)));
    assert.equal(await seats(current), 1);
  });

  test("only Approved or Rejected are accepted as decisions", async () => {
    for (const status of ["Withdrawn", "Pending", undefined]) {
      await assert.rejects(resolveSlotChangeRequest(advisor, request._id, { status }), { code: "INVALID_STATUS" });
    }

    assert.equal((await SlotChangeRequest.findById(request._id)).status, "Pending");
  });

  test("the current slot cannot be chosen as its own replacement", async () => {
    await assert.rejects(approve(advisor, current), { code: "SAME_SLOT" });
    assert.equal(await seats(current), 1);
  });

  test("an approval that fills the replacement still creates an overflow group", async () => {
    const replacement = await replacementSlot({ maxCapacity: 1 });

    await approve(advisor, replacement);

    const twins = await Slot.find({ offering: replacement.offering, type: "Tutorial", day: "Sunday", _id: { $ne: replacement._id } }).lean();
    assert.equal(twins.length, 1);
    assert.equal(twins[0].assignedCount, 0);
  });

  test("the comparison lists alternatives without the student's current slot (Req 47)", async () => {
    const replacement = await replacementSlot();

    const detail = await getSlotChangeRequestDetail(advisor, request._id);

    assert.deepEqual(detail.alternatives.map((a) => a.slotId), [String(replacement._id)]);
  });

  test("the pending-work dashboard expires overdue swap requests first (Req 122)", async () => {
    await AcademicTerm.updateOne({ _id: term._id }, { swapDeadline: new Date(Date.now() - DAY) });
    const normal = await User.create({
      fullName: "Normal Student",
      email: "n@student.guc.edu.eg",
      password: "x",
      role: "student",
      studentType: "normal",
      studentId: "64-22222",
    });
    await StudentSchedule.create({ student: normal._id, term: term._id, studentType: "normal", status: "Swap Request Open" });
    await SwapRequest.create({
      requester: normal._id,
      term: term._id,
      currentTemplate: new mongoose.Types.ObjectId(),
      desiredTemplates: [new mongoose.Types.ObjectId()],
    });

    const board = await getPendingWork();
    const row = board.rows.find((r) => r.id === String(normal._id));

    assert.equal(row.workflowStatus, "Swap Expired");
    assert.equal(row.awaitingAction, false);
  });
});
