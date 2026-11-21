import { after, afterEach, before, beforeEach, describe, test } from "node:test";
import assert from "node:assert/strict";
import mongoose from "mongoose";
import { MongoMemoryReplSet } from "mongodb-memory-server";

import AcademicTerm from "../models/AcademicTerm.js";
import Course from "../models/Course.js";
import ExtraHoursFinancialRecord from "../models/ExtraHoursFinancialRecord.js";
import ExtraHoursRequest from "../models/ExtraHoursRequest.js";
import StudentSchedule from "../models/StudentSchedule.js";
import User from "../models/User.js";
import WalletTransaction from "../models/WalletTransaction.js";
import { chooseExtraHoursSettlement } from "../services/advisingService.js";
import {
  getExtraHoursInstallmentPreview,
  getExtraHoursPaymentPreview,
  linkExtraHoursSchedule,
} from "../services/extraHoursScheduleLinkService.js";
import { payExtraHoursWithWallet } from "../services/extraHoursWalletPaymentService.js";
import {
  STAKEHOLDER_ADVISOR,
  STAKEHOLDER_SCENARIOS,
  StakeholderSeedError,
  assertDatabaseAllowed,
  assertSharedDatabaseOptIn,
  runStakeholderFinanceCli,
  seedStakeholderFinance,
  stakeholderNote,
} from "../seedStakeholderFinance.js";

let replSet;

before(async () => {
  replSet = await MongoMemoryReplSet.create({ replSet: { count: 1 } });
  await mongoose.connect(replSet.getUri());
  await Promise.all([
    ExtraHoursRequest.createIndexes(),
    ExtraHoursFinancialRecord.createIndexes(),
    WalletTransaction.createIndexes(),
    StudentSchedule.createIndexes(),
    User.createIndexes(),
  ]);
});

after(async () => {
  await mongoose.disconnect();
  await replSet?.stop();
});

beforeEach(() => {
  delete process.env.STAKEHOLDER_FINANCE_SEED;
  delete process.env.DEV_USER_EMAIL;
  process.env.NODE_ENV = "test";
});

afterEach(async () => {
  delete process.env.STAKEHOLDER_FINANCE_SEED;
  for (const collection of Object.values(mongoose.connection.collections)) {
    await collection.deleteMany({});
  }
});

async function createPrerequisites() {
  const coordinator = await User.create({
    fullName: "Existing Coordinator",
    email: "coordinator@guc.edu.eg",
    password: "hashed-password",
    role: "coordinator",
    active: true,
  });
  const term = await AcademicTerm.create({
    academicYear: "2026/2027",
    season: "Winter",
    termStart: new Date("2026-09-01T00:00:00.000Z"),
    teachingStart: new Date("2026-09-20T00:00:00.000Z"),
    teachingEnd: new Date("2027-01-15T00:00:00.000Z"),
    termEnd: new Date("2027-01-31T00:00:00.000Z"),
    advisingDeadline: new Date("2026-12-01T00:00:00.000Z"),
    swapDeadline: new Date("2026-09-10T00:00:00.000Z"),
  });
  const course = await Course.create({
    code: "CHEMp 102",
    name: "Chemistry",
    creditHours: 2,
    courseType: "core",
    major: "both",
    curriculum: [{ major: "CS", semester: 1 }],
    active: true,
  });
  return { coordinator, term, course };
}

async function seed() {
  return seedStakeholderFinance({ env: {} });
}

