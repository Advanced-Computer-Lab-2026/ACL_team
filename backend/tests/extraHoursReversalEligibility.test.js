import { after, afterEach, before, describe, test } from "node:test";
import assert from "node:assert/strict";
import mongoose from "mongoose";
import { MongoMemoryReplSet } from "mongodb-memory-server";

import AcademicTerm from "../models/AcademicTerm.js";
import Course from "../models/Course.js";
import ExtraHoursFinancialRecord from "../models/ExtraHoursFinancialRecord.js";
import ExtraHoursRequest from "../models/ExtraHoursRequest.js";
import Slot from "../models/Slot.js";
import StudentSchedule, { ADVISING_STUDENT_STATUSES } from "../models/StudentSchedule.js";
import User from "../models/User.js";
import WalletTransaction from "../models/WalletTransaction.js";
import {
  evaluateExtraHoursReversal,
  loadExtraHoursReversalEligibility,
} from "../services/extraHoursReversalEligibility.js";

let replSet;
let sequence = 0;
let termSequence = 0;
let slotSequence = 0;

const INSTALLMENT = "Next university installment";
const LOCKED_STATUSES = ADVISING_STUDENT_STATUSES.filter(
  (status) => status !== "Draft" && status !== "Reopened"
);

before(async () => {
  replSet = await MongoMemoryReplSet.create({ replSet: { count: 1 } });
  await mongoose.connect(replSet.getUri());
});

after(async () => {
  await mongoose.disconnect();
  await replSet?.stop();
});

afterEach(async () => {
  for (const collection of Object.values(mongoose.connection.collections)) {
    await collection.deleteMany({});
  }
});

function idOf(value) {
  return String(value?._id ?? value);
}

function assertRefused(result, code) {
  assert.equal(result.allowed, false);
  assert.equal(result.code, code);
  assert.equal(typeof result.message, "string");
  assert.ok(result.message.length > 0);
  assert.deepEqual(result.removableCourseIds, []);
  assert.deepEqual(result.preservedByOtherActivation, []);
  assert.deepEqual(result.preservedAlreadyPresent, []);
}

function assertAllowed(result) {
  assert.equal(result.allowed, true);
  assert.equal(result.code, null);
  assert.equal(result.message, "This charge can be reversed.");
}

function stable(value) {
  if (Array.isArray(value)) return value.map(stable);
  if (value instanceof Date) return value.toISOString();
  if (value && typeof value.toHexString === "function") return value.toHexString();
  if (value && typeof value === "object") {
    return Object.keys(value)
      .sort()
      .reduce((copy, key) => {
        copy[key] = stable(value[key]);
        return copy;
      }, {});
  }
  return value;
}

async function databaseSnapshot() {
  const models = [
    ExtraHoursFinancialRecord,
    ExtraHoursRequest,
    User,
    WalletTransaction,
    StudentSchedule,
    Slot,
    Course,
  ];
  const snapshot = [];

  for (const model of models) {
    const docs = await model.find().lean();
    snapshot.push([
      model.modelName,
      docs.map((doc) => JSON.stringify(stable(doc))).sort(),
    ]);
  }

  return snapshot;
}

async function readOnly(run) {
  const before = await databaseSnapshot();
  const result = await run();
  assert.deepEqual(await databaseSnapshot(), before);
  return result;
}

function check(recordId) {
  return readOnly(() => loadExtraHoursReversalEligibility(String(recordId)));
}

async function createUser({ role, walletBalance = 5000, studentId }) {
  sequence += 1;
  const fields = {
    fullName: `${role} ${sequence}`,
    email: `${role}-${sequence}@guc.edu.eg`,
    password: "test-password",
    role,
    active: true,
  };

  if (role === "student") {
    fields.studentType = "advising";
    fields.studentId = studentId ?? `02-${String(sequence).padStart(5, "0")}`;
    fields.walletBalance = walletBalance;
  }

  return User.create(fields);
}

async function createTerm(season = "Winter") {
  termSequence += 1;
  const startYear = 2030 + termSequence;
  return AcademicTerm.create({
    academicYear: `${startYear}/${startYear + 1}`,
    season,
    termStart: new Date("2030-09-01"),
    termEnd: new Date("2031-01-15"),
    teachingStart: new Date("2030-10-01"),
    teachingEnd: new Date("2031-01-01"),
    advisingDeadline: new Date("2030-09-20"),
    swapDeadline: new Date("2030-09-25"),
  });
}

