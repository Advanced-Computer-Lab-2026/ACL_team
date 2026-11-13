import { after, afterEach, before, describe, test } from "node:test";
import assert from "node:assert/strict";
import { once } from "node:events";
import express from "express";
import mongoose from "mongoose";
import { MongoMemoryReplSet } from "mongodb-memory-server";

import AcademicTerm from "../models/AcademicTerm.js";
import Course from "../models/Course.js";
import ExtraHoursFinancialRecord from "../models/ExtraHoursFinancialRecord.js";
import ExtraHoursRequest from "../models/ExtraHoursRequest.js";
import Slot from "../models/Slot.js";
import StudentSchedule from "../models/StudentSchedule.js";
import User from "../models/User.js";
import WalletTransaction from "../models/WalletTransaction.js";
import financialRecordRoutes from "../routes/extraHoursFinancialRecordRoutes.js";

let replSet;
let sequence = 0;
let termSequence = 0;
let slotSequence = 0;
const INSTALLMENT = "Next university installment";
const REVERSAL_KEYS = [
  "creditAmount",
  "id",
  "removedCourseIds",
  "reversalNote",
  "reversedAt",
  "reversedBy",
  "status",
];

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

function buildApp(user) {
  const app = express();
  app.use(express.json());
  if (user !== undefined) {
    app.use((req, _res, next) => {
      req.user = user;
      next();
    });
  }
  app.use("/api/extra-hours/financial-records", financialRecordRoutes);
  return app;
}

