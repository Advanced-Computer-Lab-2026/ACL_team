import { after, afterEach, before, describe, test } from "node:test";
import assert from "node:assert/strict";
import mongoose from "mongoose";
import { MongoMemoryReplSet } from "mongodb-memory-server";

import AcademicTerm from "../models/AcademicTerm.js";
import Course from "../models/Course.js";
import ExtraHoursFinancialRecord from "../models/ExtraHoursFinancialRecord.js";
import ExtraHoursRequest from "../models/ExtraHoursRequest.js";
import Notification from "../models/Notification.js";
import Slot from "../models/Slot.js";
import StudentSchedule from "../models/StudentSchedule.js";
import User from "../models/User.js";
import WalletTransaction from "../models/WalletTransaction.js";
import { reverseExtraHoursCharge } from "../services/extraHoursReversalService.js";

let replSet;
let sequence = 0;
let termSequence = 0;
let slotSequence = 0;
const INSTALLMENT = "Next university installment";

before(async () => {
  replSet = await MongoMemoryReplSet.create({ replSet: { count: 1 } });
  await mongoose.connect(replSet.getUri());
  await Promise.all([
    WalletTransaction.createIndexes(),
    ExtraHoursFinancialRecord.createIndexes(),
    ExtraHoursRequest.createIndexes(),
    StudentSchedule.createIndexes(),
  ]);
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

function piastres(amount) {
  const [whole, frac] = Number(amount).toFixed(2).split(".");
  return Number(whole) * 100 + Number(frac);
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

async function snapshot() {
  const models = [ExtraHoursFinancialRecord, ExtraHoursRequest, User, WalletTransaction, StudentSchedule, Slot];
  const rows = [];
  for (const model of models) {
    const docs = await model.find().lean();
    rows.push([model.modelName, docs.map((doc) => JSON.stringify(stable(doc))).sort()]);
  }
  return rows;
}

async function expectUnchanged(run, code) {
  const before = await snapshot();
  await assert.rejects(run, (error) => {
    assert.equal(error.code, code);
    return true;
  });
  assert.deepEqual(await snapshot(), before);
}

async function createUser({ role, walletBalance = 5000 }) {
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
    fields.studentId = `02-${String(sequence).padStart(5, "0")}`;
    fields.walletBalance = walletBalance;
  }
  return User.create(fields);
}

async function createTerm(season = "Winter") {
  termSequence += 1;
  const startYear = 2040 + termSequence;
  return AcademicTerm.create({
    academicYear: `${startYear}/${startYear + 1}`,
    season,
    termStart: new Date("2040-09-01"),
    termEnd: new Date("2041-01-15"),
    teachingStart: new Date("2040-10-01"),
    teachingEnd: new Date("2041-01-01"),
    advisingDeadline: new Date("2040-09-20"),
    swapDeadline: new Date("2040-09-25"),
  });
}

async function createCourse(code) {
  return Course.create({ code, name: code, creditHours: 2 });
}

function courseRow(course) {
  return { course: course._id, courseCode: course.code, creditHours: course.creditHours };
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
  added,
  already = [],
  slotCourses = [],
  walletBalance,
} = {}) {
  const advisor = await createUser({ role: "advisor" });
  const student = await createUser({ role: "student", walletBalance: walletBalance ?? 5000 });
  const term = await createTerm(settlement === "deferred" ? "Spring" : "Winter");
  const addedCourses = added ?? [await createCourse(`CSEN ${800 + sequence}`)];
  const selected = [...already, ...addedCourses];
  const price = priced(selected);
  const slots = [];
  for (const course of slotCourses) slots.push(await createSlot(course, term));

  const schedule = await StudentSchedule.create({
    student: student._id,
    term: term._id,
    studentType: "advising",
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
      reference: "order-1",
      transactionId: "paymob-txn-1",
      amountPiastres: piastres(price.totalCost),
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
    recordFields.transactionReference = `pending-${String(request._id)}`;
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

  let debit = null;
  if (settlement === "wallet") {
    const balanceAfter = (walletBalance ?? 5000) - price.totalCost;
    await User.updateOne({ _id: student._id }, { walletBalance: balanceAfter });
    debit = await WalletTransaction.create({
      student: student._id,
      type: "debit",
      amount: price.totalCost,
      description: "Extra-hours payment from wallet",
      balanceAfter,
      relatedType: "extraHoursRequest",
      relatedId: request._id,
    });
    record.transactionReference = String(debit._id);
    await record.save();
  }

  return {
    advisor,
    student,
    term,
    schedule,
    request,
    record,
    debit,
    addedCourses,
    already,
    totalCost: price.totalCost,
  };
}

async function coverWithRequest(charge, course) {
  const price = priced([course]);
  return ExtraHoursRequest.create({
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
    activation: {
      schedule: charge.schedule._id,
      extraHoursApplied: course.creditHours,
      appliedAt: new Date("2026-10-03T10:00:00.000Z"),
      addedCourses: [],
      alreadyPresent: [courseRow(course)],
    },
  });
}

describe("extra-hours charge reversal", { concurrency: false }, () => {
  test("a wallet payment is refunded once and the original debit stays", async () => {
    const actor = await createUser({ role: "coordinator" });
    const course = await createCourse("CSEN 811");
    const charge = await buildCharge({ settlement: "wallet", added: [course], walletBalance: 5000 });

    const result = await reverseExtraHoursCharge({ actor, recordId: String(charge.record._id) });

    assert.equal(result.record.status, "refunded");
    // Req 117: the student is told about the refund
    assert.equal(await Notification.countDocuments({ recipient: charge.student._id, type: "extraHoursRefunded" }), 1);
    assert.equal(result.record.reversalNote, "Refunded the approved amount to the student wallet.");
    assert.equal(result.record.transactionReference, String(charge.debit._id));
    assert.equal(result.request.settlementStatus, "refunded");
    assert.equal(result.walletBalance, 5000);
    assert.equal(result.credit.amount, charge.totalCost);
    assert.equal(result.credit.balanceAfter, 5000);
    assert.equal(result.credit.relatedId, String(charge.request._id));
    assert.deepEqual(result.removedCourseIds, [idOf(course)]);

    const debits = await WalletTransaction.find({ type: "debit" }).lean();
    const credits = await WalletTransaction.find({ type: "credit" }).lean();
    assert.equal(debits.length, 1);
    assert.equal(String(debits[0]._id), String(charge.debit._id));
    assert.equal(debits[0].amount, charge.totalCost);
    assert.equal(credits.length, 1);
    assert.equal(credits[0].description, "Refund of extra-hours payment");
    assert.equal(credits[0].relatedType, "extraHoursRequest");

    const storedRequest = await ExtraHoursRequest.findById(charge.request._id).lean();
    assert.equal(storedRequest.settlementStatus, "refunded");
    assert.equal(storedRequest.activation.addedCourses[0].courseCode, "CSEN 811");
    assert.equal(String(storedRequest.activation.schedule), String(charge.schedule._id));
    const storedSchedule = await StudentSchedule.findById(charge.schedule._id).lean();
    assert.deepEqual(storedSchedule.courses.map(String), []);
    assert.equal(storedSchedule.status, "Draft");
  });

  test("a gateway payment is refunded to the wallet and Paymob is not called", async () => {
    const actor = await createUser({ role: "coordinator" });
    const course = await createCourse("CSEN 812");
    const charge = await buildCharge({ settlement: "gateway", added: [course] });
    const duplicate = {
      reference: "dup-order",
      orderId: "99",
      transactionId: "paymob-txn-dup",
      amountPiastres: piastres(charge.totalCost),
      currency: "EGP",
      detectedAt: new Date("2026-10-02T11:00:00.000Z"),
    };
    await ExtraHoursRequest.updateOne(
      { _id: charge.request._id },
      { $push: { duplicateGatewayCaptures: duplicate } }
    );
    const originalFetch = globalThis.fetch;
    let fetchCalls = 0;
    globalThis.fetch = async () => {
      fetchCalls += 1;
      throw new Error("Paymob was called");
    };

    try {
      const result = await reverseExtraHoursCharge({ actor, recordId: String(charge.record._id) });
      assert.equal(fetchCalls, 0);
      assert.equal(result.record.status, "refunded");
      assert.equal(result.record.transactionReference, "paymob-txn-1");
      assert.equal(result.walletBalance, 6600);
      assert.equal(result.credit.amount, 1600);
      assert.equal(await WalletTransaction.countDocuments({ type: "debit" }), 0);
      assert.equal(await WalletTransaction.countDocuments({ type: "credit" }), 1);

      const stored = await ExtraHoursRequest.findById(charge.request._id).lean();
      assert.equal(stored.settledCapture.transactionId, "paymob-txn-1");
      assert.equal(stored.settledCapture.amountPiastres, 160000);
      assert.equal(stored.settledCapture.currency, "EGP");
      assert.equal(stored.duplicateGatewayCaptures.length, 1);
      assert.equal(stored.duplicateGatewayCaptures[0].transactionId, "paymob-txn-dup");
      assert.equal(stored.activation.addedCourses[0].courseCode, "CSEN 812");
    } finally {
      globalThis.fetch = originalFetch;
    }
  });

  test("a deferred charge is cancelled without a wallet transaction", async () => {
    const actor = await createUser({ role: "administrator" });
    const course = await createCourse("CSEN 813");
    const charge = await buildCharge({
      settlement: "deferred",
      scheduleStatus: "Reopened",
      added: [course],
    });
    const reference = charge.record.deferredChargeReference;

    const result = await reverseExtraHoursCharge({ actor, recordId: String(charge.record._id) });

    assert.equal(result.record.status, "cancelled");
    // Req 117: the student is told the deferred charge was cancelled
    assert.equal(await Notification.countDocuments({ recipient: charge.student._id, type: "extraHoursChargeCancelled" }), 1);
    assert.equal(result.record.deferredChargeReference, reference);
    assert.equal(result.record.transactionReference, null);
    assert.equal(result.record.reversalNote, "Cancelled the unpaid deferred charge. The wallet was not credited.");
    assert.equal(result.request.settlementStatus, "cancelled");
    assert.equal(result.walletBalance, 5000);
    assert.equal(result.credit, null);
    assert.equal(await WalletTransaction.countDocuments(), 0);
    assert.equal((await User.findById(charge.student._id)).walletBalance, 5000);
    const stored = await ExtraHoursRequest.findById(charge.request._id).lean();
    assert.equal(stored.deferredConfirmation.deferredChargeReference, reference);
    assert.equal(stored.activation.extraHoursApplied, 2);
    assert.deepEqual((await StudentSchedule.findById(charge.schedule._id)).courses.map(String), []);
  });

  test("a second reversal does not issue another credit", async () => {
    const actor = await createUser({ role: "coordinator" });
    const charge = await buildCharge({ settlement: "wallet", walletBalance: 5000 });
    await reverseExtraHoursCharge({ actor, recordId: String(charge.record._id) });

    await expectUnchanged(
      () => reverseExtraHoursCharge({ actor, recordId: String(charge.record._id) }),
      "ALREADY_REVERSED"
    );
    assert.equal(await WalletTransaction.countDocuments({ type: "credit" }), 1);
  });

  test("concurrent reversals issue only one credit", async () => {
    const actor = await createUser({ role: "coordinator" });
    const charge = await buildCharge({ settlement: "gateway" });
    const recordId = String(charge.record._id);
    const results = await Promise.allSettled([
      reverseExtraHoursCharge({ actor, recordId }),
      reverseExtraHoursCharge({ actor, recordId }),
    ]);

    const fulfilled = results.filter((result) => result.status === "fulfilled");
    const rejected = results.filter((result) => result.status === "rejected");
    assert.equal(fulfilled.length, 1);
    assert.equal(rejected.length, 1);
    assert.ok(["ALREADY_REVERSED", "REVERSAL_CONFLICT", "SCHEDULE_CHANGED"].includes(rejected[0].reason.code));
    assert.equal(await WalletTransaction.countDocuments({ type: "credit" }), 1);
    assert.equal((await ExtraHoursFinancialRecord.findById(recordId)).status, "refunded");
    assert.equal((await User.findById(charge.student._id)).walletBalance, 6600);
  });

  test("a failed credit rolls back the refund, request, schedule, and wallet", async () => {
    const actor = await createUser({ role: "coordinator" });
    const course = await createCourse("CSEN 814");
    const charge = await buildCharge({ settlement: "wallet", added: [course], walletBalance: 5000 });
    const before = await snapshot();
    const originalUpdate = User.findOneAndUpdate;
    User.findOneAndUpdate = function rejectCredit(...args) {
      const update = args[1];
      if (update?.$inc?.walletBalance > 0) {
        throw new Error("forced reversal failure");
      }
      return originalUpdate.apply(this, args);
    };

    try {
      await assert.rejects(
        () => reverseExtraHoursCharge({ actor, recordId: String(charge.record._id) }),
        (error) => error.message === "forced reversal failure"
      );
      assert.deepEqual(await snapshot(), before);
    } finally {
      User.findOneAndUpdate = originalUpdate;
    }
    assert.equal((await ExtraHoursFinancialRecord.findById(charge.record._id)).status, "paid");
    assert.equal((await ExtraHoursRequest.findById(charge.request._id)).settlementStatus, "paid");
    assert.deepEqual((await StudentSchedule.findById(charge.schedule._id)).courses.map(String), [idOf(course)]);
    assert.equal(await WalletTransaction.countDocuments({ type: "credit" }), 0);
  });

  test("a database without transactions does not write a reversal", async () => {
    const actor = await createUser({ role: "coordinator" });
    const charge = await buildCharge({ settlement: "deferred" });
    const before = await snapshot();
    const original = mongoose.startSession;
    mongoose.startSession = async () => {
      throw new Error("Transaction numbers are only allowed on a replica set member or mongos");
    };

    try {
      await assert.rejects(
        () => reverseExtraHoursCharge({ actor, recordId: String(charge.record._id) }),
        (error) => {
          assert.equal(error.status, 503);
          assert.equal(error.code, "TRANSACTIONS_UNAVAILABLE");
          return true;
        }
      );
    } finally {
      mongoose.startSession = original;
    }

    assert.deepEqual(await snapshot(), before);
  });

  test("a processed schedule and an assigned slot block reversal", async () => {
    const actor = await createUser({ role: "coordinator" });
    const processed = await buildCharge({ scheduleStatus: "Processed" });
    const slottedCourse = await createCourse("CSEN 815");
    const slotted = await buildCharge({
      settlement: "gateway",
      added: [slottedCourse],
      slotCourses: [slottedCourse],
    });

    await expectUnchanged(
      () => reverseExtraHoursCharge({ actor, recordId: String(processed.record._id) }),
      "SCHEDULE_NOT_EDITABLE"
    );
    await expectUnchanged(
      () => reverseExtraHoursCharge({ actor, recordId: String(slotted.record._id) }),
      "COURSE_HAS_SLOT"
    );
  });

  test("a covered course stays and only the uncovered added course is removed", async () => {
    const actor = await createUser({ role: "coordinator" });
    const shared = await createCourse("CSEN 816");
    const own = await createCourse("DMET 816");
    const existing = await createCourse("MATH 816");
    const charge = await buildCharge({
      settlement: "wallet",
      added: [shared, own],
      already: [existing],
      walletBalance: 8000,
    });
    await coverWithRequest(charge, shared);

    const result = await reverseExtraHoursCharge({ actor, recordId: String(charge.record._id) });
    const remaining = (await StudentSchedule.findById(charge.schedule._id)).courses.map(String).sort();

    assert.deepEqual(result.removedCourseIds, [idOf(own)]);
    assert.deepEqual(remaining, [idOf(existing), idOf(shared)].sort());
    const stored = await ExtraHoursRequest.findById(charge.request._id).lean();
    assert.equal(stored.activation.addedCourses.map((row) => row.courseCode).join(","), "CSEN 816,DMET 816");
    assert.equal(stored.activation.alreadyPresent[0].courseCode, "MATH 816");
    assert.equal(await WalletTransaction.countDocuments({ type: "credit" }), 1);
  });

  test("missing, mismatched, and duplicate wallet debits block reversal", async () => {
    const actor = await createUser({ role: "coordinator" });
    const missing = await buildCharge({ settlement: "wallet" });
    await WalletTransaction.deleteMany({ _id: missing.debit._id });

    const mismatchedAmount = await buildCharge({ settlement: "wallet" });
    await WalletTransaction.updateOne({ _id: mismatchedAmount.debit._id }, { amount: 1 });

    const mismatchedReference = await buildCharge({ settlement: "wallet" });
    await ExtraHoursFinancialRecord.updateOne(
      { _id: mismatchedReference.record._id },
      { transactionReference: String(new mongoose.Types.ObjectId()) }
    );

    const otherStudent = await createUser({ role: "student" });
    const mismatchedStudent = await buildCharge({ settlement: "wallet" });
    await WalletTransaction.updateOne({ _id: mismatchedStudent.debit._id }, { student: otherStudent._id });

    await expectUnchanged(
      () => reverseExtraHoursCharge({ actor, recordId: String(missing.record._id) }),
      "WALLET_DEBIT_MISMATCH"
    );
    await expectUnchanged(
      () => reverseExtraHoursCharge({ actor, recordId: String(mismatchedAmount.record._id) }),
      "WALLET_DEBIT_MISMATCH"
    );
    await expectUnchanged(
      () => reverseExtraHoursCharge({ actor, recordId: String(mismatchedReference.record._id) }),
      "WALLET_DEBIT_MISMATCH"
    );
    await expectUnchanged(
      () => reverseExtraHoursCharge({ actor, recordId: String(mismatchedStudent.record._id) }),
      "WALLET_DEBIT_MISMATCH"
    );

    const duplicate = await buildCharge({ settlement: "wallet" });
    await WalletTransaction.collection.dropIndex("relatedId_1");
    try {
      await WalletTransaction.create({
        student: duplicate.student._id,
        type: "debit",
        amount: duplicate.totalCost,
        description: "Extra-hours payment from wallet",
        balanceAfter: 0,
        relatedType: "extraHoursRequest",
        relatedId: duplicate.request._id,
      });
      await expectUnchanged(
        () => reverseExtraHoursCharge({ actor, recordId: String(duplicate.record._id) }),
        "WALLET_DEBIT_MISMATCH"
      );
    } finally {
      await WalletTransaction.deleteMany({
        relatedId: duplicate.request._id,
        type: "debit",
        _id: { $ne: duplicate.debit._id },
      });
      await WalletTransaction.collection.createIndex(
        { relatedId: 1 },
        {
          unique: true,
          partialFilterExpression: { relatedType: "extraHoursRequest", type: "debit" },
        }
      );
    }
  });

  test("a missing or mismatched gateway capture blocks reversal", async () => {
    const actor = await createUser({ role: "coordinator" });
    const missing = await buildCharge({ settlement: "gateway" });
    await ExtraHoursRequest.updateOne({ _id: missing.request._id }, { $unset: { settledCapture: "" } });

    const wrongAmount = await buildCharge({ settlement: "gateway" });
    await ExtraHoursRequest.updateOne(
      { _id: wrongAmount.request._id },
      { $set: { "settledCapture.amountPiastres": 1 } }
    );

    const wrongCurrency = await buildCharge({ settlement: "gateway" });
    await ExtraHoursRequest.updateOne(
      { _id: wrongCurrency.request._id },
      { $set: { "settledCapture.currency": "USD" } }
    );

    const wrongReference = await buildCharge({ settlement: "gateway" });
    await ExtraHoursFinancialRecord.updateOne(
      { _id: wrongReference.record._id },
      { transactionReference: "paymob-txn-other" }
    );

    await expectUnchanged(
      () => reverseExtraHoursCharge({ actor, recordId: String(missing.record._id) }),
      "SETTLEMENT_MISMATCH"
    );
    await expectUnchanged(
      () => reverseExtraHoursCharge({ actor, recordId: String(wrongAmount.record._id) }),
      "GATEWAY_CAPTURE_MISMATCH"
    );
    await expectUnchanged(
      () => reverseExtraHoursCharge({ actor, recordId: String(wrongCurrency.record._id) }),
      "GATEWAY_CAPTURE_MISMATCH"
    );
    await expectUnchanged(
      () => reverseExtraHoursCharge({ actor, recordId: String(wrongReference.record._id) }),
      "SETTLEMENT_MISMATCH"
    );
    assert.equal(await WalletTransaction.countDocuments({ type: "credit" }), 0);
  });

  test("a student cannot reverse a charge", async () => {
    const student = await createUser({ role: "student" });
    const charge = await buildCharge({ settlement: "wallet" });
    await expectUnchanged(
      () => reverseExtraHoursCharge({ actor: student, recordId: String(charge.record._id) }),
      "FORBIDDEN"
    );
  });

  test("the reversal credit index is declared once", () => {
    const declared = WalletTransaction.schema.indexes();
    const credits = declared.filter(([, options]) => options.name === "one_extra_hours_reversal_credit");
    const debits = declared.filter(([, options]) => options.partialFilterExpression?.type === "debit");

    assert.equal(credits.length, 1);
    assert.deepEqual(credits[0][0], { relatedId: 1 });
    assert.equal(credits[0][1].unique, true);
    assert.deepEqual(credits[0][1].partialFilterExpression, {
      relatedType: "extraHoursRequest",
      type: "credit",
    });
    assert.equal(debits.length, 1);
    assert.deepEqual(debits[0][0], { relatedId: 1 });
    assert.equal(debits[0][1].unique, true);
    assert.deepEqual(debits[0][1].partialFilterExpression, {
      relatedType: "extraHoursRequest",
      type: "debit",
    });
  });

  test("a coordinator reversal stores that coordinator as reversedBy", async () => {
    const approver = await createUser({ role: "coordinator" });
    const actor = await createUser({ role: "coordinator" });
    const charge = await buildCharge({ settlement: "wallet" });
    const decidedAt = new Date("2026-09-01T09:00:00.000Z");
    await ExtraHoursRequest.updateOne(
      { _id: charge.request._id },
      { decidedBy: approver._id, decidedAt }
    );

    const result = await reverseExtraHoursCharge({ actor, recordId: String(charge.record._id) });
    const stored = await ExtraHoursFinancialRecord.findById(charge.record._id).lean();
    const request = await ExtraHoursRequest.findById(charge.request._id).lean();

    assert.equal(result.record.reversedBy, String(actor._id));
    assert.equal(String(stored.reversedBy), String(actor._id));
    assert.ok(stored.reversedAt instanceof Date);
    assert.equal(stored.reversalNote, "Refunded the approved amount to the student wallet.");
    assert.equal(stored.transactionReference, String(charge.debit._id));
    assert.equal(String(request.decidedBy), String(approver._id));
    assert.equal(request.decidedAt.toISOString(), decidedAt.toISOString());
    assert.equal(request.paymentMethod, "wallet");
    assert.equal(request.activation.addedCourses.length, 1);
    assert.notEqual(String(request.decidedBy), String(stored.reversedBy));
  });

  test("an administrator reversal stores that administrator as reversedBy", async () => {
    const approver = await createUser({ role: "coordinator" });
    const actor = await createUser({ role: "administrator" });
    const charge = await buildCharge({ settlement: "deferred" });
    await ExtraHoursRequest.updateOne({ _id: charge.request._id }, { decidedBy: approver._id });

    const result = await reverseExtraHoursCharge({ actor, recordId: String(charge.record._id) });
    const stored = await ExtraHoursFinancialRecord.findById(charge.record._id).lean();
    const request = await ExtraHoursRequest.findById(charge.request._id).lean();

    assert.equal(result.record.reversedBy, String(actor._id));
    assert.equal(String(stored.reversedBy), String(actor._id));
    assert.equal(stored.status, "cancelled");
    assert.equal(stored.deferredChargeReference, charge.record.deferredChargeReference);
    assert.equal(stored.transactionReference, undefined);
    assert.equal(result.credit, null);
    assert.equal(String(request.decidedBy), String(approver._id));
    assert.equal(request.settlementStatus, "cancelled");
    assert.equal(request.activation.extraHoursApplied, charge.request.activation.extraHoursApplied);
  });

  test("a missing or invalid actor id is rejected without writes", async () => {
    const charge = await buildCharge({ settlement: "wallet" });
    const recordId = String(charge.record._id);
    const attempts = [
      undefined,
      null,
      {},
      { role: "coordinator" },
      { _id: "not-a-user", role: "coordinator" },
      { _id: "not-a-user", role: "administrator" },
    ];

    for (const actor of attempts) {
      await expectUnchanged(
        () => reverseExtraHoursCharge({ actor, recordId }),
        "UNAUTHENTICATED"
      );
    }

    const stored = await ExtraHoursFinancialRecord.findById(charge.record._id).lean();
    assert.equal(stored.status, "paid");
    assert.equal(stored.reversedBy, undefined);
    assert.equal(stored.reversedAt, undefined);
  });

  test("a client-supplied reversedBy cannot replace the authenticated actor", async () => {
    const actor = await createUser({ role: "coordinator" });
    const impostor = await createUser({ role: "administrator" });
    const charge = await buildCharge({ settlement: "gateway" });

    const result = await reverseExtraHoursCharge({
      actor: { _id: actor._id, role: actor.role, reversedBy: impostor._id },
      recordId: String(charge.record._id),
      reversedBy: impostor._id,
    });
    const stored = await ExtraHoursFinancialRecord.findById(charge.record._id).lean();

    assert.equal(result.record.reversedBy, String(actor._id));
    assert.equal(String(stored.reversedBy), String(actor._id));
    assert.notEqual(String(stored.reversedBy), String(impostor._id));
  });

  test("a transaction failure inside withTransaction returns 503 and writes nothing", async () => {
    const actor = await createUser({ role: "coordinator" });
    const charge = await buildCharge({ settlement: "wallet" });
    const before = await snapshot();
    const original = mongoose.startSession;
    mongoose.startSession = async () => ({
      async withTransaction() {
        throw new Error("Transaction numbers are only allowed on a replica set member or mongos");
      },
      async endSession() {},
    });

    try {
      await assert.rejects(
        () => reverseExtraHoursCharge({ actor, recordId: String(charge.record._id) }),
        (error) => {
          assert.equal(error.status, 503);
          assert.equal(error.code, "TRANSACTIONS_UNAVAILABLE");
          return true;
        }
      );
    } finally {
      mongoose.startSession = original;
    }

    assert.deepEqual(await snapshot(), before);
    const stored = await ExtraHoursFinancialRecord.findById(charge.record._id).lean();
    assert.equal(stored.status, "paid");
    assert.equal(stored.reversedBy, undefined);
    assert.equal(await WalletTransaction.countDocuments({ type: "credit" }), 0);
  });
});
