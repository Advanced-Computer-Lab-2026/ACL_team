import { after, before, beforeEach, describe, test } from "node:test";
import assert from "node:assert/strict";
import mongoose from "mongoose";
import { MongoMemoryServer } from "mongodb-memory-server";

import AcademicTerm from "../models/AcademicTerm.js";
import Course from "../models/Course.js";
import CourseOffering from "../models/CourseOffering.js";
import ExtraHoursFinancialRecord from "../models/ExtraHoursFinancialRecord.js";
import ExtraHoursRequest from "../models/ExtraHoursRequest.js";
import Slot from "../models/Slot.js";
import SlotChangeRequest from "../models/SlotChangeRequest.js";
import StudentSchedule from "../models/StudentSchedule.js";
import User from "../models/User.js";
import WalletTransaction from "../models/WalletTransaction.js";
import { AdvisingSlotError } from "../services/advisingSlotService.js";
import { markReady, processSchedule } from "../services/advisingWorkflowService.js";
import { evaluateProcessingAllowance } from "../services/extraHoursActivationService.js";

const NOW = new Date("2026-11-09T12:00:00.000Z");
let memory;
let coordinator;
let term;
let otherTerm;
let sequence = 0;

before(async () => {
  memory = await MongoMemoryServer.create();
  await mongoose.connect(memory.getUri());
  coordinator = await User.create({
    fullName: "Coordinator",
    email: "coordinator-gate@guc.edu.eg",
    password: "x",
    role: "coordinator",
  });
  term = await AcademicTerm.create({
    academicYear: "2026/2027",
    season: "Winter",
    termStart: new Date("2026-09-01"),
    termEnd: new Date("2027-01-15"),
    teachingStart: new Date("2026-10-01"),
    teachingEnd: new Date("2027-01-01"),
    advisingDeadline: new Date("2026-09-20"),
    swapDeadline: new Date("2026-09-25"),
  });
  otherTerm = await AcademicTerm.create({
    academicYear: "2026/2027",
    season: "Spring",
    termStart: new Date("2027-02-01"),
    termEnd: new Date("2027-06-01"),
    teachingStart: new Date("2027-02-15"),
    teachingEnd: new Date("2027-05-20"),
    advisingDeadline: new Date("2027-02-10"),
    swapDeadline: new Date("2027-02-12"),
  });
});

after(async () => {
  await mongoose.disconnect();
  await memory?.stop();
});

beforeEach(async () => {
  await Promise.all([
    User.deleteMany({ _id: { $ne: coordinator._id } }),
    Course.deleteMany({}),
    CourseOffering.deleteMany({}),
    Slot.deleteMany({}),
    SlotChangeRequest.deleteMany({}),
    StudentSchedule.deleteMany({}),
    ExtraHoursRequest.deleteMany({}),
    ExtraHoursFinancialRecord.deleteMany({}),
    WalletTransaction.deleteMany({}),
  ]);
});

async function createStudent(extra = {}) {
  sequence += 1;
  return User.create({
    fullName: `Student ${sequence}`,
    email: `gate-${sequence}@student.guc.edu.eg`,
    password: "x",
    role: "student",
    studentType: "advising",
    studentId: `64-${String(50000 + sequence)}`,
    major: "CS",
    currentSemester: 5,
    walletBalance: 2500,
    ...extra,
  });
}