async function createCourse(code, creditHours = 2) {
  return Course.create({ code, name: code, creditHours });
}

function courseRow(course) {
  return {
    course: course._id,
    courseCode: course.code,
    creditHours: course.creditHours,
  };
}

function priced(courses) {
  const items = courses.map((course) => ({
    courseCode: course.code,
    courseName: course.name,
    hours: course.creditHours,
    repeated: false,
    pricePerHour: 800,
    subtotal: course.creditHours * 800,
  }));
  return {
    items,
    requestedHours: items.reduce((sum, item) => sum + item.hours, 0),
    totalCost: items.reduce((sum, item) => sum + item.subtotal, 0),
  };
}

async function createSlot(course, term) {
  slotSequence += 1;
  return Slot.create({
    offering: new mongoose.Types.ObjectId(),
    course: course._id,
    term: term._id,
    type: "Lecture",
    groupNumber: slotSequence,
    day: "Monday",
    startTime: "10:00",
    endTime: "11:30",
    room: `H${slotSequence}`,
    maxCapacity: 30,
  });
}

async function buildCharge({
  settlement = "wallet",
  scheduleStatus = "Draft",
  studentType = "advising",
  added = null,
  already = [],
  slotCourses = [],
} = {}) {
  const advisor = await createUser({ role: "advisor" });
  const student = await createUser({ role: "student" });
  const term = await createTerm(settlement === "deferred" ? "Spring" : "Winter");
  const addedCourses = added ?? [await createCourse(`CSEN ${700 + sequence}`)];
  const selected = [...already, ...addedCourses];
  const price = priced(selected);
  const slots = [];

  for (const course of slotCourses) {
    slots.push(await createSlot(course, term));
  }

  const schedule = await StudentSchedule.create({
    student: student._id,
    term: term._id,
    studentType,
    status: scheduleStatus,
    courses: selected.map((course) => course._id),
    slots: slots.map((slot) => slot._id),
  });
  const paidAt = new Date("2026-10-02T10:00:00.000Z");
  const requestFields = {
    student: student._id,
    advisor: advisor._id,
    items: price.items,
    requestedHours: price.requestedHours,
    totalCost: price.totalCost,
    decision: "approved",
    decisionNote: "Approved for testing.",
    schedule: schedule._id,
    term: term._id,
    eligibility: {
      probation: false,
      graduatingWithinOneYear: false,
      standardAllowance: 30,
      maxExtraHours: 6,
    },
    activation: {
      schedule: schedule._id,
      extraHoursApplied: price.requestedHours,
      appliedAt: paidAt,
      addedCourses: addedCourses.map(courseRow),
      alreadyPresent: already.map(courseRow),
    },
  };

  if (settlement === "deferred") {
    requestFields.settlementOption = "nextInstallment";
    requestFields.settlementStatus = "deferredToNextInstallment";
  } else if (settlement === "gateway") {
    requestFields.settlementOption = "payNow";
    requestFields.settlementStatus = "paid";
    requestFields.paymentMethod = "gateway";
    requestFields.paidAt = paidAt;
    requestFields.settledCapture = {
      transactionId: "paymob-txn-1",
      currency: "EGP",
      capturedAt: paidAt,
    };
  } else {
    requestFields.settlementOption = "payNow";
    requestFields.settlementStatus = "paid";
    requestFields.paymentMethod = "wallet";
    requestFields.paidAt = paidAt;
  }

  const request = await ExtraHoursRequest.create(requestFields);
  const recordFields = {
    student: student._id,
    requestReference: String(request._id),
    amount: price.totalCost,
    occurredAt: paidAt,
    origin: "payment",
  };

  if (settlement === "deferred") {
    recordFields.settlementOption = "deferred";
    recordFields.status = "deferred";
    recordFields.deferredChargeReference = `CHG-${new mongoose.Types.ObjectId().toString()}`;
    recordFields.installmentLabel = INSTALLMENT;
  } else if (settlement === "gateway") {
    recordFields.settlementOption = "gateway";
    recordFields.status = "paid";
    recordFields.transactionReference = "paymob-txn-1";
  } else {
    recordFields.settlementOption = "wallet";
    recordFields.status = "paid";
    recordFields.transactionReference = `wallet-txn-${String(request._id)}`;
  }

  const record = await ExtraHoursFinancialRecord.create(recordFields);

  if (settlement === "deferred") {
    request.deferredConfirmation = {
      financialRecord: record._id,
      deferredChargeReference: record.deferredChargeReference,
      installmentLabel: INSTALLMENT,
      amount: price.totalCost,
      confirmedAt: paidAt,
    };
    await request.save();
  }

  return { advisor, student, term, schedule, request, record, addedCourses, already, totalCost: price.totalCost };
}

