import { after, before, beforeEach, describe, test } from "node:test";
import assert from "node:assert/strict";
import mongoose from "mongoose";
import { MongoMemoryReplSet } from "mongodb-memory-server";

import AcademicTerm from "../models/AcademicTerm.js";
import Course from "../models/Course.js";
import CourseOffering from "../models/CourseOffering.js";
import ScheduleTemplate from "../models/ScheduleTemplate.js";
import Slot from "../models/Slot.js";
import StudentSchedule from "../models/StudentSchedule.js";
import Notification from "../models/Notification.js";
import SwapRequest from "../models/SwapRequest.js";
import User from "../models/User.js";
import {
  SwapRequestError,
  completeSwapRequest,
  createSwapRequest,
  getSwapOverview,
  listCompletableSwapRequests,
  listMySwapRequests,
  withdrawSwapRequest,
} from "../services/swapRequestService.js";

// Member 7 - Requirements 35-39 (whole-schedule swaps).
// Completing a swap uses a MongoDB transaction, so these tests need a replica set.

const DAY = 24 * 60 * 60 * 1000;
const NOW = new Date();
const AFTER_DEADLINE = new Date(NOW.getTime() + 30 * DAY);

const CODES = ["CSEN 501", "CSEN 503", "MATH 501"];

// Every group has the same courses; only the days differ
const DAYS_BY_GROUP = { 1: "Saturday", 2: "Sunday", 3: "Monday" };

let replSet;
let fx;

async function expectError(promise, code) {
  await assert.rejects(promise, (error) => {
    assert.ok(error instanceof SwapRequestError, `expected SwapRequestError, got ${error}`);
    assert.equal(error.code, code);
    return true;
  });
}

async function createFixtures() {
  const term = await AcademicTerm.create({
    academicYear: "2026/2027",
    season: "Winter",
    termStart: new Date(NOW.getTime() - 10 * DAY),
    termEnd: new Date(NOW.getTime() + 120 * DAY),
    teachingStart: new Date(NOW.getTime() - 5 * DAY),
    teachingEnd: new Date(NOW.getTime() + 100 * DAY),
    advisingDeadline: new Date(NOW.getTime() + 15 * DAY),
    swapDeadline: new Date(NOW.getTime() + 20 * DAY),
  });

  const courses = await Course.create(CODES.map((code) => ({ code, name: `${code} name`, creditHours: 4 })));
  const offerings = await CourseOffering.create(
    courses.map((course) => ({ course: course._id, term: term._id, published: true }))
  );

  const templates = {};
  const slotsByGroup = {};

  for (const groupNumber of [1, 2, 3]) {
    const slots = await Slot.create(
      courses.map((course, index) => ({
        offering: offerings[index]._id,
        course: course._id,
        term: term._id,
        type: "Lecture",
        groupNumber,
        day: DAYS_BY_GROUP[groupNumber],
        startTime: ["08:15", "10:30", "12:45"][index],
        endTime: ["10:15", "12:30", "14:45"][index],
        room: `H${groupNumber}`,
        maxCapacity: 25,
      }))
    );

    slotsByGroup[groupNumber] = slots.map((slot) => slot._id);
    templates[groupNumber] = await ScheduleTemplate.create({
      term: term._id,
      major: "CS",
      semester: 5,
      groupNumber,
      slots: slotsByGroup[groupNumber],
      published: true,
    });
  }

  const student = (studentId, fullName) => ({
    fullName,
    email: `${studentId.replace("-", "")}@student.guc.edu.eg`,
    password: "not-used-in-tests",
    role: "student",
    studentType: "normal",
    studentId,
    major: "CS",
    currentSemester: 5,
  });

  const [hana, ziad, omar, laila] = await User.create([
    student("64-12355", "Hana Khaled"),
    student("64-12356", "Ziad Fathy"),
    student("64-12357", "Omar Farouk"),
    student("64-12358", "Laila Hassan"),
  ]);

  const groupOf = { hana: 1, ziad: 2, omar: 2, laila: 3 };
  const users = { hana, ziad, omar, laila };

  for (const [key, groupNumber] of Object.entries(groupOf)) {
    await StudentSchedule.create({
      student: users[key]._id,
      term: term._id,
      studentType: "normal",
      template: templates[groupNumber]._id,
      courses: courses.map((course) => course._id),
      slots: slotsByGroup[groupNumber],
      status: "Schedule Assigned",
      processedAt: NOW,
    });

    await Slot.updateMany({ _id: { $in: slotsByGroup[groupNumber] } }, { $inc: { assignedCount: 1 } });
  }

  return { term, templates, slotsByGroup, ...users };
}

const scheduleOf = (user) => StudentSchedule.findOne({ student: user._id }).lean();

