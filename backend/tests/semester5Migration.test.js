import { after, before, describe, test } from "node:test";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";
import mongoose from "mongoose";
import { MongoMemoryReplSet, MongoMemoryServer } from "mongodb-memory-server";

import AcademicRecord from "../models/AcademicRecord.js";
import AcademicTerm from "../models/AcademicTerm.js";
import Notification from "../models/Notification.js";
import ScheduleTemplate from "../models/ScheduleTemplate.js";
import SchedulingPreference from "../models/SchedulingPreference.js";
import Slot from "../models/Slot.js";
import StudentSchedule from "../models/StudentSchedule.js";
import User from "../models/User.js";
import WalletTransaction from "../models/WalletTransaction.js";
import { assignStandardGroup, autoAssignUnscheduledStudents } from "../services/assignStandardGroupService.js";
import { createSlotChangeRequest } from "../services/slotChangeRequestService.js";
import { getSlotChangeRequestDetail, resolveSlotChangeRequest } from "../services/staffSlotChangeService.js";
import { completeSwapRequest, createSwapRequest } from "../services/swapRequestService.js";
import { slotsOverlap, sharedStudentsReason } from "../utils/scheduleUtils.js";
import { applyBaselineSchedules } from "../seed/unified/applySchedules.js";
import { validateBaseline } from "../seed/unified/integrity.js";
import { buildFoundation } from "../seed/unified/fixtures/foundation.js";
import { buildLegacyScheduling } from "../seed/unified/fixtures/scheduling.js";
import { buildSchedulePlan } from "../seed/unified/fixtures/schedules.js";
import { installUnifiedFixtures } from "../seed/unified/install.js";
import {
  ALLOWED_DATABASES,
  SHARED_CONFIRMATION,
  SHARED_DATABASE,
  MigrationError,
  migrateSemester5,
  rollbackSemester5,
  validateSourceBaseline,
} from "../seed/unified/migrateSemester5.js";
import {
  assertConnectedName,
  parseMigrationArgs,
  runSemester5Migration,
} from "../seed/unified/runSemester5Migration.js";
import { EVALUATION_NOW } from "../seed/unified/fixtures/schedules.js";

const PASSWORD = "foundation-test";
const ISOLATED = ALLOWED_DATABASES[0];
const evaluationNow = new Date(EVALUATION_NOW);

async function connect(replSet, databaseName, { indexes = true } = {}) {
  if (mongoose.connection.readyState !== 0) await mongoose.disconnect();
  await mongoose.connect(replSet.getUri(), { dbName: databaseName });
  if (indexes) {
    await Promise.all([Slot.createIndexes(), ScheduleTemplate.createIndexes(), StudentSchedule.createIndexes()]);
  }
}

async function installLegacy() {
  const foundation = buildFoundation();
  const scheduling = buildLegacyScheduling(foundation);
  const installed = await installUnifiedFixtures(PASSWORD, { scheduling });
  await applyBaselineSchedules(installed, { legacy: true });
  return installed;
}

function slotView(slot) {
  return [
    String(slot._id),
    String(slot.course),
    slot.type,
    slot.groupNumber,
    slot.lectureGroup ?? "",
    slot.day,
    slot.startTime,
    slot.endTime,
    slot.room,
    slot.maxCapacity,
    slot.assignedCount,
  ].join("|");
}

async function snapshot() {
  const [slots, templates, schedules, users, notifications, preferences, wallets, records] = await Promise.all([
    Slot.find().lean(),
    ScheduleTemplate.find().select("major semester groupNumber tutorialNumber slots published").lean(),
    StudentSchedule.find().select("student template slots status studentType").lean(),
    User.find().select("email studentId password walletBalance").lean(),
    Notification.find().select("recipient title message type").lean(),
    SchedulingPreference.find().lean(),
    WalletTransaction.find().select("student amount type description balanceAfter").lean(),
    AcademicRecord.countDocuments(),
  ]);

  return {
    slots: slots.map(slotView).sort(),
    templates: templates.map((template) => [
      String(template._id),
      template.major,
      template.semester,
      template.groupNumber,
      template.tutorialNumber,
      template.published,
      [...template.slots].map(String).sort().join(","),
    ].join("|")).sort(),
    schedules: schedules.map((schedule) => [
      String(schedule._id),
      String(schedule.student),
      String(schedule.template ?? ""),
      schedule.status,
      schedule.studentType,
      [...schedule.slots].map(String).sort().join(","),
    ].join("|")).sort(),
    passwords: users.map((user) => [user.email, user.password]).sort((a, b) => a[0].localeCompare(b[0])),
    wallets: users.map((user) => [user.email, user.walletBalance ?? 0]).sort((a, b) => a[0].localeCompare(b[0])),
    notifications: notifications.map((item) => [String(item.recipient), item.title, item.message, item.type].join("|")).sort(),
    preferences: preferences.length,
    walletRows: wallets.length,
    records,
  };
}