async function requestJson(user, method, path, body) {
  const server = buildApp(user).listen(0, "127.0.0.1");
  await once(server, "listening");
  const { port } = server.address();

  try {
    const response = await fetch(`http://127.0.0.1:${port}${path}`, {
      method,
      headers: body === undefined ? undefined : { "Content-Type": "application/json" },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    const text = await response.text();
    const contentType = response.headers.get("content-type") || "";
    return {
      status: response.status,
      cacheControl: response.headers.get("cache-control"),
      contentType,
      disposition: response.headers.get("content-disposition"),
      text,
      body: contentType.includes("application/json") && text ? JSON.parse(text) : {},
    };
  } finally {
    await new Promise((resolve, reject) => {
      server.close((error) => (error ? reject(error) : resolve()));
    });
  }
}

const reverse = (user, recordId, body) =>
  requestJson(user, "POST", `/api/extra-hours/financial-records/${recordId}/reversal`, body);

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

async function expectUnchanged(run, status, code) {
  const before = await snapshot();
  const response = await run();
  assert.equal(response.status, status);
  assert.equal(response.body.error.code, code);
  assert.deepEqual(await snapshot(), before);
  return response;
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
  const startYear = 2060 + termSequence;
  return AcademicTerm.create({
    academicYear: `${startYear}/${startYear + 1}`,
    season,
    termStart: new Date("2060-09-01"),
    termEnd: new Date("2061-01-15"),
    teachingStart: new Date("2060-10-01"),
    teachingEnd: new Date("2061-01-01"),
    advisingDeadline: new Date("2060-09-20"),
    swapDeadline: new Date("2060-09-25"),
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
  slotCourses = [],
  walletBalance,
} = {}) {
  const approver = await createUser({ role: "coordinator" });
  const advisor = await createUser({ role: "advisor" });
  const student = await createUser({ role: "student", walletBalance: walletBalance ?? 5000 });
  const term = await createTerm(settlement === "deferred" ? "Spring" : "Winter");
  const course = await createCourse(`CSEN ${900 + sequence}`);
  const price = priced([course]);
  const slots = [];
  for (const slotted of slotCourses) slots.push(await createSlot(slotted, term));
  const paidAt = new Date("2026-10-02T10:00:00.000Z");
  const decidedAt = new Date("2026-09-01T09:00:00.000Z");

  const schedule = await StudentSchedule.create({
    student: student._id,
    term: term._id,
    studentType: "advising",
    status: scheduleStatus,
    courses: [course._id],
    slots: slots.map((slot) => slot._id),
  });
  const requestFields = {
    student: student._id,
    advisor: advisor._id,
    items: price.items,
    requestedHours: price.requestedHours,
    totalCost: price.totalCost,
    decision: "approved",
    decisionNote: "Approved for testing.",
    decidedBy: approver._id,
    decidedAt,
    schedule: schedule._id,
    term: term._id,
    activation: {
      schedule: schedule._id,
      extraHoursApplied: price.requestedHours,
      appliedAt: paidAt,
      addedCourses: [courseRow(course)],
      alreadyPresent: [],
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
    requestFields.duplicateGatewayCaptures = [{
      reference: "order-old",
      transactionId: "paymob-txn-old",
      amountPiastres: piastres(price.totalCost),
      currency: "EGP",
      detectedAt: paidAt,
    }];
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

  return { approver, advisor, student, schedule, request, record, debit, course, totalCost: price.totalCost };
}

function assertSafeReversal(response, { status, actorId, creditAmount, removedCourseIds }) {
  assert.equal(response.status, 200);
  assert.equal(response.cacheControl, "no-store");
  assert.deepEqual(Object.keys(response.body.reversal).sort(), [...REVERSAL_KEYS].sort());
  assert.equal(response.body.reversal.status, status);
  assert.equal(response.body.reversal.reversedBy, actorId);
  assert.equal(response.body.reversal.creditAmount, creditAmount);
  assert.deepEqual(response.body.reversal.removedCourseIds, removedCourseIds);
  assert.equal(Number.isNaN(Date.parse(response.body.reversal.reversedAt)), false);
  const encoded = JSON.stringify(response.body);
  assert.equal(encoded.includes("transactionReference"), false);
  assert.equal(encoded.includes("paymob"), false);
  assert.equal(encoded.includes("client_secret"), false);
  assert.equal(encoded.includes("card"), false);
}

describe("extra-hours reversal HTTP", { concurrency: false }, () => {
  test("a coordinator refunds an eligible wallet charge", async () => {
    const actor = await createUser({ role: "coordinator" });
    const charge = await buildCharge({ settlement: "wallet", walletBalance: 5000 });
    const response = await reverse(actor, String(charge.record._id));
    const stored = await ExtraHoursFinancialRecord.findById(charge.record._id).lean();
    const request = await ExtraHoursRequest.findById(charge.request._id).lean();

    assertSafeReversal(response, {
      status: "refunded",
      actorId: String(actor._id),
      creditAmount: charge.totalCost,
      removedCourseIds: [idOf(charge.course)],
    });
    assert.equal(response.body.reversal.id, String(charge.record._id));
    assert.equal(response.body.reversal.reversalNote, "Refunded the approved amount to the student wallet.");
    assert.equal(String(stored.reversedBy), String(actor._id));
    assert.equal(stored.transactionReference, String(charge.debit._id));
    assert.equal(String(request.decidedBy), String(charge.approver._id));
    assert.equal(request.paymentMethod, "wallet");
    assert.equal(request.activation.addedCourses[0].courseCode, charge.course.code);
    assert.equal((await User.findById(charge.student._id)).walletBalance, 5000);
    assert.equal(await WalletTransaction.countDocuments({ type: "debit" }), 1);
    assert.equal(await WalletTransaction.countDocuments({ type: "credit" }), 1);
    assert.deepEqual((await StudentSchedule.findById(charge.schedule._id)).courses, []);
  });

  test("an administrator refunds an eligible gateway charge without calling Paymob", async () => {
    const actor = await createUser({ role: "administrator" });
    const charge = await buildCharge({ settlement: "gateway" });
    const originalFetch = globalThis.fetch;
    const externalCalls = [];
    globalThis.fetch = async (url, options) => {
      const target = String(url);
      if (!target.includes("127.0.0.1")) externalCalls.push(target);
      return originalFetch(url, options);
    };

    try {
      const response = await reverse(actor, String(charge.record._id));
      assertSafeReversal(response, {
        status: "refunded",
        actorId: String(actor._id),
        creditAmount: charge.totalCost,
        removedCourseIds: [idOf(charge.course)],
      });
    } finally {
      globalThis.fetch = originalFetch;
    }

    const stored = await ExtraHoursFinancialRecord.findById(charge.record._id).lean();
    const request = await ExtraHoursRequest.findById(charge.request._id).lean();
    assert.equal(externalCalls.length, 0);
    assert.equal(String(stored.reversedBy), String(actor._id));
    assert.equal(stored.transactionReference, "paymob-txn-1");
    assert.equal(request.settledCapture.transactionId, "paymob-txn-1");
    assert.equal(request.duplicateGatewayCaptures[0].transactionId, "paymob-txn-old");
    assert.equal(String(request.decidedBy), String(charge.approver._id));
    assert.equal((await User.findById(charge.student._id)).walletBalance, 5000 + charge.totalCost);
    assert.equal(await WalletTransaction.countDocuments({ type: "credit" }), 1);
    assert.equal(await WalletTransaction.countDocuments({ type: "debit" }), 0);
  });

  test("a coordinator cancels an eligible deferred charge", async () => {
    const actor = await createUser({ role: "coordinator" });
    const charge = await buildCharge({ settlement: "deferred" });
    const response = await reverse(actor, String(charge.record._id));
    const stored = await ExtraHoursFinancialRecord.findById(charge.record._id).lean();

    assertSafeReversal(response, {
      status: "cancelled",
      actorId: String(actor._id),
      creditAmount: null,
      removedCourseIds: [idOf(charge.course)],
    });
    assert.equal(response.body.reversal.reversalNote, "Cancelled the unpaid deferred charge. The wallet was not credited.");
    assert.equal(String(stored.reversedBy), String(actor._id));
    assert.equal(stored.deferredChargeReference, charge.record.deferredChargeReference);
    assert.equal(stored.transactionReference, undefined);
    assert.equal((await User.findById(charge.student._id)).walletBalance, 5000);
    assert.equal(await WalletTransaction.countDocuments({}), 0);
  });

  test("a signed-out caller, a student, and an advisor cannot reverse a charge", async () => {
    const charge = await buildCharge({ settlement: "wallet" });
    const recordId = String(charge.record._id);
    const student = await createUser({ role: "student" });
    const advisor = await createUser({ role: "advisor" });

    await expectUnchanged(() => reverse(undefined, recordId), 401, "UNAUTHENTICATED");
    await expectUnchanged(() => reverse(student, recordId), 403, "FORBIDDEN");
    await expectUnchanged(() => reverse(advisor, recordId), 403, "FORBIDDEN");
    assert.equal(await WalletTransaction.countDocuments({ type: "credit" }), 0);
  });

  test("an invalid or missing record id returns 404", async () => {
    const actor = await createUser({ role: "coordinator" });
    const missing = await expectUnchanged(
      () => reverse(actor, String(new mongoose.Types.ObjectId())),
      404,
      "FINANCIAL_RECORD_NOT_FOUND"
    );
    const invalid = await expectUnchanged(() => reverse(actor, "not-a-record"), 404, "FINANCIAL_RECORD_NOT_FOUND");
    assert.equal(missing.body.error.message.length > 0, true);
    assert.equal(invalid.body.error.message.length > 0, true);
  });

  test("a repeated reversal returns 409 and does not credit the wallet again", async () => {
    const actor = await createUser({ role: "coordinator" });
    const charge = await buildCharge({ settlement: "wallet", walletBalance: 5000 });
    const recordId = String(charge.record._id);
    const first = await reverse(actor, recordId);
    assert.equal(first.status, 200);

    const second = await reverse(actor, recordId);
    assert.equal(second.status, 409);
    assert.equal(second.body.error.code, "ALREADY_REVERSED");
    assert.equal(await WalletTransaction.countDocuments({ type: "credit" }), 1);
    assert.equal((await User.findById(charge.student._id)).walletBalance, 5000);
    assert.equal((await ExtraHoursFinancialRecord.findById(recordId)).status, "refunded");
  });

  test("a processed schedule or an assigned slot returns 409", async () => {
    const actor = await createUser({ role: "coordinator" });
    const processed = await buildCharge({ settlement: "wallet", scheduleStatus: "Processed" });
    const slotted = await buildCharge({
      settlement: "gateway",
      slotCourses: [],
    });
    const slot = await createSlot(slotted.course, await AcademicTerm.findById(slotted.schedule.term));
    await StudentSchedule.updateOne({ _id: slotted.schedule._id }, { slots: [slot._id] });

    await expectUnchanged(
      () => reverse(actor, String(processed.record._id)),
      409,
      "SCHEDULE_NOT_EDITABLE"
    );
    await expectUnchanged(
      () => reverse(actor, String(slotted.record._id)),
      409,
      "COURSE_HAS_SLOT"
    );
    assert.equal(await WalletTransaction.countDocuments({ type: "credit" }), 0);
  });

  test("client-supplied financial and identity fields are rejected", async () => {
    const actor = await createUser({ role: "coordinator" });
    const impostor = await createUser({ role: "administrator" });
    const charge = await buildCharge({ settlement: "wallet" });
    const recordId = String(charge.record._id);
    const payloads = [
      { amount: 1 },
      { studentId: charge.student.studentId },
      { transactionReference: "paymob-txn-other" },
      { paymentMethod: "gateway" },
      { reversedBy: String(impostor._id) },
      {
        amount: 1,
        studentId: charge.student.studentId,
        transactionReference: "paymob-txn-other",
        paymentMethod: "wallet",
        reversedBy: String(impostor._id),
      },
    ];

    for (const body of payloads) {
      const response = await expectUnchanged(() => reverse(actor, recordId, body), 400, "VALIDATION_ERROR");
      assert.equal(response.body.error.message, "This reversal does not accept extra fields.");
    }

    const stored = await ExtraHoursFinancialRecord.findById(recordId).lean();
    assert.equal(stored.status, "paid");
    assert.equal(stored.reversedBy, undefined);
  });

  test("a failed reversal leaves the financial record, request, schedule, and wallet unchanged", async () => {
    const actor = await createUser({ role: "coordinator" });
    const charge = await buildCharge({ settlement: "wallet" });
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
      const response = await reverse(actor, String(charge.record._id));
      assert.equal(response.status, 500);
      assert.equal(response.body.error.code, "FINANCIAL_RECORD_REVERSAL_FAILED");
      assert.equal(response.body.error.message, "That extra-hours charge could not be reversed.");
      assert.equal(JSON.stringify(response.body).includes("forced reversal failure"), false);
    } finally {
      User.findOneAndUpdate = originalUpdate;
    }

    assert.deepEqual(await snapshot(), before);
    assert.equal((await ExtraHoursFinancialRecord.findById(charge.record._id)).status, "paid");
    assert.equal((await ExtraHoursRequest.findById(charge.request._id)).settlementStatus, "paid");
    assert.deepEqual((await StudentSchedule.findById(charge.schedule._id)).courses.map(String), [idOf(charge.course)]);
    assert.equal(await WalletTransaction.countDocuments({ type: "credit" }), 0);
  });

  test("staff list, search, filter, details, and export still show the original payment", async () => {
    const actor = await createUser({ role: "coordinator" });
    const charge = await buildCharge({ settlement: "wallet", walletBalance: 5000 });
    const recordId = String(charge.record._id);
    const reversal = await reverse(actor, recordId);
    assert.equal(reversal.status, 200);

    const list = await requestJson(actor, "GET", "/api/extra-hours/financial-records");
    const search = await requestJson(
      actor,
      "GET",
      `/api/extra-hours/financial-records?q=${encodeURIComponent(charge.student.studentId)}`
    );
    const filtered = await requestJson(
      actor,
      "GET",
      "/api/extra-hours/financial-records?status=refunded&settlementOption=wallet"
    );
    const hidden = await requestJson(actor, "GET", "/api/extra-hours/financial-records?status=paid");
    const details = await requestJson(actor, "GET", `/api/extra-hours/financial-records/${recordId}`);
    const exported = await requestJson(actor, "GET", "/api/extra-hours/financial-records/export");

    assert.equal(list.status, 200);
    assert.equal(list.body.records.length, 1);
    assert.equal(list.body.records[0].id, recordId);
    assert.equal(list.body.records[0].status, "refunded");
    assert.equal(list.body.records[0].transactionReference, String(charge.debit._id));
    assert.equal(search.status, 200);
    assert.equal(search.body.records[0].id, recordId);
    assert.equal(filtered.status, 200);
    assert.equal(filtered.body.records[0].id, recordId);
    assert.equal(hidden.status, 200);
    assert.equal(hidden.body.records.length, 0);
    assert.equal(details.status, 200);
    assert.equal(details.body.record.status, "refunded");
    assert.equal(details.body.record.amount, charge.totalCost);
    assert.equal(details.body.record.transactionReference, String(charge.debit._id));
    assert.equal(details.body.record.requestReference, String(charge.request._id));
    assert.equal(exported.status, 200);
    assert.equal(exported.contentType.includes("text/csv"), true);
    assert.match(exported.disposition, /extra-hours-financial-records\.csv/);
    assert.equal(exported.text.includes(charge.student.studentId), true);
    assert.equal(exported.text.includes(String(charge.debit._id)), true);
    assert.equal(exported.text.includes("Refunded"), true);
  });

  test("a coordinator can preview a paid refund and an administrator can preview a cancellation", async () => {
    const coordinator = await createUser({ role: "coordinator" });
    const administrator = await createUser({ role: "administrator" });
    const paid = await buildCharge({ settlement: "wallet" });
    const deferred = await buildCharge({ settlement: "deferred" });
    const originalFetch = globalThis.fetch;
    const externalCalls = [];
    globalThis.fetch = async (url, options) => {
      const target = String(url);
      if (!target.includes("127.0.0.1")) externalCalls.push(target);
      return originalFetch(url, options);
    };

    try {
      const before = await snapshot();
      const paidPreview = await requestJson(
        coordinator,
        "GET",
        `/api/extra-hours/financial-records/${paid.record._id}/reversal-eligibility`
      );
      const deferredPreview = await requestJson(
        administrator,
        "GET",
        `/api/extra-hours/financial-records/${deferred.record._id}/reversal-eligibility`
      );
      assert.deepEqual(await snapshot(), before);
      assert.equal(externalCalls.length, 0);
      assert.equal(paidPreview.status, 200);
      assert.equal(paidPreview.cacheControl, "no-store");
      assert.equal(paidPreview.body.eligibility.allowed, true);
      assert.equal(paidPreview.body.eligibility.code, null);
      assert.equal(paidPreview.body.eligibility.operation, "refund");
      assert.equal(paidPreview.body.eligibility.amount, paid.totalCost);
      assert.deepEqual(paidPreview.body.eligibility.removableCourses, [{
        courseId: idOf(paid.course),
        courseCode: paid.course.code,
      }]);
      assert.deepEqual(paidPreview.body.eligibility.preservedCourses, []);
      assert.equal(JSON.stringify(paidPreview.body).includes("transactionReference"), false);
      assert.equal(deferredPreview.status, 200);
      assert.equal(deferredPreview.body.eligibility.allowed, true);
      assert.equal(deferredPreview.body.eligibility.operation, "cancel");
      assert.equal(deferredPreview.body.eligibility.amount, deferred.totalCost);
      assert.deepEqual(deferredPreview.body.eligibility.removableCourses, [{
        courseId: idOf(deferred.course),
        courseCode: deferred.course.code,
      }]);
    } finally {
      globalThis.fetch = originalFetch;
    }
  });

  test("ineligible, reversed, demo, and slotted records are not offered for reversal", async () => {
    const actor = await createUser({ role: "coordinator" });
    const processed = await buildCharge({ settlement: "wallet", scheduleStatus: "Processed" });
    const slotted = await buildCharge({ settlement: "gateway" });
    const slot = await createSlot(slotted.course, await AcademicTerm.findById(slotted.schedule.term));
    await StudentSchedule.updateOne({ _id: slotted.schedule._id }, { slots: [slot._id] });
    const reversed = await buildCharge({ settlement: "wallet" });
    assert.equal((await reverse(actor, String(reversed.record._id))).status, 200);
    const student = await createUser({ role: "student" });
    const demo = await ExtraHoursFinancialRecord.create({
      student: student._id,
      requestReference: "DEMO-REQ-102",
      amount: 100,
      settlementOption: "wallet",
      transactionReference: "DEMO-TXN-102",
      occurredAt: new Date("2026-10-02T10:00:00.000Z"),
      status: "paid",
      origin: "demo",
      demoKey: `demo-102-${sequence}`,
    });

    const before = await snapshot();
    const processedPreview = await requestJson(actor, "GET", `/api/extra-hours/financial-records/${processed.record._id}/reversal-eligibility`);
    const slottedPreview = await requestJson(actor, "GET", `/api/extra-hours/financial-records/${slotted.record._id}/reversal-eligibility`);
    const reversedPreview = await requestJson(actor, "GET", `/api/extra-hours/financial-records/${reversed.record._id}/reversal-eligibility`);
    const demoPreview = await requestJson(actor, "GET", `/api/extra-hours/financial-records/${demo._id}/reversal-eligibility`);
    const missing = await requestJson(actor, "GET", `/api/extra-hours/financial-records/${new mongoose.Types.ObjectId()}/reversal-eligibility`);
    const invalid = await requestJson(actor, "GET", "/api/extra-hours/financial-records/not-a-record/reversal-eligibility");

    assert.equal(processedPreview.status, 200);
    assert.equal(processedPreview.body.eligibility.allowed, false);
    assert.equal(processedPreview.body.eligibility.code, "SCHEDULE_NOT_EDITABLE");
    assert.deepEqual(processedPreview.body.eligibility.removableCourses, []);
    assert.equal(slottedPreview.body.eligibility.allowed, false);
    assert.equal(slottedPreview.body.eligibility.code, "COURSE_HAS_SLOT");
    assert.equal(reversedPreview.body.eligibility.allowed, false);
    assert.equal(reversedPreview.body.eligibility.code, "ALREADY_REVERSED");
    assert.equal(demoPreview.body.eligibility.allowed, false);
    assert.equal(demoPreview.body.eligibility.code, "DEMO_RECORD");
    assert.equal(missing.status, 404);
    assert.equal(missing.body.error.code, "FINANCIAL_RECORD_NOT_FOUND");
    assert.equal(invalid.status, 404);
    assert.deepEqual(await snapshot(), before);
  });

  test("students, advisors, and signed-out callers cannot preview reversal eligibility", async () => {
    const charge = await buildCharge({ settlement: "deferred" });
    const student = await createUser({ role: "student" });
    const advisor = await createUser({ role: "advisor" });
    const path = `/api/extra-hours/financial-records/${charge.record._id}/reversal-eligibility`;

    await expectUnchanged(() => requestJson(undefined, "GET", path), 401, "UNAUTHENTICATED");
    await expectUnchanged(() => requestJson(student, "GET", path), 403, "FORBIDDEN");
    await expectUnchanged(() => requestJson(advisor, "GET", path), 403, "FORBIDDEN");
  });

  test("details include the reversal audit while list and csv stay unchanged", async () => {
    const actor = await createUser({ role: "coordinator" });
    const charge = await buildCharge({ settlement: "wallet" });
    const recordId = String(charge.record._id);
    assert.equal((await reverse(actor, recordId)).status, 200);

    const details = await requestJson(actor, "GET", `/api/extra-hours/financial-records/${recordId}`);
    const list = await requestJson(actor, "GET", "/api/extra-hours/financial-records");
    const exported = await requestJson(actor, "GET", "/api/extra-hours/financial-records/export");
    const header = exported.text.replace(/^\uFEFF/, "").split(/\r?\n/)[0];

    assert.equal(details.status, 200);
    assert.equal(details.body.record.status, "refunded");
    assert.equal(details.body.record.reversalNote, "Refunded the approved amount to the student wallet.");
    assert.equal(Number.isNaN(Date.parse(details.body.record.reversedAt)), false);
    assert.equal(details.body.record.reversedBy.id, String(actor._id));
    assert.equal(details.body.record.reversedBy.fullName, actor.fullName);
    assert.equal(details.body.record.reversedBy.role, "coordinator");
    assert.equal(details.body.record.transactionReference, String(charge.debit._id));
    assert.equal(Object.hasOwn(list.body.records[0], "reversedAt"), false);
    assert.equal(Object.hasOwn(list.body.records[0], "reversalNote"), false);
    assert.equal(Object.hasOwn(list.body.records[0], "reversedBy"), false);
    assert.equal(list.body.records[0].status, "refunded");
    assert.equal(list.body.records[0].transactionReference, String(charge.debit._id));
    assert.equal(
      header,
      "Student name,Student ID,Request,Amount (EGP),Settlement option,Reference,Reference kind,Date (UTC ISO 8601),Status,Sample data"
    );
    assert.equal(exported.text.includes(actor.fullName), false);
  });
});