async function coverWithRequest(charge, { courses, settlementStatus = "paid", activation }) {
  const price = priced(courses);
  return ExtraHoursRequest.create({
    student: charge.student._id,
    advisor: charge.advisor._id,
    items: price.items,
    requestedHours: price.requestedHours,
    totalCost: price.totalCost,
    decision: "approved",
    decisionNote: "Covered by another request.",
    settlementOption: "payNow",
    settlementStatus,
    paymentMethod: settlementStatus === "paid" ? "wallet" : undefined,
    paidAt: settlementStatus === "paid" ? new Date("2026-10-03T10:00:00.000Z") : undefined,
    schedule: charge.schedule._id,
    term: charge.term._id,
    activation,
  });
}

describe("extra-hours reversal eligibility", { concurrency: false }, () => {
  test("a paid wallet charge on a draft schedule can be reversed", async () => {
    const course = await createCourse("CSEN 701");
    const charge = await buildCharge({ settlement: "wallet", added: [course] });

    const result = await check(charge.record._id);

    assertAllowed(result);
    assert.deepEqual(result.removableCourseIds, [idOf(course)]);
    assert.deepEqual(result.preservedByOtherActivation, []);
    assert.deepEqual(result.preservedAlreadyPresent, []);
  });

  test("a paid gateway charge can be reversed without reading a wallet debit", async () => {
    const course = await createCourse("CSEN 702");
    const charge = await buildCharge({ settlement: "gateway", added: [course] });

    const result = await check(charge.record._id);

    assertAllowed(result);
    assert.deepEqual(result.removableCourseIds, [idOf(course)]);
    assert.equal(await WalletTransaction.countDocuments(), 0);
  });

  test("an unpaid deferred charge on a reopened schedule can be reversed", async () => {
    const course = await createCourse("CSEN 703");
    const charge = await buildCharge({
      settlement: "deferred",
      scheduleStatus: "Reopened",
      added: [course],
    });

    const result = await check(charge.record._id);

    assertAllowed(result);
    assert.deepEqual(result.removableCourseIds, [idOf(course)]);
    assert.equal(charge.record.status, "deferred");
    assert.equal(await User.findById(charge.student._id).then((user) => user.walletBalance), 5000);
  });

  test("a refunded, cancelled, or already marked charge is refused", async () => {
    const refunded = await buildCharge({ settlement: "wallet" });
    await ExtraHoursFinancialRecord.updateOne(
      { _id: refunded.record._id },
      { status: "refunded", reversedAt: new Date(), reversalNote: "Refunded to wallet." }
    );
    const cancelled = await buildCharge({ settlement: "deferred" });
    await ExtraHoursFinancialRecord.updateOne(
      { _id: cancelled.record._id },
      { status: "cancelled", reversedAt: new Date(), reversalNote: "Deferred charge cancelled." }
    );
    const marked = await buildCharge({ settlement: "gateway" });
    await ExtraHoursFinancialRecord.updateOne(
      { _id: marked.record._id },
      { reversedAt: new Date("2026-10-04T10:00:00.000Z") }
    );

    assertRefused(await check(refunded.record._id), "ALREADY_REVERSED");
    assertRefused(await check(cancelled.record._id), "ALREADY_REVERSED");
    assertRefused(await check(marked.record._id), "ALREADY_REVERSED");
  });

  test("demo and failed charges are refused", async () => {
    const student = await createUser({ role: "student" });
    const demo = await ExtraHoursFinancialRecord.create({
      student: student._id,
      requestReference: "DEMO-REQ-WALLET-PAID",
      amount: 800,
      settlementOption: "wallet",
      transactionReference: "DEMO-TXN-WALLET-001",
      occurredAt: new Date("2026-09-05T10:00:00.000Z"),
      status: "paid",
      origin: "demo",
      demoKey: "demo-req102-paid",
    });
    const failed = await buildCharge({ settlement: "gateway" });
    await ExtraHoursFinancialRecord.updateOne({ _id: failed.record._id }, { status: "failed" });

    assertRefused(await check(demo._id), "DEMO_RECORD");
    assertRefused(await check(failed.record._id), "INELIGIBLE_STATUS");
  });

  test("a pending or incomplete charge is refused", async () => {
    const pending = await buildCharge({ settlement: "wallet" });
    await ExtraHoursRequest.updateOne(
      { _id: pending.request._id },
      { settlementStatus: "gatewayPending" }
    );
    assertRefused(await check(pending.record._id), "SETTLEMENT_MISMATCH");

    const incomplete = evaluateExtraHoursReversal({
      record: {
        _id: new mongoose.Types.ObjectId(),
        student: new mongoose.Types.ObjectId(),
        requestReference: String(new mongoose.Types.ObjectId()),
        amount: 1600,
        settlementOption: "wallet",
        occurredAt: new Date(),
        status: "paid",
        origin: "payment",
      },
    });
    const notOpen = evaluateExtraHoursReversal({
      record: {
        _id: new mongoose.Types.ObjectId(),
        student: new mongoose.Types.ObjectId(),
        requestReference: String(new mongoose.Types.ObjectId()),
        amount: 1600,
        settlementOption: "gateway",
        transactionReference: "paymob-pending",
        occurredAt: new Date(),
        status: "pending",
        origin: "payment",
      },
    });

    assertRefused(incomplete, "INCOMPLETE_RECORD");
    assertRefused(notOpen, "INELIGIBLE_STATUS");
  });

  test("the record must belong to the request's student", async () => {
    const charge = await buildCharge({ settlement: "wallet" });
    const other = await createUser({ role: "student" });
    await ExtraHoursFinancialRecord.updateOne({ _id: charge.record._id }, { student: other._id });

    assertRefused(await check(charge.record._id), "STUDENT_MISMATCH");
  });

  test("a missing or different request is refused", async () => {
    const charge = await buildCharge({ settlement: "wallet" });
    const stored = await ExtraHoursFinancialRecord.findById(charge.record._id).lean();
    const request = await ExtraHoursRequest.findById(charge.request._id).lean();
    await ExtraHoursFinancialRecord.updateOne(
      { _id: charge.record._id },
      { requestReference: String(new mongoose.Types.ObjectId()) }
    );

    assertRefused(await check(charge.record._id), "REQUEST_NOT_FOUND");
    assertRefused(
      evaluateExtraHoursReversal({
        record: { ...stored, requestReference: String(new mongoose.Types.ObjectId()) },
        request,
      }),
      "REQUEST_MISMATCH"
    );
  });

  test("the request term must match the schedule term", async () => {
    const charge = await buildCharge({ settlement: "wallet" });
    const otherTerm = await createTerm("Summer");
    await ExtraHoursRequest.updateOne({ _id: charge.request._id }, { term: otherTerm._id });

    assertRefused(await check(charge.record._id), "TERM_MISMATCH");
  });

  test("the stored amount must match the approved cost", async () => {
    const charge = await buildCharge({ settlement: "wallet" });
    await ExtraHoursFinancialRecord.updateOne({ _id: charge.record._id }, { amount: 1 });

    assertRefused(await check(charge.record._id), "AMOUNT_MISMATCH");
    assert.notEqual(charge.totalCost, 1);
  });

  test("a request without activation metadata is refused", async () => {
    const missing = await buildCharge({ settlement: "wallet" });
    await ExtraHoursRequest.updateOne({ _id: missing.request._id }, { $unset: { activation: "" } });
    const undated = await buildCharge({ settlement: "gateway" });
    await ExtraHoursRequest.updateOne(
      { _id: undated.request._id },
      { $unset: { "activation.appliedAt": "" } }
    );
    const unlinked = await buildCharge({ settlement: "deferred" });
    await StudentSchedule.deleteOne({ _id: unlinked.schedule._id });

    assertRefused(await check(missing.record._id), "MISSING_ACTIVATION");
    assertRefused(await check(undated.record._id), "MISSING_ACTIVATION");
    assertRefused(await check(unlinked.record._id), "NO_SCHEDULE");
  });

  test("activation metadata that does not match the approved courses is refused", async () => {
    const mismatchedCourses = await buildCharge({ settlement: "wallet" });
    await ExtraHoursRequest.updateOne(
      { _id: mismatchedCourses.request._id },
      { $set: { "activation.addedCourses": [], "activation.alreadyPresent": [] } }
    );
    const mismatchedHours = await buildCharge({ settlement: "gateway" });
    await ExtraHoursRequest.updateOne(
      { _id: mismatchedHours.request._id },
      { $set: { "activation.extraHoursApplied": 99 } }
    );

    assertRefused(await check(mismatchedCourses.record._id), "INCONSISTENT_ACTIVATION");
    assertRefused(await check(mismatchedHours.record._id), "INCONSISTENT_ACTIVATION");
  });

  test("a processed or otherwise finalized schedule is refused", async () => {
    for (const status of LOCKED_STATUSES) {
      const charge = await buildCharge({ scheduleStatus: status });
      const result = await check(charge.record._id);
      assertRefused(result, "SCHEDULE_NOT_EDITABLE");
      if (status === "Processed") {
        assert.match(result.message, /processed schedule/i);
      }
    }

    const normal = await buildCharge({ studentType: "normal" });
    assertRefused(await check(normal.record._id), "SCHEDULE_NOT_ADVISING");
  });

  test("a draft or reopened schedule with a slot on an added course is refused", async () => {
    for (const status of ["Draft", "Reopened"]) {
      const course = await createCourse(`CSEN ${710 + slotSequence}`);
      const charge = await buildCharge({
        scheduleStatus: status,
        added: [course],
        slotCourses: [course],
      });
      assertRefused(await check(charge.record._id), "COURSE_HAS_SLOT");
    }

    const shared = await createCourse("CSEN 720");
    const covered = await buildCharge({ added: [shared], slotCourses: [shared] });
    await coverWithRequest(covered, {
      courses: [shared],
      activation: {
        schedule: covered.schedule._id,
        extraHoursApplied: shared.creditHours,
        appliedAt: new Date("2026-10-03T10:00:00.000Z"),
        addedCourses: [],
        alreadyPresent: [courseRow(shared)],
      },
    });
    assertRefused(await check(covered.record._id), "COURSE_HAS_SLOT");

    const unreadable = await buildCharge({ settlement: "wallet" });
    await StudentSchedule.updateOne(
      { _id: unreadable.schedule._id },
      { $push: { slots: new mongoose.Types.ObjectId() } }
    );
    assertRefused(await check(unreadable.record._id), "SLOTS_UNAVAILABLE");
  });

  test("an added course that is no longer on the schedule is refused", async () => {
    const existing = await createCourse("CSEN 730");
    const added = await createCourse("DMET 730");
    const charge = await buildCharge({ added: [added], already: [existing] });
    await StudentSchedule.updateOne(
      { _id: charge.schedule._id },
      { $set: { courses: [existing._id] } }
    );

    assertRefused(await check(charge.record._id), "COURSE_MISSING");
  });

  test("courses already present before activation are preserved", async () => {
    const existing = await createCourse("CSEN 740");
    const added = await createCourse("DMET 740");
    const charge = await buildCharge({
      added: [added],
      already: [existing],
      slotCourses: [existing],
    });

    const result = await check(charge.record._id);

    assertAllowed(result);
    assert.deepEqual(result.removableCourseIds, [idOf(added)]);
    assert.deepEqual(result.preservedByOtherActivation, []);
    assert.deepEqual(result.preservedAlreadyPresent, [
      { courseId: idOf(existing), courseCode: "CSEN 740" },
    ]);
  });

  test("a course covered by another active activation stays on the schedule", async () => {
    const shared = await createCourse("CSEN 750");
    const own = await createCourse("DMET 750");
    const charge = await buildCharge({ added: [shared, own] });
    const sibling = await coverWithRequest(charge, {
      courses: [shared],
      activation: {
        schedule: charge.schedule._id,
        extraHoursApplied: shared.creditHours,
        appliedAt: new Date("2026-10-03T10:00:00.000Z"),
        addedCourses: [],
        alreadyPresent: [courseRow(shared)],
      },
    });

    const result = await check(charge.record._id);

    assertAllowed(result);
    assert.deepEqual(result.removableCourseIds, [idOf(own)]);
    assert.deepEqual(result.preservedByOtherActivation, [
      {
        courseId: idOf(shared),
        courseCode: "CSEN 750",
        coveringRequestIds: [idOf(sibling)],
      },
    ]);
  });

  test("an active activation for a different course does not keep a removable course", async () => {
    const course = await createCourse("CSEN 760");
    const otherCourse = await createCourse("MATH 760");
    const charge = await buildCharge({ added: [course] });
    await coverWithRequest(charge, {
      courses: [otherCourse],
      activation: {
        schedule: charge.schedule._id,
        extraHoursApplied: otherCourse.creditHours,
        appliedAt: new Date("2026-10-03T10:00:00.000Z"),
        addedCourses: [courseRow(otherCourse)],
        alreadyPresent: [],
      },
    });
    await coverWithRequest(charge, {
      courses: [course],
      settlementStatus: "refunded",
      activation: {
        schedule: charge.schedule._id,
        extraHoursApplied: course.creditHours,
        appliedAt: new Date("2026-10-01T10:00:00.000Z"),
        addedCourses: [courseRow(course)],
        alreadyPresent: [],
      },
    });

    const result = await check(charge.record._id);

    assertAllowed(result);
    assert.deepEqual(result.removableCourseIds, [idOf(course)]);
    assert.deepEqual(result.preservedByOtherActivation, []);
  });

  test("another paid request that does not record the shared course blocks reversal", async () => {
    const course = await createCourse("CSEN 770");
    const charge = await buildCharge({ added: [course] });
    const price = priced([course]);
    await ExtraHoursRequest.create({
      student: charge.student._id,
      advisor: charge.advisor._id,
      items: price.items,
      requestedHours: price.requestedHours,
      totalCost: price.totalCost,
      decision: "approved",
      settlementOption: "payNow",
      settlementStatus: "paid",
      paymentMethod: "wallet",
      paidAt: new Date("2026-10-03T10:00:00.000Z"),
      schedule: charge.schedule._id,
      term: charge.term._id,
    });

    assertRefused(await check(charge.record._id), "OTHER_ACTIVATION_UNKNOWN");
  });

  test("eligibility reads do not write financial, request, wallet, or schedule data", async () => {
    const course = await createCourse("CSEN 780");
    const eligible = await buildCharge({ settlement: "wallet", added: [course] });
    const refused = await buildCharge({ scheduleStatus: "Processed" });

    assert.equal(await WalletTransaction.countDocuments(), 0);
    const allowed = await check(eligible.record._id);
    const blocked = await check(refused.record._id);
    const missing = await readOnly(() =>
      loadExtraHoursReversalEligibility(String(new mongoose.Types.ObjectId()))
    );
    const malformed = await readOnly(() => loadExtraHoursReversalEligibility("not-an-id"));

    assertAllowed(allowed);
    assert.deepEqual(allowed.removableCourseIds, [idOf(course)]);
    assertRefused(blocked, "SCHEDULE_NOT_EDITABLE");
    assertRefused(missing, "FINANCIAL_RECORD_NOT_FOUND");
    assertRefused(malformed, "FINANCIAL_RECORD_NOT_FOUND");
    assert.equal(await WalletTransaction.countDocuments(), 0);
    assert.equal(await ExtraHoursFinancialRecord.findById(eligible.record._id).then((row) => row.status), "paid");
    assert.equal(await ExtraHoursRequest.findById(eligible.request._id).then((row) => row.settlementStatus), "paid");
    assert.deepEqual(
      (await StudentSchedule.findById(eligible.schedule._id).lean()).courses.map(String),
      [idOf(course)]
    );
  });
});