describe("stakeholder finance seed", () => {
  test("creates six approved requests, six drafts, and two opening credits", async () => {
    const { coordinator, term } = await createPrerequisites();
    const summary = await seed();

    assert.equal(summary.usersCreated, 7);
    assert.equal(summary.schedulesCreated, 6);
    assert.equal(summary.requestsCreated, 6);
    assert.equal(summary.creditsCreated, 2);

    const emails = [STAKEHOLDER_ADVISOR.email, ...STAKEHOLDER_SCENARIOS.map((item) => item.email)];
    const users = await User.find({ email: { $in: emails } });
    assert.equal(users.length, 7);

    const advisor = users.find((user) => user.role === "advisor");
    assert.equal(advisor.email, STAKEHOLDER_ADVISOR.email);
    assert.equal(advisor.inAdvisingSystem, true);

    const students = users.filter((user) => user.role === "student");
    assert.equal(students.length, 6);
    for (const scenario of STAKEHOLDER_SCENARIOS) {
      const student = students.find((user) => user.studentId === scenario.studentId);
      assert.equal(student.email, scenario.email);
      assert.equal(student.studentType, "advising");
      assert.equal(student.active, true);
      assert.equal(student.major, "CS");
      assert.equal(student.currentSemester, 5);
      assert.equal(student.gpa, 2);
      assert.equal(student.advisingReason, "failedCourses");
      assert.equal(String(student.assignedAdvisor), String(advisor._id));
      assert.equal(student.walletBalance ?? 0, scenario.openingBalance);
    }

    const schedules = await StudentSchedule.find({ student: { $in: students.map((student) => student._id) } });
    assert.equal(schedules.length, 6);
    for (const schedule of schedules) {
      assert.equal(schedule.studentType, "advising");
      assert.equal(schedule.status, "Draft");
      assert.equal(String(schedule.term), String(term._id));
      assert.equal(schedule.courses.length, 0);
      assert.equal(schedule.slots.length, 0);
    }

    const requests = await ExtraHoursRequest.find({ student: { $in: students.map((student) => student._id) } });
    assert.equal(requests.length, 6);
    const notes = STAKEHOLDER_SCENARIOS.map((scenario) => stakeholderNote(scenario.key)).sort();
    assert.deepEqual(requests.map((request) => request.note).sort(), notes);
    for (const request of requests) {
      assert.equal(request.decision, "approved");
      assert.equal(request.settlementStatus, "awaitingPaymentChoice");
      assert.equal(request.settlementOption ?? null, null);
      assert.equal(request.requestedHours, 2);
      assert.equal(request.totalCost, 1600);
      assert.equal(request.items.length, 1);
      assert.equal(request.items[0].courseCode, "CHEMp 102");
      assert.equal(request.items[0].courseName, "Chemistry");
      assert.equal(request.items[0].hours, 2);
      assert.equal(request.items[0].pricePerHour, 800);
      assert.equal(request.items[0].subtotal, 1600);
      assert.equal(request.items[0].repeated, false);
      assert.equal(request.eligibility.probation, false);
      assert.equal(request.eligibility.graduatingWithinOneYear, true);
      assert.equal(request.eligibility.standardAllowance, 30);
      assert.equal(request.eligibility.maxExtraHours, 4);
      assert.equal(String(request.decidedBy), String(coordinator._id));
      assert.equal(String(request.advisor), String(advisor._id));
      assert.equal(request.schedule ?? null, null);
      assert.equal(request.gatewayAttempt ?? null, null);
      assert.equal(request.paymentMethod ?? null, null);
    }

    const credits = await WalletTransaction.find();
    assert.equal(credits.length, 2);
    assert.deepEqual(
      credits.map((credit) => credit.amount).sort(),
      [2000, 2000]
    );
    for (const credit of credits) {
      assert.equal(credit.type, "credit");
      assert.equal(credit.description, "Stakeholder finance test opening balance");
      assert.equal(credit.relatedType ?? null, null);
    }
    const fundedIds = new Set(
      students
        .filter((student) => student.studentId === "FT-WALLET" || student.studentId === "FT-REFUND")
        .map((student) => String(student._id))
    );
    assert.deepEqual(
      credits.map((credit) => String(credit.student)).sort(),
      [...fundedIds].sort()
    );
    assert.equal(await ExtraHoursFinancialRecord.countDocuments(), 0);
  });

  test("a second run does not duplicate users, schedules, requests, or credits", async () => {
    await createPrerequisites();
    await seed();
    const again = await seed();

    assert.equal(again.usersCreated, 0);
    assert.equal(again.schedulesCreated, 0);
    assert.equal(again.requestsCreated, 0);
    assert.equal(again.creditsCreated, 0);
    assert.equal(await User.countDocuments({ email: /^fin-stakeholder-/ }), 7);
    assert.equal(await ExtraHoursRequest.countDocuments({ note: /^STAKEHOLDER-FIN:/ }), 6);
    assert.equal(await StudentSchedule.countDocuments({ status: "Draft" }), 6);
    assert.equal(await WalletTransaction.countDocuments(), 2);
    assert.equal(await ExtraHoursFinancialRecord.countDocuments(), 0);
  });

  test("a missing schedule can be created on a later run", async () => {
    await createPrerequisites();
    await seed();
    const wallet = await User.findOne({ studentId: "FT-WALLET" });
    await StudentSchedule.deleteOne({ student: wallet._id });

    const again = await seed();
    assert.equal(again.schedulesCreated, 1);
    assert.equal(again.usersCreated, 0);
    assert.equal(again.requestsCreated, 0);
    assert.equal(again.creditsCreated, 0);
    assert.equal(await StudentSchedule.countDocuments({ student: wallet._id, status: "Draft" }), 1);
    assert.equal(await ExtraHoursRequest.countDocuments({ student: wallet._id }), 1);
  });

  test("existing legacy accounts and financial records stay unchanged", async () => {
    await createPrerequisites();
    const legacy = await User.create({
      fullName: "Legacy Student",
      email: "legacy.student@student.guc.edu.eg",
      password: "hashed-password",
      role: "student",
      active: true,
      studentType: "advising",
      studentId: "64-12345",
      major: "CS",
      currentSemester: 5,
      walletBalance: 1600,
    });
    const record = await ExtraHoursFinancialRecord.create({
      student: legacy._id,
      requestReference: "DEMO-REQ-WALLET-PAID",
      amount: 800,
      settlementOption: "wallet",
      transactionReference: "DEMO-TXN-WALLET-001",
      occurredAt: new Date("2026-09-05T10:00:00.000Z"),
      status: "paid",
      origin: "demo",
      demoKey: "demo-req98-paid-wallet",
    });

    await seed();

    const storedLegacy = await User.findById(legacy._id).lean();
    const storedRecord = await ExtraHoursFinancialRecord.findById(record._id).lean();
    assert.equal(storedLegacy.walletBalance, 1600);
    assert.equal(storedLegacy.studentId, "64-12345");
    assert.equal(storedLegacy.email, "legacy.student@student.guc.edu.eg");
    assert.equal(storedRecord.demoKey, "demo-req98-paid-wallet");
    assert.equal(storedRecord.amount, 800);
    assert.equal(storedRecord.status, "paid");
    assert.equal(await WalletTransaction.countDocuments({ student: legacy._id }), 0);
  });

  test("an identity conflict aborts before any stakeholder account is created", async () => {
    await createPrerequisites();
    const occupied = await User.create({
      fullName: "Occupied Wallet",
      email: "fin-stakeholder-wallet@student.guc.edu.eg",
      password: "hashed-password",
      role: "student",
      active: true,
      studentType: "advising",
      studentId: "64-99999",
      walletBalance: 50,
    });

    await assert.rejects(() => seed(), StakeholderSeedError);

    const stored = await User.findById(occupied._id).lean();
    assert.equal(stored.studentId, "64-99999");
    assert.equal(stored.walletBalance, 50);
    assert.equal(await User.countDocuments({ studentId: /^FT-/ }), 0);
    assert.equal(await ExtraHoursRequest.countDocuments(), 0);
    assert.equal(await StudentSchedule.countDocuments(), 0);
  });

  test("a role conflict aborts before stakeholder schedules are created", async () => {
    await createPrerequisites();
    await User.create({
      fullName: "Not An Advisor",
      email: STAKEHOLDER_ADVISOR.email,
      password: "hashed-password",
      role: "administrator",
      active: true,
    });

    await assert.rejects(() => seed(), StakeholderSeedError);
    assert.equal(await User.countDocuments({ studentId: /^FT-/ }), 0);
    assert.equal(await StudentSchedule.countDocuments(), 0);
  });

  test("payment choice, schedule linking, and wallet payment accept the seeded request", async () => {
    await createPrerequisites();
    await seed();
    const wallet = await User.findOne({ studentId: "FT-WALLET" });
    const gateway = await User.findOne({ studentId: "FT-GATEWAY" });
    const installment = await User.findOne({ studentId: "FT-INSTALLMENT" });
    const walletRequest = await ExtraHoursRequest.findOne({ student: wallet._id });
    const gatewayRequest = await ExtraHoursRequest.findOne({ student: gateway._id });
    const installmentRequest = await ExtraHoursRequest.findOne({ student: installment._id });
    const walletSchedule = await StudentSchedule.findOne({ student: wallet._id });
    const gatewaySchedule = await StudentSchedule.findOne({ student: gateway._id });
    const installmentSchedule = await StudentSchedule.findOne({ student: installment._id });

    const chosen = await chooseExtraHoursSettlement({
      userId: wallet._id,
      requestId: walletRequest._id,
      option: "payNow",
      amountSupplied: false,
    });
    assert.equal(chosen.request.settlementStatus, "choiceConfirmed");
    assert.equal(chosen.request.settlementOption, "payNow");

    const linked = await linkExtraHoursSchedule({
      userId: wallet._id,
      requestId: walletRequest._id,
      scheduleId: walletSchedule._id,
    });
    assert.equal(linked.schedule.status, "Draft");

    const preview = await getExtraHoursPaymentPreview({
      userId: wallet._id,
      requestId: walletRequest._id,
    });
    assert.equal(preview.amount, 1600);
    assert.equal(preview.walletBalance, 2000);
    assert.equal(preview.activation.eligible, true);

    const paid = await payExtraHoursWithWallet({
      userId: wallet._id,
      requestId: walletRequest._id,
      method: "wallet",
      amountSupplied: false,
    });
    assert.equal(paid.financialRecord.origin, "payment");
    assert.equal(paid.financialRecord.status, "paid");
    assert.equal(paid.financialRecord.amount, 1600);
    assert.equal(paid.walletBalance, 400);
    assert.equal(paid.request.gatewayAttempt ?? null, null);

    await chooseExtraHoursSettlement({
      userId: gateway._id,
      requestId: gatewayRequest._id,
      option: "payNow",
      amountSupplied: false,
    });
    await linkExtraHoursSchedule({
      userId: gateway._id,
      requestId: gatewayRequest._id,
      scheduleId: gatewaySchedule._id,
    });
    const gatewayPreview = await getExtraHoursPaymentPreview({
      userId: gateway._id,
      requestId: gatewayRequest._id,
    });
    assert.equal(gatewayPreview.walletBalance, 0);
    assert.equal(gatewayPreview.activation.eligible, true);

    await chooseExtraHoursSettlement({
      userId: installment._id,
      requestId: installmentRequest._id,
      option: "nextInstallment",
      amountSupplied: false,
    });
    await linkExtraHoursSchedule({
      userId: installment._id,
      requestId: installmentRequest._id,
      scheduleId: installmentSchedule._id,
    });
    const installmentPreview = await getExtraHoursInstallmentPreview({
      userId: installment._id,
      requestId: installmentRequest._id,
    });
    assert.equal(installmentPreview.amount, 1600);
    assert.equal(installmentPreview.walletBalance, 0);
    assert.equal(installmentPreview.eligibility.eligible, true);

    const rerun = await seed();
    assert.equal(rerun.usersCreated, 0);
    assert.equal(rerun.creditsCreated, 0);
    assert.equal(rerun.requestsCreated, 0);
    const storedWallet = await User.findById(wallet._id).lean();
    const storedRequest = await ExtraHoursRequest.findById(walletRequest._id).lean();
    assert.equal(storedWallet.walletBalance, 400);
    assert.equal(storedRequest.settlementStatus, "paid");
    assert.equal(await WalletTransaction.countDocuments({ student: wallet._id, type: "debit" }), 1);
    assert.equal(await WalletTransaction.countDocuments({ student: wallet._id, type: "credit" }), 1);
    assert.equal(await ExtraHoursFinancialRecord.countDocuments({ origin: "payment" }), 1);
    assert.equal(await ExtraHoursRequest.countDocuments({ note: /^STAKEHOLDER-FIN:/ }), 6);
  });

  test("shared scheduleDB execution stays behind an explicit opt-in", async () => {
    assert.throws(
      () => assertSharedDatabaseOptIn({}),
      (error) => error instanceof StakeholderSeedError
    );
    assert.throws(
      () => assertDatabaseAllowed("scheduleDB", {}),
      (error) => error instanceof StakeholderSeedError
    );
    assert.equal(sharedOptInAllowsConfirm(), true);

    let connected = false;
    await assert.rejects(
      () => runStakeholderFinanceCli({
        env: {},
        connect: async () => {
          connected = true;
        },
      }),
      (error) => error instanceof StakeholderSeedError
    );
    assert.equal(connected, false);
  });
});

function sharedOptInAllowsConfirm() {
  return assertSharedDatabaseOptIn({ STAKEHOLDER_FINANCE_SEED: "confirm" }) === undefined
    && assertDatabaseAllowed("scheduleDB", { STAKEHOLDER_FINANCE_SEED: "confirm" }) === undefined;
}