const SHARED_ENV = { SEMESTER5_SHARED_MIGRATION: SHARED_CONFIRMATION };

function sharedAuthorization(overrides = {}) {
  return {
    databaseName: SHARED_DATABASE,
    confirmSharedMigration: true,
    env: SHARED_ENV,
    ...overrides,
  };
}

async function rejectCode(fn, code) {
  await assert.rejects(fn, (error) => error instanceof MigrationError && error.code === code);
}

async function guardCounts() {
  const names = [
    "users",
    "courses",
    "academicrecords",
    "slots",
    "scheduletemplates",
    "studentschedules",
    "notifications",
    "migrationlocks",
    "migrationjournals",
  ];
  const rows = await Promise.all(names.map(async (name) => [
    name,
    await mongoose.connection.collection(name).countDocuments(),
  ]));
  return Object.fromEntries(rows);
}

function runCli(args, env = {}) {
  return new Promise((resolve) => {
    const child = spawn(process.execPath, ["seed/unified/runSemester5Migration.js", ...args], {
      cwd: fileURLToPath(new URL("..", import.meta.url)),
      env: { PATH: process.env.PATH, HOME: process.env.HOME, ...env },
      stdio: ["ignore", "pipe", "pipe"],
    });
    let stdout = "";
    let stderr = "";
    child.stdout.setEncoding("utf8");
    child.stderr.setEncoding("utf8");
    child.stdout.on("data", (chunk) => { stdout += chunk; });
    child.stderr.on("data", (chunk) => { stderr += chunk; });
    child.on("close", (status) => resolve({ status, stdout, stderr }));
  });
}

function assertSnapshot(actual, expected) {
  assert.deepEqual(actual.slots, expected.slots);
  assert.deepEqual(actual.templates, expected.templates);
  assert.deepEqual(actual.schedules, expected.schedules);
  assert.deepEqual(actual.wallets, expected.wallets);
  assert.deepEqual(actual.notifications, expected.notifications);
  assert.equal(actual.preferences, expected.preferences);
  assert.equal(actual.walletRows, expected.walletRows);
  assert.equal(actual.records, expected.records);
  assert.equal(
    actual.passwords.every((entry, index) => entry[0] === expected.passwords[index][0] && entry[1] === expected.passwords[index][1]),
    true,
    "A password hash changed."
  );
}