async function createReadySchedule(student, { creditHours, courses, slots, status = "Ready for Student Review", hoursList } = {}) {
  const list = hoursList ?? [creditHours];
  const createdCourses = [];
  for (const hours of list) {
    sequence += 1;
    const course = await Course.create({
      code: `CSEN ${600 + sequence}`,
      name: `Course ${sequence}`,
      creditHours: hours,
      lectureHours: 2,
      curriculum: [{ major: "CS", semester: 5 }],
      offeringSeason: ["Winter"],
    });
    const offering = await CourseOffering.create({
      course: course._id,
      term: term._id,
      instructors: ["Dr. A"],
      eligibleGroups: [{ major: "CS", semester: 5 }],
      published: true,
    });
    createdCourses.push({ course, offering });
  }

  const createdSlots = slots ?? [];
  if (!slots) {
    for (const [index, entry] of createdCourses.entries()) {
      createdSlots.push(await Slot.create({
        offering: entry.offering._id,
        course: entry.course._id,
        term: term._id,
        type: "Lecture",
        groupNumber: 1,
        day: index === 0 ? "Saturday" : "Monday",
        startTime: "08:15",
        endTime: "09:45",
        room: `H${index + 1}`,
        maxCapacity: 30,
        assignedCount: 0,
      }));
    }
  }

  const schedule = await StudentSchedule.create({
    student: student._id,
    term: term._id,
    studentType: "advising",
    status,
    courses: courses ?? createdCourses.map((entry) => entry.course._id),
    slots: createdSlots.map((slot) => slot._id),
  });

  return { schedule, courses: createdCourses.map((entry) => entry.course), slots: createdSlots };
}

function paidRequest(student, schedule, extra = {}) {
  return ExtraHoursRequest.create({
    student: student._id,
    advisor: coordinator._id,
    items: [{
      courseCode: "CSEN 701",
      courseName: "Algorithms",
      hours: extra.requestedHours ?? extra.activation?.extraHoursApplied ?? 2,
      repeated: false,
      pricePerHour: 800,
      subtotal: (extra.requestedHours ?? extra.activation?.extraHoursApplied ?? 2) * 800,
    }],
    requestedHours: extra.requestedHours ?? extra.activation?.extraHoursApplied ?? 2,
    totalCost: (extra.requestedHours ?? extra.activation?.extraHoursApplied ?? 2) * 800,
    decision: "approved",
    decisionNote: "Approved for testing.",
    settlementOption: "payNow",
    settlementStatus: "paid",
    paidAt: NOW,
    paymentMethod: "wallet",
    schedule: schedule._id,
    term: term._id,
    eligibility: {
      probation: false,
      graduatingWithinOneYear: false,
      standardAllowance: 30,
      maxExtraHours: 3,
    },
    activation: {
      schedule: schedule._id,
      extraHoursApplied: 2,
      appliedAt: NOW,
      addedCourses: [],
      alreadyPresent: [],
    },
    ...extra,
  });
}

function deferredRequest(student, schedule, extra = {}) {
  return paidRequest(student, schedule, {
    settlementOption: "nextInstallment",
    settlementStatus: "deferredToNextInstallment",
    paymentMethod: undefined,
    paidAt: undefined,
    ...extra,
  });
}

async function unchangedMoney(beforeUsers, beforeRecords, beforeTransactions) {
  assert.deepEqual(await User.find().select("walletBalance").lean(), beforeUsers);
  assert.deepEqual(await ExtraHoursFinancialRecord.find().lean(), beforeRecords);
  assert.deepEqual(await WalletTransaction.find().lean(), beforeTransactions);
}