describe("Whole-schedule swaps (Reqs 35-39)", { concurrency: false }, () => {
  before(async () => {
    replSet = await MongoMemoryReplSet.create({ replSet: { count: 1 } });
    await mongoose.connect(replSet.getUri());
    await SwapRequest.init();
  });

  after(async () => {
    await mongoose.disconnect();
    await replSet?.stop();
  });

  beforeEach(async () => {
    await mongoose.connection.db.dropDatabase();
    // Dropping the database also drops indexes; rebuild the one-open-request index
    await SwapRequest.createIndexes();
    fx = await createFixtures();
  });

  test("Req 35: the overview fills in the current group from the processed schedule", async () => {
    const overview = await getSwapOverview(fx.hana, NOW);

    assert.equal(overview.currentGroup.groupNumber, 1);
    assert.deepEqual(overview.courseCodes, CODES);
    assert.equal(overview.currentSchedule.meetings.length, 3);
    assert.deepEqual(
      overview.eligibleGroups.map((group) => group.groupNumber),
      [2, 3]
    );
    assert.equal(overview.canSubmit, true);
  });

  test("Req 35: submitting opens one request and updates the schedule status", async () => {
    const request = await createSwapRequest(fx.hana, { desiredTemplateIds: [String(fx.templates[2]._id)] }, NOW);

    assert.equal(request.status, "Open");
    assert.equal(request.currentGroup.groupNumber, 1);
    assert.deepEqual(request.desiredGroups.map((group) => group.groupNumber), [2]);
    assert.equal((await scheduleOf(fx.hana)).status, "Swap Request Open");
    const notification = await Notification.findOne({ recipient: fx.hana._id }).lean();
    assert.equal(notification.type, "swapRequestOpened");

    // Req 117: students who could complete the swap (in the desired group, same courses) are told it is open;
    // the requester's identity is not in the notice
    const available = await Notification.find({ type: "swapRequestAvailable" }).lean();
    const inDesiredGroup = await StudentSchedule.find({ template: fx.templates[2]._id, student: { $ne: fx.hana._id } }).lean();
    assert.equal(available.length, inDesiredGroup.length);
    assert.deepEqual(
      available.map((n) => String(n.recipient)).sort(),
      inDesiredGroup.map((s) => String(s.student)).sort()
    );
    assert.ok(!available.some((n) => /Hana/i.test(n.message)));

    // Only one active request
    await expectError(
      createSwapRequest(fx.hana, { desiredTemplateIds: [String(fx.templates[3]._id)] }, NOW),
      "ACTIVE_REQUEST_EXISTS"
    );
  });

  test("Req 35: a desired group must be eligible and at least one is required", async () => {
    await expectError(createSwapRequest(fx.hana, { desiredTemplateIds: [] }, NOW), "DESIRED_GROUPS_REQUIRED");
    // Her own group is not an eligible destination
    await expectError(
      createSwapRequest(fx.hana, { desiredTemplateIds: [String(fx.templates[1]._id)] }, NOW),
      "GROUP_NOT_ELIGIBLE"
    );
  });

  test("Req 35: no request after the swap deadline", async () => {
    await expectError(
      createSwapRequest(fx.hana, { desiredTemplateIds: [String(fx.templates[2]._id)] }, AFTER_DEADLINE),
      "SWAP_DEADLINE_PASSED"
    );
  });

  test("Req 36: only students in a desired group see the request, without the requester's identity", async () => {
    await createSwapRequest(fx.hana, { desiredTemplateIds: [String(fx.templates[2]._id)] }, NOW);

    const forZiad = await listCompletableSwapRequests(fx.ziad, NOW);
    assert.equal(forZiad.requests.length, 1);
    assert.equal(forZiad.requests[0].requesterGroup.groupNumber, 1);
    assert.equal(forZiad.requests[0].requesterSchedule.meetings.length, 3);

    const text = JSON.stringify(forZiad);
    assert.equal(text.includes("Hana"), false);
    assert.equal(text.includes("64-12355"), false);
    assert.equal(text.includes(String(fx.hana._id)), false);

    // Laila is in group 3, which Hana did not ask for
    assert.equal((await listCompletableSwapRequests(fx.laila, NOW)).requests.length, 0);
    // The requester does not see her own request in this list
    assert.equal((await listCompletableSwapRequests(fx.hana, NOW)).requests.length, 0);
  });

  test("Req 37: completing exchanges both groups and every slot, and seat counts stay the same", async () => {
    const request = await createSwapRequest(fx.hana, { desiredTemplateIds: [String(fx.templates[2]._id)] }, NOW);
    const countsBefore = await Slot.find().select("assignedCount").sort({ _id: 1 }).lean();

    const result = await completeSwapRequest(fx.ziad, request.id, NOW);
    assert.equal(result.newGroup.groupNumber, 1);

    const hana = await scheduleOf(fx.hana);
    const ziad = await scheduleOf(fx.ziad);

    assert.equal(String(hana.template), String(fx.templates[2]._id));
    assert.deepEqual(hana.slots.map(String), fx.slotsByGroup[2].map(String));
    assert.equal(hana.status, "Swap Completed");

    assert.equal(String(ziad.template), String(fx.templates[1]._id));
    assert.deepEqual(ziad.slots.map(String), fx.slotsByGroup[1].map(String));
    assert.equal(ziad.status, "Swap Completed");

    // Registered courses are untouched
    assert.equal(hana.courses.length, 3);
    assert.equal(ziad.courses.length, 3);

    const countsAfter = await Slot.find().select("assignedCount").sort({ _id: 1 }).lean();
    assert.deepEqual(countsAfter, countsBefore);

    const saved = await SwapRequest.findById(request.id).lean();
    assert.equal(saved.status, "Completed");
    assert.equal(String(saved.completedBy), String(fx.ziad._id));
    const notifications = await Notification.find({ type: "swapRequestCompleted" }).lean();
    assert.deepEqual(
      notifications.map((notification) => String(notification.recipient)).sort(),
      [String(fx.hana._id), String(fx.ziad._id)].sort()
    );
  });

  test("Req 37: only the first of two simultaneous completions succeeds", async () => {
    const request = await createSwapRequest(fx.hana, { desiredTemplateIds: [String(fx.templates[2]._id)] }, NOW);

    const results = await Promise.allSettled([
      completeSwapRequest(fx.ziad, request.id, NOW),
      completeSwapRequest(fx.omar, request.id, NOW),
    ]);

    const succeeded = results.filter((result) => result.status === "fulfilled");
    assert.equal(succeeded.length, 1);
    assert.equal(results.find((result) => result.status === "rejected").reason.code, "REQUEST_NOT_OPEN");

    // Exactly one of Ziad and Omar moved into group 1; Hana is in group 2
    const inGroupOne = [await scheduleOf(fx.ziad), await scheduleOf(fx.omar)].filter(
      (schedule) => String(schedule.template) === String(fx.templates[1]._id)
    );
    assert.equal(inGroupOne.length, 1);
    assert.equal(String((await scheduleOf(fx.hana)).template), String(fx.templates[2]._id));
  });

  test("Req 37: a student outside the desired groups, or the requester, cannot complete", async () => {
    const request = await createSwapRequest(fx.hana, { desiredTemplateIds: [String(fx.templates[2]._id)] }, NOW);

    await expectError(completeSwapRequest(fx.laila, request.id, NOW), "NOT_A_DESIRED_GROUP");
    await expectError(completeSwapRequest(fx.hana, request.id, NOW), "OWN_REQUEST");
    await expectError(completeSwapRequest(fx.ziad, request.id, AFTER_DEADLINE), "REQUEST_NOT_OPEN");
  });

  test("Req 37: the completer's own open request is withdrawn automatically", async () => {
    const hanaRequest = await createSwapRequest(fx.hana, { desiredTemplateIds: [String(fx.templates[2]._id)] }, NOW);
    const ziadRequest = await createSwapRequest(fx.ziad, { desiredTemplateIds: [String(fx.templates[3]._id)] }, NOW);

    await completeSwapRequest(fx.ziad, hanaRequest.id, NOW);

    const saved = await SwapRequest.findById(ziadRequest.id).lean();
    assert.equal(saved.status, "Withdrawn");
    assert.equal(saved.withdrawnReason, "completedAnotherSwap");
  });

  test("Req 38: my requests show submitted and completed swaps with their statuses", async () => {
    const request = await createSwapRequest(fx.hana, { desiredTemplateIds: [String(fx.templates[2]._id)] }, NOW);
    await completeSwapRequest(fx.ziad, request.id, NOW);

    const [hanaView] = await listMySwapRequests(fx.hana, NOW);
    assert.equal(hanaView.role, "requester");
    assert.equal(hanaView.status, "Completed");
    assert.equal(hanaView.destinationGroup.groupNumber, 2);

    const [ziadView] = await listMySwapRequests(fx.ziad, NOW);
    assert.equal(ziadView.role, "completer");
    assert.equal(ziadView.status, "Completed");
    assert.equal(ziadView.canWithdraw, false);
  });

  test("Req 38: an open request past the deadline is saved as Expired", async () => {
    await createSwapRequest(fx.hana, { desiredTemplateIds: [String(fx.templates[2]._id)] }, NOW);

    const [view] = await listMySwapRequests(fx.hana, AFTER_DEADLINE);
    assert.equal(view.status, "Expired");
    assert.equal((await scheduleOf(fx.hana)).status, "Swap Expired");
  });

  test("Req 39: only my own open request can be withdrawn", async () => {
    const request = await createSwapRequest(fx.hana, { desiredTemplateIds: [String(fx.templates[2]._id)] }, NOW);

    // Someone else's request looks like one that does not exist
    await expectError(withdrawSwapRequest(fx.ziad, request.id, NOW), "REQUEST_NOT_FOUND");

    const withdrawn = await withdrawSwapRequest(fx.hana, request.id, NOW);
    assert.equal(withdrawn.status, "Withdrawn");
    assert.equal((await scheduleOf(fx.hana)).status, "Swap Withdrawn");

    await expectError(withdrawSwapRequest(fx.hana, request.id, NOW), "REQUEST_NOT_OPEN");

    // A new request can be made after withdrawing
    const again = await createSwapRequest(fx.hana, { desiredTemplateIds: [String(fx.templates[3]._id)] }, NOW);
    assert.equal(again.status, "Open");
  });
});