describe("semester-5 subgroup migration", { concurrency: false }, () => {
  let replSet;

  before(async () => {
    replSet = await MongoMemoryReplSet.create({ replSet: { count: 1 } });
  });

  after(async () => {
    await mongoose.disconnect();
    await replSet?.stop();
  });

  test("refuses shared database names and unsupported targets before writing", async () => {
    await connect(replSet, "scheduleDB_v2", { indexes: false });
    await assert.rejects(() => migrateSemester5(), (error) => error instanceof MigrationError && error.code === "FORBIDDEN_DATABASE");
    assert.equal(await mongoose.connection.collection("slots").countDocuments(), 0);
    assert.equal(await mongoose.connection.collection("migrationlocks").countDocuments(), 0);

    await connect(replSet, "scheduleDB");
    await assert.rejects(() => migrateSemester5(), (error) => error.code === "FORBIDDEN_DATABASE");

    await connect(replSet, "scheduleDB_v2_wallet");
    await assert.rejects(() => migrateSemester5(), (error) => error.code === "UNSUPPORTED_DATABASE");
    await assert.rejects(() => rollbackSemester5(), (error) => error.code === "UNSUPPORTED_DATABASE");
  });

  test("an injected failure rolls the isolated database back to the source baseline", async () => {
    await connect(replSet, ISOLATED);
    await mongoose.connection.dropDatabase();
    await Promise.all([Slot.createIndexes(), ScheduleTemplate.createIndexes(), StudentSchedule.createIndexes()]);
    await installLegacy();
    const before = await snapshot();
    await assert.rejects(
      () => migrateSemester5({ failAfter: "insert" }),
      (error) => error instanceof MigrationError && error.code === "INJECTED_FAILURE"
    );
    assert.equal(await mongoose.connection.collection("migrationlocks").countDocuments(), 0);
    assert.equal(await mongoose.connection.collection("migrationjournals").countDocuments(), 0);
    const source = await validateSourceBaseline();
    assert.equal(source.counts.slots, 172);
    assert.equal(source.counts.templates, 6);
    assertSnapshot(await snapshot(), before);
    await mongoose.connection.dropDatabase();
  });

  test("migrates the isolated baseline and passes the updated integrity checks", async () => {
    await connect(replSet, ISOLATED);
    await mongoose.connection.dropDatabase();
    await Promise.all([Slot.createIndexes(), ScheduleTemplate.createIndexes(), StudentSchedule.createIndexes()]);
    await installLegacy();
    const before = await snapshot();
    const source = await validateSourceBaseline();
    assert.equal(source.ok, true);
    assert.equal(source.counts.slots, 172);
    assert.equal(source.counts.templates, 6);

    const migrated = await migrateSemester5();
    assert.equal(migrated.wrote, true);
    assert.equal(migrated.alreadyMigrated, false);
    assert.deepEqual(migrated.counts, { slots: 195, templates: 11, schedules: 13 });

    const repeated = await migrateSemester5();
    assert.equal(repeated.alreadyMigrated, true);
    assert.equal(repeated.wrote, false);
    assert.equal(await Slot.countDocuments(), 195);

    const integrity = await validateBaseline();
    assert.equal(integrity.ok, true);
    assert.equal(integrity.counts.slots, 195);
    assert.equal(integrity.counts.templates, 11);
    assert.equal(integrity.counts.schedules, 13);
    assert.equal(integrity.counts.records, 695);
    assert.equal(integrity.counts.users, 28);

    const plan = buildSchedulePlan(buildFoundation(), (await import("../seed/unified/fixtures/scheduling.js")).buildScheduling());
    const slots = await Slot.find().populate("course", "code").lean();
    const templates = await ScheduleTemplate.find().lean();
    const schedules = await StudentSchedule.find().populate("student", "studentId").lean();

    assert.equal(templates.length, 11);
    assert.equal(slots.length, 195);
    assert.equal(schedules.length, 13);

    const byStudent = new Map(schedules.map((schedule) => [schedule.student.studentId, schedule]));
    for (const assignment of plan.normal) {
      const schedule = byStudent.get(assignment.studentId);
      const template = templates.find((item) => String(item._id) === String(schedule.template));
      assert.equal(template.groupNumber, assignment.groupNumber, assignment.name);
      assert.equal(template.tutorialNumber, assignment.tutorialNumber, assignment.name);
      assert.deepEqual([...schedule.slots].map(String).sort(), [...template.slots].map(String).sort(), assignment.name);
    }

    const laila = byStudent.get("64-12358");
    const hana = byStudent.get("64-12355");
    const lailaTemplate = templates.find((item) => String(item._id) === String(laila.template));
    const hanaTemplate = templates.find((item) => String(item._id) === String(hana.template));
    const lectures = (template) => template.slots.filter((id) => slots.find((slot) => String(slot._id) === String(id) && slot.type === "Lecture")).map(String).sort();
    assert.deepEqual(lectures(lailaTemplate), lectures(hanaTemplate));
    assert.notDeepEqual(
      lailaTemplate.slots.map(String).sort(),
      hanaTemplate.slots.map(String).sort()
    );

    const dmetEmpty = templates.find((item) => item.major === "DMET" && item.groupNumber === 1 && item.tutorialNumber === 2);
    assert.equal(schedules.some((schedule) => String(schedule.template) === String(dmetEmpty._id)), false);
    const sharedWithLaila = dmetEmpty.slots.filter((id) => laila.slots.map(String).includes(String(id)));
    assert.ok(sharedWithLaila.length > 0);
    assert.ok(sharedWithLaila.some((id) => slots.find((slot) => String(slot._id) === String(id)).assignedCount > 0));

    const references = new Map();
    for (const schedule of schedules) {
      for (const id of schedule.slots) references.set(String(id), (references.get(String(id)) ?? 0) + 1);
    }
    for (const slot of slots) {
      assert.equal(slot.assignedCount, references.get(String(slot._id)) ?? 0, slot.course.code);
      assert.equal(slot.assignedCount <= slot.maxCapacity, true);
    }

    const after = await snapshot();
    assert.equal(after.records, before.records);
    assert.deepEqual(after.wallets, before.wallets);
    assert.deepEqual(after.notifications, before.notifications);
    assert.equal(after.preferences, before.preferences);
    assert.equal(
      after.passwords.every((entry, index) => entry[1] === before.passwords[index][1]),
      true,
      "A password hash changed."
    );

    const youssef = byStudent.get("64-12349");
    const salma = byStudent.get("64-12350");
    assert.equal(youssef.status, "Draft");
    assert.equal(youssef.slots.length, 14);
    assert.equal(salma.status, "Ready for Student Review");
    assert.equal(salma.slots.length, 11);
    assert.equal(youssef.template ?? null, null);
    assert.equal(salma.template ?? null, null);
    await mongoose.connection.dropDatabase();
  });

  test("rollback restores the source baseline and the migration can be applied again", async () => {
    await connect(replSet, ISOLATED);
    await mongoose.connection.dropDatabase();
    await Promise.all([Slot.createIndexes(), ScheduleTemplate.createIndexes(), StudentSchedule.createIndexes()]);
    await installLegacy();
    const before = await snapshot();
    await migrateSemester5();
    assert.equal(await Slot.countDocuments(), 195);
    const rolled = await rollbackSemester5();
    assert.equal(rolled.rolledBack, true);
    assertSnapshot(await snapshot(), before);
    const source = await validateSourceBaseline();
    assert.equal(source.counts.slots, 172);
    await migrateSemester5();
    const integrity = await validateBaseline();
    assert.equal(integrity.ok, true);
    assert.equal(integrity.counts.slots, 195);
    assert.equal(integrity.counts.templates, 11);
    await mongoose.connection.dropDatabase();
  });

  test("workflow checks run on a separate migrated copy", async () => {
    await connect(replSet, ISOLATED);
    await mongoose.connection.dropDatabase();
    await Promise.all([Slot.createIndexes(), ScheduleTemplate.createIndexes(), StudentSchedule.createIndexes()]);
    await installLegacy();
    await migrateSemester5();

    const winter = await mongoose.connection.collection("academicterms").findOne({ academicYear: "2026/2027", season: "Winter" });
    const coordinator = await User.findOne({ email: "coordinator@guc.edu.eg" });
    const templates = await ScheduleTemplate.find().lean();
    const templateOf = (major, groupNumber, tutorialNumber) => templates.find(
      (item) => item.major === major && item.semester === 5 && item.groupNumber === groupNumber && item.tutorialNumber === tutorialNumber
    );
    const userOf = (studentId) => User.findOne({ studentId });
    const scheduleOf = async (studentId) => StudentSchedule.findOne({ student: (await userOf(studentId))._id }).populate("slots");

    const lectureIds = (schedule) => schedule.slots.filter((slot) => slot.type === "Lecture").map((slot) => String(slot._id)).sort();
    const sectionIds = (schedule) => schedule.slots.filter((slot) => slot.type !== "Lecture").map((slot) => String(slot._id)).sort();

    const yassinBefore = await scheduleOf("64-12359");
    const omarBefore = await scheduleOf("64-12357");
    const lectureCountBefore = await Slot.findById(lectureIds(yassinBefore)[0]).select("assignedCount");
    const yassin = await userOf("64-12359");
    const omar = await userOf("64-12357");
    const opened = await createSwapRequest(yassin, { desiredTemplateIds: [String(omarBefore.template)] }, evaluationNow);
    await completeSwapRequest(omar, opened.id, evaluationNow);
    const yassinAfter = await scheduleOf("64-12359");
    const omarAfter = await scheduleOf("64-12357");
    assert.deepEqual(lectureIds(yassinAfter), lectureIds(yassinBefore));
    assert.deepEqual(lectureIds(omarAfter), lectureIds(omarBefore));
    assert.deepEqual(sectionIds(yassinAfter), sectionIds(omarBefore));
    assert.deepEqual(sectionIds(omarAfter), sectionIds(yassinBefore));
    assert.equal((await Slot.findById(lectureIds(yassinBefore)[0])).assignedCount, lectureCountBefore.assignedCount);

    const lailaBefore = await scheduleOf("64-12358");
    const ramyBefore = await scheduleOf("64-12364");
    const laila = await userOf("64-12358");
    const ramy = await userOf("64-12364");
    const cross = await createSwapRequest(laila, { desiredTemplateIds: [String(ramyBefore.template)] }, evaluationNow);
    await completeSwapRequest(ramy, cross.id, evaluationNow);
    const lailaAfter = await scheduleOf("64-12358");
    assert.deepEqual(lectureIds(lailaAfter), lectureIds(ramyBefore));
    assert.notDeepEqual(lectureIds(lailaAfter), lectureIds(lailaBefore));

    const counts = new Map((await Slot.find().select("assignedCount").lean()).map((slot) => [String(slot._id), slot.assignedCount]));
    const privateSection = async (template) => {
      const rows = await Slot.find({ _id: { $in: template.slots }, type: { $ne: "Lecture" } }).select("_id").lean();
      return rows[0]._id;
    };
    for (const template of templates.filter((item) => item.major === "CS" && item.semester === 5)) {
      await Slot.updateOne({ _id: await privateSection(template) }, { $set: { assignedCount: 24 } });
    }
    const blocked = await autoAssignUnscheduledStudents({
      coordinatorId: coordinator._id,
      now: evaluationNow,
      termId: String(winter._id),
    });
    assert.deepEqual(blocked.assigned, []);
    assert.equal(blocked.unassigned.map((item) => item.studentId).sort().join(), "64-12356,64-12360");
    for (const [id, count] of counts) await Slot.updateOne({ _id: id }, { $set: { assignedCount: count } });

    const manual = await assignStandardGroup({
      studentId: "64-12356",
      templateId: String(templateOf("CS", 3, 6)._id),
      coordinatorId: coordinator._id,
      now: new Date("2026-09-01T08:00:00.000Z"),
      termId: String(winter._id),
    });
    assert.equal(manual.groupNumber, 3);
    const ziad = await scheduleOf("64-12356");
    assert.deepEqual(ziad.slots.map((slot) => String(slot._id)).sort(), templateOf("CS", 3, 6).slots.map(String).sort());

    const openTemplate = templateOf("CS", 1, 2);
    for (const template of templates.filter((item) => item.major === "CS" && item.semester === 5 && String(item._id) !== String(openTemplate._id))) {
      await Slot.updateOne({ _id: await privateSection(template) }, { $set: { assignedCount: 24 } });
    }
    const placed = await autoAssignUnscheduledStudents({
      coordinatorId: coordinator._id,
      now: evaluationNow,
      termId: String(winter._id),
    });
    assert.deepEqual(placed.assigned.map((item) => item.studentId), ["64-12360"]);
    assert.equal(String((await scheduleOf("64-12360")).template), String(openTemplate._id));

    const salma = await userOf("64-12350");
    const salmaSchedule = await scheduleOf("64-12350");
    const populated = await StudentSchedule.findById(salmaSchedule._id).populate({ path: "slots", populate: { path: "course", select: "code" } });
    const tutorial1 = populated.slots.find((slot) => slot.course.code === "CSEN 503" && slot.type === "Tutorial");
    const tutorial2 = await Slot.findOne({ course: tutorial1.course, type: "Tutorial", groupNumber: 2 }).populate("course", "code");
    const tutorial5 = await Slot.findOne({ course: tutorial1.course, type: "Tutorial", groupNumber: 5 }).populate("course", "code");
    const lecture3 = await Slot.findOne({ course: tutorial1.course, type: "Lecture", groupNumber: 3 });
    const dmetTutorial = populated.slots.find((slot) => slot.course.code === "DMET 502" && slot.type === "Tutorial");

    assert.equal(tutorial2.lectureGroup, 1);
    assert.equal(tutorial1.lectureGroup, 1);
    assert.equal(slotsOverlap(tutorial2, dmetTutorial), false);
    assert.equal(populated.slots.some((slot) => slotsOverlap(slot, tutorial2)), false);
    assert.equal(slotsOverlap(tutorial5, dmetTutorial), true);
    assert.equal(sharedStudentsReason(tutorial5, dmetTutorial), null);

    const pending = await createSlotChangeRequest(salma, { slotId: String(tutorial1._id), note: "isolated alternatives" }, evaluationNow);
    const detail = await getSlotChangeRequestDetail(coordinator, pending.id);
    const alternative5 = detail.alternatives.find((slot) => slot.groupNumber === 5);
    // The alternative overlaps another slot of this student's own schedule, so it is a clash even though
    // the two sections have no students in common, and it cannot be approved
    assert.equal(alternative5.clashes, true);
    await assert.rejects(
      () => resolveSlotChangeRequest(coordinator, pending.id, { status: "Approved", replacementSlotId: String(tutorial5._id), responseNote: "Overlaps." }),
      (error) => error.code === "TIMETABLE_CLASH" && error.status === 409
    );
    await resolveSlotChangeRequest(coordinator, pending.id, { status: "Rejected", responseNote: "Replacement overlaps the student's schedule." });

    const positive = await createSlotChangeRequest(salma, { slotId: String(tutorial1._id) }, evaluationNow);
    const approved = await resolveSlotChangeRequest(coordinator, positive.id, {
      status: "Approved",
      replacementSlotId: String(tutorial2._id),
      responseNote: "Same lecture group.",
    });
    assert.equal(approved.ok, true);
    const moved = await StudentSchedule.findById(populated._id).populate({ path: "slots", populate: { path: "course", select: "code" } });
    assert.equal(moved.slots.some((slot) => String(slot._id) === String(tutorial2._id)), true);
    assert.equal(moved.slots.some((slot) => String(slot._id) === String(tutorial1._id)), false);
    assert.equal(moved.slots.find((slot) => slot.course.code === "CSEN 503" && slot.type === "Tutorial").lectureGroup, 1);

    const lecture = moved.slots.find((slot) => slot.course.code === "CSEN 503" && slot.type === "Lecture");
    const lectureRequest = await createSlotChangeRequest(salma, { slotId: String(lecture._id) }, evaluationNow);
    const lectureApproval = await resolveSlotChangeRequest(coordinator, lectureRequest.id, {
      status: "Approved",
      replacementSlotId: String(lecture3._id),
      responseNote: "Lecture only.",
    });
    const split = await StudentSchedule.findById(populated._id).populate({ path: "slots", populate: { path: "course", select: "code" } });
    const splitLecture = split.slots.find((slot) => slot.course.code === "CSEN 503" && slot.type === "Lecture");
    const splitTutorial = split.slots.find((slot) => slot.course.code === "CSEN 503" && slot.type === "Tutorial");
    assert.equal(lectureApproval.ok, true);
    assert.equal(splitLecture.groupNumber, 3);
    assert.equal(splitTutorial.lectureGroup, 1);
    assert.notEqual(splitLecture.groupNumber, splitTutorial.lectureGroup);
  });

  test("refuses shared authorization unless the value, flag, and database name all match", async () => {
    await connect(replSet, SHARED_DATABASE);
    await mongoose.connection.dropDatabase();
    await Promise.all([Slot.createIndexes(), ScheduleTemplate.createIndexes(), StudentSchedule.createIndexes()]);
    await installLegacy();
    const before = await snapshot();
    const counts = await guardCounts();

    await rejectCode(() => migrateSemester5(), "FORBIDDEN_DATABASE");
    await rejectCode(() => migrateSemester5({ authorization: sharedAuthorization({ env: {} }) }), "FORBIDDEN_DATABASE");
    await rejectCode(() => migrateSemester5({
      authorization: sharedAuthorization({ env: { SEMESTER5_SHARED_MIGRATION: "yes" } }),
    }), "FORBIDDEN_DATABASE");
    await rejectCode(() => migrateSemester5({
      authorization: sharedAuthorization({ confirmSharedMigration: false }),
    }), "FORBIDDEN_DATABASE");
    await rejectCode(() => migrateSemester5({
      authorization: { env: SHARED_ENV, confirmSharedMigration: true },
    }), "FORBIDDEN_DATABASE");
    await rejectCode(() => migrateSemester5({
      authorization: sharedAuthorization({ confirmSharedRollback: true }),
    }), "CONFLICTING_FLAGS");
    await rejectCode(() => rollbackSemester5({
      authorization: sharedAuthorization(),
    }), "ROLLBACK_REFUSED");

    assertSnapshot(await snapshot(), before);
    assert.deepEqual(await guardCounts(), counts);
    await mongoose.connection.dropDatabase();
  });

  test("refuses a requested database name that is not the connected database", async () => {
    await connect(replSet, ISOLATED);
    const locks = await mongoose.connection.collection("migrationlocks").countDocuments();
    const journals = await mongoose.connection.collection("migrationjournals").countDocuments();
    await rejectCode(() => migrateSemester5({
      authorization: sharedAuthorization(),
    }), "DATABASE_MISMATCH");
    assert.equal(await mongoose.connection.collection("migrationlocks").countDocuments(), locks);
    assert.equal(await mongoose.connection.collection("migrationjournals").countDocuments(), journals);

    await connect(replSet, SHARED_DATABASE);
    assert.throws(() => assertConnectedName(ISOLATED), (error) => error.code === "DATABASE_MISMATCH");
  });

  test("refuses shared flags on the isolated database and forbids scheduleDB with every flag", async () => {
    await connect(replSet, ISOLATED);
    await mongoose.connection.dropDatabase();
    await Promise.all([Slot.createIndexes(), ScheduleTemplate.createIndexes(), StudentSchedule.createIndexes()]);
    await installLegacy();
    const before = await snapshot();
    await rejectCode(() => migrateSemester5({
      authorization: {
        databaseName: ISOLATED,
        confirmSharedMigration: true,
        env: SHARED_ENV,
      },
    }), "MISMATCHED_AUTHORIZATION");
    assertSnapshot(await snapshot(), before);

    await connect(replSet, "scheduleDB");
    await rejectCode(() => migrateSemester5({
      authorization: sharedAuthorization({ databaseName: "scheduleDB" }),
    }), "FORBIDDEN_DATABASE");
    await rejectCode(() => rollbackSemester5({
      authorization: {
        databaseName: "scheduleDB",
        confirmSharedMigration: true,
        confirmSharedRollback: true,
        env: SHARED_ENV,
      },
    }), "FORBIDDEN_DATABASE");
    assert.equal(await mongoose.connection.collection("slots").countDocuments(), 0);
    await mongoose.connection.dropDatabase();
  });

  test("an unexpected empty draft aborts without a lock, journal, or partial change", async () => {
    await connect(replSet, SHARED_DATABASE);
    await mongoose.connection.dropDatabase();
    await Promise.all([Slot.createIndexes(), ScheduleTemplate.createIndexes(), StudentSchedule.createIndexes()]);
    await installLegacy();
    const adam = await User.findOne({ studentId: "64-12353" });
    const winter = await AcademicTerm.findOne({ academicYear: "2026/2027", season: "Winter" });
    const coordinator = await User.findOne({ email: "coordinator@guc.edu.eg" });
    await StudentSchedule.create({
      student: adam._id,
      term: winter._id,
      studentType: "advising",
      status: "Draft",
      courses: [],
      slots: [],
      mandatoryCourses: [],
      version: 1,
      autoAssigned: false,
      createdBy: coordinator._id,
      updatedBy: coordinator._id,
    });
    const before = await snapshot();
    const counts = await guardCounts();

    await rejectCode(() => migrateSemester5({ authorization: sharedAuthorization() }), "SOURCE_MISMATCH");

    assert.equal(counts.migrationlocks, 0);
    assert.equal(counts.migrationjournals, 0);
    assert.deepEqual(await guardCounts(), counts);
    assertSnapshot(await snapshot(), before);
    assert.equal(await Slot.countDocuments(), 172);
    assert.equal(await StudentSchedule.countDocuments(), 14);
    await mongoose.connection.dropDatabase();
  });

  test("shared authorization migrates an in-memory scheduleDB_v2 and cannot roll it back", async () => {
    await connect(replSet, SHARED_DATABASE);
    await mongoose.connection.dropDatabase();
    await Promise.all([Slot.createIndexes(), ScheduleTemplate.createIndexes(), StudentSchedule.createIndexes()]);
    await installLegacy();
    const before = await snapshot();
    const migrated = await migrateSemester5({ authorization: sharedAuthorization() });
    assert.equal(migrated.databaseName, SHARED_DATABASE);
    assert.equal(migrated.wrote, true);
    assert.deepEqual(migrated.counts, { slots: 195, templates: 11, schedules: 13 });
    const repeated = await migrateSemester5({ authorization: sharedAuthorization() });
    assert.equal(repeated.alreadyMigrated, true);

    const migratedSnapshot = await snapshot();
    await rejectCode(() => rollbackSemester5({ authorization: sharedAuthorization() }), "ROLLBACK_REFUSED");
    await rejectCode(() => rollbackSemester5({
      authorization: sharedAuthorization({ confirmSharedRollback: true }),
    }), "CONFLICTING_FLAGS");
    await rejectCode(() => migrateSemester5({
      authorization: sharedAuthorization({ confirmSharedMigration: false, confirmSharedRollback: true }),
    }), "CONFLICTING_FLAGS");
    assertSnapshot(await snapshot(), migratedSnapshot);
    assert.equal(await Slot.countDocuments(), 195);

    const rolled = await rollbackSemester5({
      authorization: sharedAuthorization({ confirmSharedMigration: false, confirmSharedRollback: true }),
    });
    assert.equal(rolled.rolledBack, true);
    assertSnapshot(await snapshot(), before);
    assert.equal(await mongoose.connection.collection("migrationlocks").countDocuments(), 0);
    assert.equal(await mongoose.connection.collection("migrationjournals").countDocuments(), 0);
    await mongoose.connection.dropDatabase();
  });

  test("command arguments reject missing, unknown, and conflicting flags", async () => {
    assert.throws(() => parseMigrationArgs([]), (error) => error.code === "DATABASE_REQUIRED");
    assert.throws(() => parseMigrationArgs(["--database"]), (error) => error.code === "DATABASE_REQUIRED");
    assert.throws(() => parseMigrationArgs(["--database", "scheduleDB"]), (error) => error.code === "FORBIDDEN_DATABASE");
    assert.throws(() => parseMigrationArgs(["--migrate", "--database", SHARED_DATABASE]), (error) => error.code === "UNKNOWN_ARGUMENT");
    assert.throws(() => parseMigrationArgs([
      "--database", SHARED_DATABASE, "--confirm-shared-migration", "--confirm-shared-rollback",
    ]), (error) => error.code === "CONFLICTING_FLAGS");
    assert.throws(() => parseMigrationArgs([
      "--database", SHARED_DATABASE, "--rollback", "--confirm-shared-migration",
    ]), (error) => error.code === "CONFLICTING_FLAGS");
    assert.throws(() => parseMigrationArgs([
      "--database", SHARED_DATABASE, "--confirm-shared-rollback",
    ]), (error) => error.code === "CONFLICTING_FLAGS");

    const parsed = parseMigrationArgs(["--database", SHARED_DATABASE, "--confirm-shared-migration"]);
    assert.equal(parsed.confirmSharedMigration, true);
    assert.equal(parsed.rollback, false);
    const rollback = parseMigrationArgs(["--database", SHARED_DATABASE, "--rollback", "--confirm-shared-rollback"]);
    assert.equal(rollback.confirmSharedRollback, true);
    assert.equal(rollback.confirmSharedMigration, false);

    const secret = "do-not-print-this-secret";
    const refused = await runCli(
      ["--database", "scheduleDB", "--confirm-shared-migration"],
      { MONGO_URI: `mongodb://migration-user:${secret}@127.0.0.1:1/admin`, SEMESTER5_SHARED_MIGRATION: SHARED_CONFIRMATION }
    );
    assert.equal(refused.status, 1);
    assert.equal(`${refused.stdout}${refused.stderr}`.includes(secret), false);
    assert.match(refused.stderr, /scheduleDB/);

    const conflicting = await runCli([
      "--database", SHARED_DATABASE, "--confirm-shared-migration", "--rollback", "--confirm-shared-rollback",
    ], { MONGO_URI: `mongodb://migration-user:${secret}@127.0.0.1:1/admin` });
    assert.equal(conflicting.status, 1);
    assert.match(conflicting.stderr, /conflict/i);
    assert.equal(`${conflicting.stdout}${conflicting.stderr}`.includes(secret), false);

    const unreachable = await runCli(
      ["--database", SHARED_DATABASE, "--confirm-shared-migration"],
      {
        MONGO_URI: `mongodb://migration-user:${secret}@127.0.0.1:1/admin?serverSelectionTimeoutMS=400`,
        SEMESTER5_SHARED_MIGRATION: SHARED_CONFIRMATION,
      }
    );
    assert.equal(unreachable.status, 1);
    assert.equal(`${unreachable.stdout}${unreachable.stderr}`.includes(secret), false);
    assert.equal(`${unreachable.stdout}${unreachable.stderr}`.includes("mongodb://"), false);
  });

  test("the runner verifies the connected database, then closes it on success or failure", async () => {
    await connect(replSet, SHARED_DATABASE);
    await mongoose.connection.dropDatabase();
    await Promise.all([Slot.createIndexes(), ScheduleTemplate.createIndexes(), StudentSchedule.createIndexes()]);
    await installLegacy();
    const before = await snapshot();
    const uri = replSet.getUri();
    await mongoose.disconnect();

    await rejectCode(
      () => runSemester5Migration(["--database", SHARED_DATABASE], { MONGO_URI: uri }),
      "FORBIDDEN_DATABASE"
    );
    assert.equal(mongoose.connection.readyState, 0);
    await connect(replSet, SHARED_DATABASE);
    assertSnapshot(await snapshot(), before);
    await mongoose.disconnect();

    const migrated = await runSemester5Migration(
      ["--database", SHARED_DATABASE, "--confirm-shared-migration"],
      { MONGO_URI: uri, SEMESTER5_SHARED_MIGRATION: SHARED_CONFIRMATION }
    );
    assert.equal(migrated.wrote, true);
    assert.equal(migrated.databaseName, SHARED_DATABASE);
    assert.equal(mongoose.connection.readyState, 0);

    await connect(replSet, SHARED_DATABASE);
    assert.equal(await Slot.countDocuments(), 195);
    assert.equal(await mongoose.connection.collection("migrationlocks").countDocuments(), 1);
    await mongoose.disconnect();

    await rejectCode(
      () => runSemester5Migration(
        ["--database", SHARED_DATABASE, "--rollback", "--confirm-shared-migration"],
        { MONGO_URI: uri, SEMESTER5_SHARED_MIGRATION: SHARED_CONFIRMATION }
      ),
      "CONFLICTING_FLAGS"
    );
    assert.equal(mongoose.connection.readyState, 0);

    const rolled = await runSemester5Migration(
      ["--database", SHARED_DATABASE, "--rollback", "--confirm-shared-rollback"],
      { MONGO_URI: uri, SEMESTER5_SHARED_MIGRATION: SHARED_CONFIRMATION }
    );
    assert.equal(rolled.rolledBack, true);
    assert.equal(mongoose.connection.readyState, 0);
    await connect(replSet, SHARED_DATABASE);
    assertSnapshot(await snapshot(), before);
    assert.equal(await mongoose.connection.collection("migrationlocks").countDocuments(), 0);
    await mongoose.connection.dropDatabase();
  });

  test("a database that is not a replica set is refused before any change", async () => {
    const standalone = await MongoMemoryServer.create();
    try {
      if (mongoose.connection.readyState !== 0) await mongoose.disconnect();
      await mongoose.connect(standalone.getUri(), { dbName: ISOLATED });
      await rejectCode(() => migrateSemester5(), "TRANSACTIONS_UNSUPPORTED");
      assert.equal(await mongoose.connection.collection("slots").countDocuments(), 0);
      assert.equal(await mongoose.connection.collection("migrationlocks").countDocuments(), 0);
    } finally {
      await mongoose.disconnect();
      await standalone.stop();
    }
  });
});