describe("paid extra hours gate schedule processing", { concurrency: false }, () => {
  test("a schedule below or exactly at the standard allowance can be processed", async () => {
    const below = await createStudent();
    const exact = await createStudent();
    await createReadySchedule(below, { creditHours: 28 });
    await createReadySchedule(exact, { creditHours: 30 });
    const beforeUsers = await User.find().select("walletBalance").lean();

    const belowResult = await processSchedule(coordinator, below.studentId, NOW);
    const exactResult = await processSchedule(coordinator, exact.studentId, NOW);

    assert.equal(belowResult.status, "Processed");
    assert.equal(exactResult.status, "Processed");
    assert.equal(await ExtraHoursFinancialRecord.countDocuments(), 0);
    assert.equal(await WalletTransaction.countDocuments(), 0);
    assert.deepEqual(await User.find().select("walletBalance").lean(), beforeUsers);
  });

  test("a schedule above the standard allowance is blocked when the extra hours are not paid", async () => {
    const student = await createStudent();
    const { schedule, courses, slots } = await createReadySchedule(student, { creditHours: 34 });
    await ExtraHoursFinancialRecord.create({
      student: student._id,
      requestReference: "DEMO-REQ-WALLET-PAID",
      amount: 1600,
      settlementOption: "wallet",
      transactionReference: "DEMO-TXN",
      occurredAt: NOW,
      status: "paid",
      origin: "demo",
      demoKey: "gate-demo",
    });
    const before = {
      courses: await Course.find().select("code creditHours").lean(),
      slots: await Slot.find().select("assignedCount").lean(),
      users: await User.find().select("walletBalance").lean(),
      records: await ExtraHoursFinancialRecord.find().lean(),
    };

    await assert.rejects(
      () => processSchedule(coordinator, student.studentId, NOW),
      (error) => error instanceof AdvisingSlotError && error.code === "EXTRA_HOURS_UNPAID"
    );

    const stored = await StudentSchedule.findById(schedule._id).lean();
    assert.equal(stored.status, "Ready for Student Review");
    assert.deepEqual(stored.courses.map(String), courses.map((course) => String(course._id)));
    assert.deepEqual(stored.slots.map(String), slots.map((slot) => String(slot._id)));
    assert.deepEqual(await Course.find().select("code creditHours").lean(), before.courses);
    assert.deepEqual(await Slot.find().select("assignedCount").lean(), before.slots);
    assert.deepEqual(await User.find().select("walletBalance").lean(), before.users);
    assert.deepEqual(await ExtraHoursFinancialRecord.find().lean(), before.records);
    assert.equal(await WalletTransaction.countDocuments(), 0);
  });

  test("paid hours allow only the activated amount on that schedule and term", async () => {
    const short = await createStudent();
    const enough = await createStudent();
    const other = await createStudent();
    const shortSchedule = await createReadySchedule(short, { creditHours: 34 });
    const enoughSchedule = await createReadySchedule(enough, { creditHours: 34 });
    const otherSchedule = await createReadySchedule(other, { creditHours: 34 });
    await paidRequest(short, shortSchedule.schedule, {
      activation: { schedule: shortSchedule.schedule._id, extraHoursApplied: 2, appliedAt: NOW },
    });
    await paidRequest(enough, enoughSchedule.schedule, {
      requestedHours: 4,
      totalCost: 3200,
      items: [{ courseCode: "CSEN 701", courseName: "Algorithms", hours: 4, repeated: false, pricePerHour: 800, subtotal: 3200 }],
      activation: { schedule: enoughSchedule.schedule._id, extraHoursApplied: 4, appliedAt: NOW },
    });
    const elsewhere = await StudentSchedule.create({
      student: other._id,
      term: otherTerm._id,
      studentType: "advising",
      status: "Draft",
      courses: [],
      slots: [],
    });
    await paidRequest(other, otherSchedule.schedule, {
      schedule: elsewhere._id,
      term: otherTerm._id,
      activation: { schedule: elsewhere._id, extraHoursApplied: 4, appliedAt: NOW },
    });

    await assert.rejects(
      () => processSchedule(coordinator, short.studentId, NOW),
      (error) => error.code === "EXTRA_HOURS_UNPAID"
    );
    await assert.rejects(
      () => processSchedule(coordinator, other.studentId, NOW),
      (error) => error.code === "EXTRA_HOURS_UNPAID"
    );
    const processed = await processSchedule(coordinator, enough.studentId, NOW);

    assert.equal(processed.status, "Processed");
    assert.equal((await StudentSchedule.findById(shortSchedule.schedule._id).lean()).status, "Ready for Student Review");
    assert.equal((await StudentSchedule.findById(otherSchedule.schedule._id).lean()).status, "Ready for Student Review");
    assert.equal(await WalletTransaction.countDocuments(), 0);
    assert.equal(await ExtraHoursFinancialRecord.countDocuments(), 0);
  });

  test("pending, rejected, unpaid, failed, cancelled, and refunded requests add no allowance", async () => {
    for (const settlementStatus of ["choiceConfirmed", "failed", "cancelled", "refunded"]) {
      const student = await createStudent();
      const { schedule } = await createReadySchedule(student, { creditHours: 32 });
      await paidRequest(student, schedule, { settlementStatus, paymentMethod: undefined, paidAt: undefined });
      await assert.rejects(
        () => processSchedule(coordinator, student.studentId, NOW),
        (error) => error.code === "EXTRA_HOURS_UNPAID"
      );
      assert.equal((await StudentSchedule.findById(schedule._id).lean()).status, "Ready for Student Review");
    }

    for (const decision of ["pending", "rejected"]) {
      const student = await createStudent();
      const { schedule } = await createReadySchedule(student, { creditHours: 32 });
      await paidRequest(student, schedule, { decision, settlementStatus: "notAvailable", paymentMethod: undefined, paidAt: undefined, activation: undefined });
      await assert.rejects(
        () => processSchedule(coordinator, student.studentId, NOW),
        (error) => error.code === "EXTRA_HOURS_UNPAID"
      );
    }
  });

  test("a paid request without activation, or one counted twice, does not inflate the allowance", async () => {
    const student = await createStudent();
    const { schedule } = await createReadySchedule(student, { creditHours: 33 });
    const request = await paidRequest(student, schedule, {
      requestedHours: 10,
      totalCost: 8000,
      activation: { schedule: schedule._id, extraHoursApplied: 2, appliedAt: NOW },
    });

    const duplicated = evaluateProcessingAllowance({
      student: { currentSemester: 5 },
      schedule: { _id: schedule._id, studentType: "advising", term: term._id, courses: [{ _id: "c", creditHours: 33 }] },
      term,
      requests: [request.toObject(), request.toObject()],
    });
    assert.equal(duplicated.paidExtraHours, 2);
    assert.equal(duplicated.blocked, true);

    await assert.rejects(
      () => processSchedule(coordinator, student.studentId, NOW),
      (error) => error.code === "EXTRA_HOURS_UNPAID"
    );

    await ExtraHoursRequest.updateOne({ _id: request._id }, { $unset: { activation: "" } });
    await StudentSchedule.updateOne({ _id: schedule._id }, { $set: { courses: schedule.courses } });
    const reduced = await Course.findById(schedule.courses[0]);
    reduced.creditHours = 32;
    await reduced.save();
    await assert.rejects(
      () => processSchedule(coordinator, student.studentId, NOW),
      (error) => error.code === "EXTRA_HOURS_UNPAID"
    );
  });

  test("probation reduces the allowance by 25 percent, rounded up, and ignores paid extra hours", async () => {
    const within = await createStudent({ gpa: 3.7 });
    const over = await createStudent({ advisingReason: "probation", gpa: 1 });
    await createReadySchedule(within, { creditHours: 23 });
    const overSchedule = await createReadySchedule(over, { creditHours: 24 });
    await paidRequest(over, overSchedule.schedule, {
      activation: { schedule: overSchedule.schedule._id, extraHoursApplied: 6, appliedAt: NOW },
    });

    assert.equal((await processSchedule(coordinator, within.studentId, NOW)).status, "Processed");
    await assert.rejects(
      () => processSchedule(coordinator, over.studentId, NOW),
      (error) => error instanceof AdvisingSlotError && error.code === "EXTRA_HOURS_UNPAID" && /cannot increase/.test(error.message)
    );
    assert.equal((await StudentSchedule.findById(overSchedule.schedule._id).lean()).status, "Ready for Student Review");
  });

  test("non-graduating requests allow standard plus three, while graduating requests stay capped at 34", async () => {
    const atNonGraduatingMaximum = await createStudent({ currentSemester: 3 });
    const aboveNonGraduatingMaximum = await createStudent({ currentSemester: 3 });
    const graduatingAtMaximum = await createStudent({ currentSemester: 5 });
    const graduatingAboveMaximum = await createStudent({ currentSemester: 5 });

    await createReadySchedule(atNonGraduatingMaximum, { creditHours: 37 });
    const aboveNonGraduating = await createReadySchedule(aboveNonGraduatingMaximum, { creditHours: 38 });
    await createReadySchedule(graduatingAtMaximum, { creditHours: 34 });
    const graduatingAbove = await createReadySchedule(graduatingAboveMaximum, { creditHours: 35 });

    const nonGraduatingSchedule = await StudentSchedule.findOne({ student: atNonGraduatingMaximum._id });
    await paidRequest(atNonGraduatingMaximum, nonGraduatingSchedule, {
      activation: {
        schedule: nonGraduatingSchedule._id,
        extraHoursApplied: 4,
        appliedAt: NOW,
      },
    });
    await paidRequest(aboveNonGraduatingMaximum, aboveNonGraduating.schedule, {
      requestedHours: 4,
      activation: { schedule: aboveNonGraduating.schedule._id, extraHoursApplied: 4, appliedAt: NOW },
    });
    const graduatingSchedule = await StudentSchedule.findOne({ student: graduatingAtMaximum._id });
    await paidRequest(graduatingAtMaximum, graduatingSchedule, {
      requestedHours: 4,
      eligibility: {
        probation: false,
        graduatingWithinOneYear: true,
        standardAllowance: 30,
        maxExtraHours: 4,
      },
      activation: { schedule: graduatingSchedule._id, extraHoursApplied: 4, appliedAt: NOW },
    });
    await paidRequest(graduatingAboveMaximum, graduatingAbove.schedule, {
      requestedHours: 4,
      eligibility: {
        probation: false,
        graduatingWithinOneYear: true,
        standardAllowance: 30,
        maxExtraHours: 4,
      },
      activation: { schedule: graduatingAbove.schedule._id, extraHoursApplied: 4, appliedAt: NOW },
    });

    assert.equal((await processSchedule(coordinator, atNonGraduatingMaximum.studentId, NOW)).status, "Processed");
    await assert.rejects(
      () => processSchedule(coordinator, aboveNonGraduatingMaximum.studentId, NOW),
      (error) => error.code === "EXTRA_HOURS_UNPAID" && /37-hour maximum/.test(error.message)
    );
    assert.equal((await processSchedule(coordinator, graduatingAtMaximum.studentId, NOW)).status, "Processed");
    await assert.rejects(
      () => processSchedule(coordinator, graduatingAboveMaximum.studentId, NOW),
      (error) => error.code === "EXTRA_HOURS_UNPAID" && /34-hour maximum/.test(error.message)
    );
  });

  test("a missing semester allowance blocks processing instead of being skipped", async () => {
    for (const currentSemester of [undefined, 1, 2]) {
      const student = await createStudent({ currentSemester });
      const { schedule } = await createReadySchedule(student, { creditHours: 6 });
      await assert.rejects(
        () => processSchedule(coordinator, student.studentId, NOW),
        (error) => error.code === "ALLOWANCE_NOT_DEFINED"
      );
      assert.equal((await StudentSchedule.findById(schedule._id).lean()).status, "Ready for Student Review");
    }
  });

  test("missing slots, clashes, status, and pending slot changes still block processing", async () => {
    const missing = await createStudent();
    const missingSchedule = await createReadySchedule(missing, { creditHours: 6, slots: [] });
    await assert.rejects(
      () => processSchedule(coordinator, missing.studentId, NOW),
      (error) => error.code === "SCHEDULE_NOT_READY"
    );

    const clashing = await createStudent();
    const base = await createReadySchedule(clashing, { creditHours: 6 });
    const clash = await Slot.create({
      offering: base.slots[0].offering,
      course: base.courses[0]._id,
      term: term._id,
      type: "Lecture",
      groupNumber: 2,
      day: "Saturday",
      startTime: "09:00",
      endTime: "10:30",
      room: "H9",
      maxCapacity: 30,
      assignedCount: 0,
    });
    await StudentSchedule.updateOne({ _id: base.schedule._id }, { $push: { slots: clash._id } });
    await assert.rejects(
      () => processSchedule(coordinator, clashing.studentId, NOW),
      (error) => error.code === "SCHEDULE_NOT_READY"
    );

    const draft = await createStudent();
    await createReadySchedule(draft, { creditHours: 6, status: "Draft" });
    await assert.rejects(
      () => processSchedule(coordinator, draft.studentId, NOW),
      (error) => error.code === "NOT_READY"
    );

    const waiting = await createStudent();
    const waitingSchedule = await createReadySchedule(waiting, { creditHours: 6 });
    await SlotChangeRequest.create({
      student: waiting._id,
      term: term._id,
      schedule: waitingSchedule.schedule._id,
      course: waitingSchedule.courses[0]._id,
      slotType: "Lecture",
      currentSlot: waitingSchedule.slots[0]._id,
    });
    await assert.rejects(
      () => processSchedule(coordinator, waiting.studentId, NOW),
      (error) => error.code === "PENDING_REQUESTS"
    );

    assert.equal((await StudentSchedule.findById(missingSchedule.schedule._id).lean()).status, "Ready for Student Review");
    assert.equal((await StudentSchedule.findById(base.schedule._id).lean()).status, "Ready for Student Review");
    assert.equal((await StudentSchedule.findOne({ student: draft._id }).lean()).status, "Draft");
    assert.equal((await StudentSchedule.findById(waitingSchedule.schedule._id).lean()).status, "Ready for Student Review");
  });

  test("marking ready does not apply the payment gate", async () => {
    const student = await createStudent();
    const { schedule } = await createReadySchedule(student, { creditHours: 34, status: "Draft" });

    const ready = await markReady(coordinator, student.studentId, NOW);

    assert.equal(ready.status, "Ready for Student Review");
    assert.equal((await StudentSchedule.findById(schedule._id).lean()).status, "Ready for Student Review");
    await assert.rejects(
      () => processSchedule(coordinator, student.studentId, NOW),
      (error) => error.code === "EXTRA_HOURS_UNPAID"
    );
  });

  test("a repeated course id is counted once, and a normal student is unchanged", async () => {
    const student = await createStudent();
    const { schedule, courses } = await createReadySchedule(student, { creditHours: 20 });
    await StudentSchedule.updateOne(
      { _id: schedule._id },
      { $set: { courses: [courses[0]._id, courses[0]._id] } }
    );
    assert.equal((await processSchedule(coordinator, student.studentId, NOW)).status, "Processed");

    sequence += 1;
    const normal = await User.create({
      fullName: "Normal Student",
      email: `normal-${sequence}@student.guc.edu.eg`,
      password: "x",
      role: "student",
      studentType: "normal",
      studentId: `64-${String(50000 + sequence)}`,
      major: "CS",
      currentSemester: 5,
      walletBalance: 900,
    });
    const normalSchedule = await StudentSchedule.create({
      student: normal._id,
      term: term._id,
      studentType: "normal",
      status: "Schedule Assigned",
      courses: [],
      slots: [],
    });
    const beforeUsers = await User.find().select("walletBalance").lean();
    const beforeRecords = await ExtraHoursFinancialRecord.find().lean();
    const beforeTransactions = await WalletTransaction.find().lean();

    await assert.rejects(
      () => processSchedule(coordinator, normal.studentId, NOW),
      (error) => error.code === "STUDENT_NOT_FOUND"
    );
    assert.equal((await StudentSchedule.findById(normalSchedule._id).lean()).status, "Schedule Assigned");
    await unchangedMoney(beforeUsers, beforeRecords, beforeTransactions);
  });

  test("confirmed deferred hours authorize processing and the charge stays deferred", async () => {
    const covered = await createStudent();
    const savedOnly = await createStudent();
    const short = await createStudent();
    const coveredSchedule = await createReadySchedule(covered, { creditHours: 32 });
    const savedSchedule = await createReadySchedule(savedOnly, { creditHours: 32 });
    const shortSchedule = await createReadySchedule(short, { creditHours: 33 });

    await deferredRequest(covered, coveredSchedule.schedule);
    await deferredRequest(savedOnly, savedSchedule.schedule, {
      settlementStatus: "choiceConfirmed",
    });
    await deferredRequest(short, shortSchedule.schedule);

    const demo = await ExtraHoursFinancialRecord.create({
      student: covered._id,
      requestReference: "DEMO-REQ-DEFERRED",
      amount: 1600,
      settlementOption: "deferred",
      deferredChargeReference: "DEMO-CHG-DEFERRED-001",
      installmentLabel: "Next university installment",
      occurredAt: NOW,
      status: "deferred",
      origin: "demo",
      demoKey: "demo-req98-deferred",
    });
    const charge = await ExtraHoursFinancialRecord.create({
      student: covered._id,
      requestReference: "CHG-GATE-REQUEST",
      amount: 1600,
      settlementOption: "deferred",
      deferredChargeReference: "CHG-GATE-1",
      installmentLabel: "Next university installment",
      occurredAt: NOW,
      status: "deferred",
      origin: "payment",
    });

    const processed = await processSchedule(coordinator, covered.studentId, NOW);
    assert.equal(processed.status, "Processed");
    await assert.rejects(
      () => processSchedule(coordinator, savedOnly.studentId, NOW),
      (error) => error.code === "EXTRA_HOURS_UNPAID"
    );
    await assert.rejects(
      () => processSchedule(coordinator, short.studentId, NOW),
      (error) => error.code === "EXTRA_HOURS_UNPAID" && /authorized extra/.test(error.message)
    );

    assert.equal((await ExtraHoursRequest.findOne({ student: covered._id }).lean()).settlementStatus, "deferredToNextInstallment");
    assert.equal((await ExtraHoursRequest.findOne({ student: covered._id }).lean()).paymentMethod ?? null, null);
    assert.equal((await ExtraHoursRequest.findOne({ student: savedOnly._id }).lean()).settlementStatus, "choiceConfirmed");
    assert.equal((await ExtraHoursFinancialRecord.findById(charge._id).lean()).status, "deferred");
    assert.equal((await ExtraHoursFinancialRecord.findById(charge._id).lean()).deferredChargeReference, "CHG-GATE-1");
    assert.equal((await ExtraHoursFinancialRecord.findById(demo._id).lean()).demoKey, "demo-req98-deferred");
    assert.equal((await ExtraHoursFinancialRecord.findById(demo._id).lean()).requestReference, "DEMO-REQ-DEFERRED");
    assert.equal((await ExtraHoursFinancialRecord.findById(demo._id).lean()).status, "deferred");
    assert.equal((await User.findById(covered._id).lean()).walletBalance, 2500);
    assert.equal(await WalletTransaction.countDocuments(), 0);
    assert.equal((await StudentSchedule.findById(savedSchedule.schedule._id).lean()).status, "Ready for Student Review");
    assert.equal((await StudentSchedule.findById(shortSchedule.schedule._id).lean()).status, "Ready for Student Review");
  });

  test("deferred hours stay inside the existing caps and count once", () => {
    const deferred = {
      _id: "deferred-1",
      decision: "approved",
      settlementOption: "nextInstallment",
      settlementStatus: "deferredToNextInstallment",
      schedule: "schedule-1",
      term: "term-1",
      activation: {
        schedule: "schedule-1",
        extraHoursApplied: 12,
        appliedAt: NOW,
      },
    };
    const capped = evaluateProcessingAllowance({
      student: { currentSemester: 8, gpa: 1 },
      schedule: {
        _id: "schedule-1",
        studentType: "advising",
        courses: [{ _id: "course-1", creditHours: 36 }],
      },
      term: { _id: "term-1" },
      requests: [deferred, { ...deferred }],
    });
    const probation = evaluateProcessingAllowance({
      student: { currentSemester: 5, gpa: 3.7 },
      schedule: {
        _id: "schedule-1",
        studentType: "advising",
        courses: [{ _id: "course-1", creditHours: 24 }],
      },
      term: { _id: "term-1" },
      requests: [deferred],
    });

    assert.equal(capped.paidExtraHours, 12);
    assert.equal(capped.blocked, true);
    assert.match(capped.message, /34-hour maximum/);
    assert.equal(probation.paidExtraHours, 0);
    assert.equal(probation.probation, true);
    assert.equal(probation.blocked, true);
    assert.match(probation.message, /cannot increase/);
  });
});
