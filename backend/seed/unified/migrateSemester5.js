/*
 * Migration from the one-tutorial semester-5 baseline to two tutorial
 * subgroups per lecture group. scheduleDB is always refused. scheduleDB_v2
 * is refused unless the caller passes the shared confirmation value, the
 * shared flag, and that exact database name. Callers open the connection.
 * This module does not read environment files and does not print
 * credentials or password hashes.
 */

import mongoose from "mongoose";

import Course from "../../models/Course.js";
import CourseOffering from "../../models/CourseOffering.js";
import AcademicRecord from "../../models/AcademicRecord.js";
import AcademicTerm from "../../models/AcademicTerm.js";
import ExitExamRequest from "../../models/ExitExamRequest.js";
import ExtraHoursFinancialRecord from "../../models/ExtraHoursFinancialRecord.js";
import ExtraHoursRequest from "../../models/ExtraHoursRequest.js";
import GraduationPlan from "../../models/GraduationPlan.js";
import MandatoryRemovalRequest from "../../models/MandatoryRemovalRequest.js";
import Notification from "../../models/Notification.js";
import ScheduleTemplate from "../../models/ScheduleTemplate.js";
import SchedulingPreference from "../../models/SchedulingPreference.js";
import Slot from "../../models/Slot.js";
import SlotChangeRequest from "../../models/SlotChangeRequest.js";
import StudentSchedule from "../../models/StudentSchedule.js";
import SwapRequest from "../../models/SwapRequest.js";
import User from "../../models/User.js";
import WalletTransaction from "../../models/WalletTransaction.js";
import { buildFoundation } from "./fixtures/foundation.js";
import { buildLegacyScheduling, buildScheduling } from "./fixtures/scheduling.js";
import { LEGACY_ASSIGNMENTS, buildSchedulePlan, findTemplate } from "./fixtures/schedules.js";
import { NEW_MEETINGS, SECTION_CAPACITY, SUBGROUP_TEMPLATES } from "./fixtures/semester5Subgroups.js";

export const MIGRATION_ID = "semester5-tutorial-subgroups";
export const ALLOWED_DATABASES = Object.freeze(["scheduleDB_v2_semester5_isolated"]);
export const SHARED_DATABASE = "scheduleDB_v2";
export const SHARED_CONFIRMATION = "confirm-scheduleDB_v2";
const FORBIDDEN_DATABASE = "scheduleDB";
const LOCKS = "migrationlocks";
const JOURNALS = "migrationjournals";

export class MigrationError extends Error {
  constructor(message, code = "MIGRATION_REFUSED") {
    super(message);
    this.name = "MigrationError";
    this.code = code;
  }
}

export class AlreadyMigrated extends MigrationError {
  constructor() {
    super("The semester-5 subgroup migration has already been applied.", "ALREADY_MIGRATED");
  }
}

function assert(condition, message) {
  if (!condition) throw new MigrationError(message, "SOURCE_MISMATCH");
}

function sharedFlagsConflict(authorization) {
  return authorization.confirmSharedMigration === true && authorization.confirmSharedRollback === true;
}

export function assertMigrationDatabase(name, authorization = {}, mode = "migration") {
  const databaseName = String(name ?? "").trim();

  if (databaseName === FORBIDDEN_DATABASE) {
    throw new MigrationError("Refusing to migrate scheduleDB.", "FORBIDDEN_DATABASE");
  }

  if (sharedFlagsConflict(authorization)) {
    throw new MigrationError("Migration and rollback authorization conflict.", "CONFLICTING_FLAGS");
  }

  if (authorization.databaseName && authorization.databaseName !== databaseName) {
    throw new MigrationError("The requested database does not match the connected database.", "DATABASE_MISMATCH");
  }

  if (databaseName === SHARED_DATABASE) {
    const confirmed = authorization.env?.SEMESTER5_SHARED_MIGRATION === SHARED_CONFIRMATION;
    const named = authorization.databaseName === SHARED_DATABASE;
    const migrationFlag = authorization.confirmSharedMigration === true;
    const rollbackFlag = authorization.confirmSharedRollback === true;

    if (mode === "rollback" && migrationFlag) {
      throw new MigrationError("Shared migration authorization cannot roll back.", "ROLLBACK_REFUSED");
    }

    if (mode === "migration" && rollbackFlag) {
      throw new MigrationError("Shared rollback authorization cannot migrate.", "CONFLICTING_FLAGS");
    }

    const allowed = confirmed && named && (mode === "rollback" ? rollbackFlag : migrationFlag);
    if (!allowed) {
      throw new MigrationError("Refusing to migrate scheduleDB_v2.", "FORBIDDEN_DATABASE");
    }

    return databaseName;
  }

  if (authorization.confirmSharedMigration === true || authorization.confirmSharedRollback === true) {
    throw new MigrationError("Shared authorization does not apply to this database.", "MISMATCHED_AUTHORIZATION");
  }

  if (!ALLOWED_DATABASES.includes(databaseName)) {
    throw new MigrationError("Refusing to migrate a database outside the isolated allowlist.", "UNSUPPORTED_DATABASE");
  }

  return databaseName;
}

function connectedName(authorization = {}, mode = "migration") {
  const name = mongoose.connection?.db?.databaseName;

  if (!name || mongoose.connection.readyState !== 1) {
    throw new MigrationError("There is no open database connection.", "NOT_CONNECTED");
  }

  return assertMigrationDatabase(name, authorization, mode);
}

async function assertReplicaSet() {
  let hello;

  try {
    hello = await mongoose.connection.db.command({ hello: 1 });
  } catch {
    throw new MigrationError("The database did not confirm transaction support.", "TRANSACTIONS_UNSUPPORTED");
  }

  if (!hello?.setName && hello?.msg !== "isdbgrid") {
    throw new MigrationError("The database does not support a transaction.", "TRANSACTIONS_UNSUPPORTED");
  }
}

function count(model, session) {
  const query = model.countDocuments();
  return session ? query.session(session) : query;
}

function signatureOf(parts) {
  return [
    parts.termKey,
    parts.courseCode,
    parts.type,
    parts.groupNumber,
    parts.lectureGroup ?? "-",
    parts.day,
    parts.startTime,
    parts.endTime,
    parts.room,
    parts.maxCapacity,
  ].join("|");
}

function fixtureSignature(slot) {
  return signatureOf(slot);
}

function bound(model, session) {
  const query = model.find();
  return session ? query.session(session) : query;
}

async function loadContext(session) {
  const [courses, terms, offerings, slots, templates, schedules, users] = await Promise.all([
    bound(Course, session).select("code").lean(),
    bound(AcademicTerm, session).select("academicYear season").lean(),
    bound(CourseOffering, session).select("course term").lean(),
    bound(Slot, session).lean(),
    bound(ScheduleTemplate, session).lean(),
    bound(StudentSchedule, session).select("student term template slots status studentType courses").lean(),
    bound(User, session).select("studentId fullName walletBalance").lean(),
  ]);

  const courseCode = new Map(courses.map((course) => [String(course._id), course.code]));
  const courseId = new Map(courses.map((course) => [course.code, course._id]));
  const termKey = new Map(terms.map((term) => [String(term._id), `${term.academicYear}:${term.season}`]));
  const winter = terms.find((term) => term.academicYear === "2026/2027" && term.season === "Winter");

  const describe = (slot) => signatureOf({
    termKey: termKey.get(String(slot.term)),
    courseCode: courseCode.get(String(slot.course)),
    type: slot.type,
    groupNumber: slot.groupNumber,
    lectureGroup: slot.lectureGroup,
    day: slot.day,
    startTime: slot.startTime,
    endTime: slot.endTime,
    room: slot.room,
    maxCapacity: slot.maxCapacity,
  });

  return {
    courses, terms, offerings, slots, templates, schedules, users, courseCode, courseId, termKey, winter, describe,
  };
}

function sameId(left, right) {
  return String(left) === String(right);
}

export async function validateSourceBaseline({ authorization = {}, session = null } = {}) {
  connectedName(authorization);
  const foundation = buildFoundation();
  const legacy = buildLegacyScheduling(foundation);
  const plan = buildSchedulePlan(foundation, legacy, { legacy: true });
  const context = await loadContext(session);
  const failures = [];
  const check = (condition, message) => {
    if (!condition) failures.push(message);
  };

  const counts = {
    users: context.users.length,
    courses: context.courses.length,
    terms: context.terms.length,
    records: await count(AcademicRecord, session),
    offerings: context.offerings.length,
    slots: context.slots.length,
    templates: context.templates.length,
    schedules: context.schedules.length,
    preferences: await count(SchedulingPreference, session),
    walletTransactions: await count(WalletTransaction, session),
    notifications: await count(Notification, session),
  };

  check(counts.users === foundation.counts.users, `users ${counts.users}`);
  check(counts.courses === foundation.counts.courses, `courses ${counts.courses}`);
  check(counts.terms === foundation.counts.terms, `terms ${counts.terms}`);
  check(counts.records === foundation.counts.records, `records ${counts.records}`);
  check(counts.offerings === legacy.counts.offerings, `offerings ${counts.offerings}`);
  check(counts.slots === legacy.counts.slots, `slots ${counts.slots}`);
  check(counts.templates === legacy.counts.templates, `templates ${counts.templates}`);
  check(counts.schedules === plan.counts.schedules, `schedules ${counts.schedules}`);
  check(counts.preferences === 1, `preferences ${counts.preferences}`);
  check(counts.walletTransactions === 1, `wallet ${counts.walletTransactions}`);
  // one assigned-group notice per normal student; a seed made after Req 117 also holds Salma's ready-for-review notice
  check(
    counts.notifications === plan.normal.length || counts.notifications === plan.normal.length + 1,
    `notifications ${counts.notifications}`
  );

  const requests = await Promise.all([
    count(SwapRequest, session),
    count(SlotChangeRequest, session),
    count(ExtraHoursRequest, session),
    count(ExtraHoursFinancialRecord, session),
    count(MandatoryRemovalRequest, session),
    count(GraduationPlan, session),
    count(ExitExamRequest, session),
  ]);
  check(requests.every((count) => count === 0), "A request or plan collection is not empty.");

  const actual = new Set(context.slots.map(context.describe));
  const expected = new Set(legacy.slots.map(fixtureSignature));
  check(actual.size === context.slots.length, "Duplicate slot identities.");
  for (const value of expected) check(actual.has(value), `Missing source meeting ${value}.`);
  for (const value of actual) check(expected.has(value), `Unexpected source meeting ${value}.`);

  const referenced = new Set();
  for (const template of context.templates) {
    for (const id of template.slots ?? []) referenced.add(String(id));
  }
  for (const schedule of context.schedules) {
    for (const id of schedule.slots ?? []) referenced.add(String(id));
  }
  const expectedOrphans = legacy.slots.filter((slot) => slot.purpose !== "timetable");
  const expectedOrphanSignatures = new Set(expectedOrphans.map(fixtureSignature));
  const orphans = context.slots.filter((slot) => expectedOrphanSignatures.has(context.describe(slot)));
  check(orphans.length === 2 && expectedOrphans.length === 2, `Expected orphan slots: ${orphans.length}.`);
  check(
    orphans.every((slot) => !referenced.has(String(slot._id)) && slot.assignedCount === 0 && context.courseCode.get(String(slot.course)) === "CSEN 503" && slot.type === "Tutorial"),
    "An expected orphan is referenced or is not an empty CSEN 503 tutorial."
  );

  const userByStudentId = new Map(context.users.filter((user) => user.studentId).map((user) => [user.studentId, user]));
  const slotById = new Map(context.slots.map((slot) => [String(slot._id), slot]));

  for (const assignment of LEGACY_ASSIGNMENTS) {
    const student = userByStudentId.get(assignment.studentId);
    const schedule = context.schedules.find((item) => sameId(item.student, student?._id));
    const template = context.templates.find((item) => sameId(item._id, schedule?.template));
    check(schedule?.status === "Schedule Assigned", `${assignment.name} is not an assigned source schedule.`);
    check(
      template?.major === assignment.major
        && template?.semester === assignment.semester
        && template?.groupNumber === assignment.groupNumber
        && template?.tutorialNumber === assignment.tutorialNumber,
      `${assignment.name} is not on the source template.`
    );
    const expectedTemplate = findTemplate(legacy, assignment);
    const live = (schedule?.slots ?? []).map((id) => context.describe(slotById.get(String(id)))).sort();
    const wanted = legacy.slots
      .filter((slot) => expectedTemplate.slotKeys.includes(slot.key))
      .map(fixtureSignature)
      .sort();
    check(live.join() === wanted.join(), `${assignment.name} does not match the source template meetings.`);
  }

  for (const student of plan.unscheduled) {
    const user = userByStudentId.get(student.studentId);
    check(!context.schedules.some((schedule) => sameId(schedule.student, user?._id)), `${student.name} has an unexpected schedule.`);
  }

  const advising = {
    "64-12349": "Draft",
    "64-12350": "Ready for Student Review",
    "64-12347": "Draft",
    "64-12351": "Draft",
  };
  for (const [studentId, status] of Object.entries(advising)) {
    const user = userByStudentId.get(studentId);
    const schedule = context.schedules.find((item) => sameId(item.student, user?._id));
    check(schedule?.status === status && schedule.studentType === "advising" && schedule.template == null, `${studentId} advising state changed.`);
  }

  const references = new Map();
  for (const schedule of context.schedules) {
    for (const id of schedule.slots ?? []) references.set(String(id), (references.get(String(id)) ?? 0) + 1);
  }
  for (const slot of context.slots) {
    check(slot.assignedCount === (references.get(String(slot._id)) ?? 0), "Source assignedCount does not match schedule references.");
  }

  const youssef = userByStudentId.get("64-12349");
  check(youssef?.walletBalance === 5000, "Youssef's wallet balance is not the opening credit.");
  check(context.users.every((user) => user.studentId === "64-12349" || (user.walletBalance ?? 0) === 0), "Another wallet balance changed.");

  if (failures.length) {
    const error = new MigrationError(failures.join("\n"), "SOURCE_MISMATCH");
    error.failures = failures;
    throw error;
  }

  return { ok: true, counts };
}

function bump(stage, failAfter) {
  if (failAfter === stage) {
    throw new MigrationError(`Injected failure after ${stage}.`, "INJECTED_FAILURE");
  }
}

async function recount(session) {
  const schedules = await StudentSchedule.find().select("slots").session(session).lean();
  const references = new Map();

  for (const schedule of schedules) {
    for (const id of schedule.slots ?? []) references.set(String(id), (references.get(String(id)) ?? 0) + 1);
  }

  const slots = await Slot.find().select("_id").session(session).lean();

  for (const slot of slots) {
    await Slot.updateOne(
      { _id: slot._id },
      { $set: { assignedCount: references.get(String(slot._id)) ?? 0 } },
      { session }
    );
  }
}

export async function migrateSemester5({ failAfter = null, authorization = {} } = {}) {
  const databaseName = connectedName(authorization, "migration");
  await assertReplicaSet();
  const prior = await mongoose.connection.collection(LOCKS).findOne({ _id: MIGRATION_ID });

  if (prior?.state === "complete") return { databaseName, wrote: false, alreadyMigrated: true };
  if (prior) throw new MigrationError("A semester-5 migration is already running.", "MIGRATION_IN_PROGRESS");

  await validateSourceBaseline({ authorization });

  const session = await mongoose.startSession();
  let alreadyMigrated = false;

  try {
    await session.withTransaction(async () => {
      const locks = mongoose.connection.collection(LOCKS);
      const existing = await locks.findOne({ _id: MIGRATION_ID }, { session });

      if (existing?.state === "complete") {
        alreadyMigrated = true;
        return;
      }

      if (existing) {
        throw new MigrationError("A semester-5 migration is already running.", "MIGRATION_IN_PROGRESS");
      }

      await validateSourceBaseline({ authorization, session });
      await locks.insertOne({ _id: MIGRATION_ID, state: "running", startedAt: new Date() }, { session });
      bump("lock", failAfter);

      const foundation = buildFoundation();
      const legacy = buildLegacyScheduling(foundation);
      const target = buildScheduling(foundation);
      const context = await loadContext(session);
      const codes = new Set(legacy.templates.filter((template) => template.semester === 5).flatMap((template) => template.courseCodes));
      const referenced = new Set();

      for (const template of context.templates) {
        for (const id of template.slots ?? []) referenced.add(String(id));
      }
      for (const schedule of context.schedules) {
        for (const id of schedule.slots ?? []) referenced.add(String(id));
      }

      const expectedOrphans = legacy.slots.filter((slot) => slot.purpose !== "timetable");
      const expectedOrphanSignatures = new Set(expectedOrphans.map(fixtureSignature));
      const orphans = context.slots.filter((slot) => expectedOrphanSignatures.has(context.describe(slot)));
      assert(orphans.length === 2, "The two orphan slots were not found.");
      assert(
        orphans.every((slot) => !referenced.has(String(slot._id)) && slot.assignedCount === 0),
        "An orphan slot is referenced."
      );
      await Slot.deleteMany({ _id: { $in: orphans.map((slot) => slot._id) } }, { session });
      bump("orphans", failAfter);

      const fresh = await Slot.find().session(session).lean();
      const describe = context.describe;
      const semester5Section = (slot) => context.termKey.get(String(slot.term)) === "2026/2027:Winter"
        && codes.has(context.courseCode.get(String(slot.course)))
        && slot.type !== "Lecture";
      const slotPatches = fresh.filter(semester5Section).map((slot) => ({
        _id: slot._id,
        groupNumber: slot.groupNumber,
        maxCapacity: slot.maxCapacity,
      }));

      const move = async (fromGroup, lectureGroup, toGroup) => {
        const rows = fresh.filter((slot) => semester5Section(slot) && slot.lectureGroup === lectureGroup && slot.groupNumber === fromGroup);
        for (const slot of rows) {
          await Slot.updateOne({ _id: slot._id }, { $set: { groupNumber: toGroup } }, { session });
          slot.groupNumber = toGroup;
        }
        return rows.length;
      };

      const movedFive = await move(3, 3, 5);
      const movedThree = await move(2, 2, 3);
      assert(movedFive > 0 && movedThree > 0, "Renumber matched no semester-5 sections.");
      bump("renumber", failAfter);

      await Slot.updateMany(
        { _id: { $in: fresh.filter(semester5Section).map((slot) => slot._id) } },
        { $set: { maxCapacity: SECTION_CAPACITY } },
        { session }
      );
      bump("capacity", failAfter);

      const offeringByCourse = new Map();
      for (const offering of context.offerings) {
        if (context.termKey.get(String(offering.term)) === "2026/2027:Winter") {
          offeringByCourse.set(context.courseCode.get(String(offering.course)), offering);
        }
      }

      const insertedSlots = await Slot.insertMany(NEW_MEETINGS.map((spec) => {
        const offering = offeringByCourse.get(spec.courseCode);
        assert(offering, `Winter offering for ${spec.courseCode} is missing.`);
        return {
          offering: offering._id,
          course: context.courseId.get(spec.courseCode),
          term: context.winter._id,
          type: spec.type,
          groupNumber: spec.groupNumber,
          lectureGroup: spec.lectureGroup,
          day: spec.day,
          startTime: spec.startTime,
          endTime: spec.endTime,
          room: spec.room,
          maxCapacity: SECTION_CAPACITY,
          assignedCount: 0,
        };
      }), { session });
      bump("insert", failAfter);

      const liveSlots = await Slot.find().session(session).lean();
      const bySignature = new Map(liveSlots.map((slot) => [describe(slot), slot]));
      const templatePatches = [];
      const insertedTemplates = [];

      for (const spec of target.templates) {
        const slotIds = spec.timetable.map((row) => {
          const match = bySignature.get(signatureOf({
            termKey: spec.termKey,
            courseCode: row.courseCode,
            type: row.type,
            groupNumber: row.groupNumber,
            lectureGroup: row.lectureGroup,
            day: row.day,
            startTime: row.startTime,
            endTime: row.endTime,
            room: row.room,
            maxCapacity: row.type === "Lecture" ? 120 : (spec.semester === 5 ? SECTION_CAPACITY : 25),
          }));
          assert(match, `No stored meeting for ${spec.key} ${row.courseCode} ${row.type} ${row.groupNumber}.`);
          return match._id;
        });
        const current = context.templates.find((template) => template.major === spec.major
          && template.semester === spec.semester
          && template.groupNumber === spec.groupNumber
          && (spec.semester === 1 ? template.tutorialNumber === spec.tutorialNumber : template.tutorialNumber === (spec.tutorialNumber === 2 || spec.tutorialNumber === 4 || spec.tutorialNumber === 6
            ? null
            : spec.tutorialNumber === 3 ? 2 : spec.tutorialNumber === 5 ? 3 : spec.tutorialNumber)));

        if (spec.semester === 1) {
          assert(current, "The semester-1 template is missing.");
          continue;
        }

        const sourceTutorial = { 1: 1, 3: 2, 5: 3 }[spec.tutorialNumber] ?? null;
        const existing = sourceTutorial == null
          ? null
          : context.templates.find((template) => template.major === spec.major
            && template.semester === spec.semester
            && template.groupNumber === spec.groupNumber
            && template.tutorialNumber === sourceTutorial);

        if (existing) {
          templatePatches.push({ _id: existing._id, tutorialNumber: existing.tutorialNumber, slots: existing.slots });
          await ScheduleTemplate.updateOne(
            { _id: existing._id },
            { $set: { tutorialNumber: spec.tutorialNumber, slots: slotIds, published: true } },
            { session }
          );
        } else {
          const created = await ScheduleTemplate.create([{
            term: context.winter._id,
            major: spec.major,
            semester: spec.semester,
            groupNumber: spec.groupNumber,
            tutorialNumber: spec.tutorialNumber,
            slots: slotIds,
            published: true,
          }], { session });
          insertedTemplates.push(created[0]);
        }
      }

      assert(insertedTemplates.length === 5, `Expected 5 new templates, created ${insertedTemplates.length}.`);
      assert(SUBGROUP_TEMPLATES.length === 10, "Template catalogue drifted.");

      const schedulePatches = [];
      const users = await User.find({ studentId: { $in: ["64-12358", "64-12359"] } }).select("studentId").session(session).lean();
      const templatesNow = await ScheduleTemplate.find().session(session).lean();

      for (const studentId of ["64-12358", "64-12359"]) {
        const user = users.find((item) => item.studentId === studentId);
        const schedule = context.schedules.find((item) => sameId(item.student, user._id));
        const assignment = target.templates.find((template) => (
          studentId === "64-12358"
            ? template.major === "CS" && template.groupNumber === 1 && template.tutorialNumber === 2
            : template.major === "CS" && template.groupNumber === 2 && template.tutorialNumber === 4
        ));
        const stored = templatesNow.find((template) => template.major === assignment.major
          && template.semester === assignment.semester
          && template.groupNumber === assignment.groupNumber
          && template.tutorialNumber === assignment.tutorialNumber);
        schedulePatches.push({ _id: schedule._id, template: schedule.template, slots: schedule.slots });
        await StudentSchedule.updateOne(
          { _id: schedule._id },
          { $set: { template: stored._id, slots: stored.slots } },
          { session }
        );
      }
      bump("students", failAfter);

      await recount(session);
      bump("recount", failAfter);

      await mongoose.connection.collection(JOURNALS).insertOne({
        _id: MIGRATION_ID,
        orphans,
        slotPatches,
        templatePatches,
        schedulePatches,
        insertedSlotIds: insertedSlots.map((slot) => slot._id),
        insertedTemplateIds: insertedTemplates.map((template) => template._id),
      }, { session });

      await locks.updateOne(
        { _id: MIGRATION_ID },
        { $set: { state: "complete", finishedAt: new Date() } },
        { session }
      );
    });
  } finally {
    await session.endSession();
  }

  if (alreadyMigrated) {
    return { databaseName, wrote: false, alreadyMigrated: true };
  }

  const [slots, templates, schedules] = await Promise.all([
    Slot.countDocuments(),
    ScheduleTemplate.countDocuments(),
    StudentSchedule.countDocuments(),
  ]);

  return { databaseName, wrote: true, alreadyMigrated: false, counts: { slots, templates, schedules } };
}

export async function rollbackSemester5({ authorization = {} } = {}) {
  const databaseName = connectedName(authorization, "rollback");
  await assertReplicaSet();
  const session = await mongoose.startSession();

  try {
    await session.withTransaction(async () => {
      const locks = mongoose.connection.collection(LOCKS);
      const lock = await locks.findOne({ _id: MIGRATION_ID }, { session });
      const journal = await mongoose.connection.collection(JOURNALS).findOne({ _id: MIGRATION_ID }, { session });

      if (!lock || lock.state !== "complete" || !journal) {
        throw new MigrationError("There is no completed semester-5 migration to roll back.", "NOTHING_TO_ROLL_BACK");
      }

      await locks.updateOne({ _id: MIGRATION_ID }, { $set: { state: "rolling-back" } }, { session });
      await ScheduleTemplate.deleteMany({ _id: { $in: journal.insertedTemplateIds } }, { session });
      await Slot.deleteMany({ _id: { $in: journal.insertedSlotIds } }, { session });

      const backToTwo = journal.slotPatches.filter((patch) => patch.groupNumber === 2);
      const backToThree = journal.slotPatches.filter((patch) => patch.groupNumber === 3);

      for (const patch of backToTwo) {
        await Slot.updateOne(
          { _id: patch._id },
          { $set: { groupNumber: patch.groupNumber, maxCapacity: patch.maxCapacity } },
          { session }
        );
      }
      for (const patch of backToThree) {
        await Slot.updateOne(
          { _id: patch._id },
          { $set: { groupNumber: patch.groupNumber, maxCapacity: patch.maxCapacity } },
          { session }
        );
      }
      for (const patch of journal.slotPatches) {
        if (patch.groupNumber === 2 || patch.groupNumber === 3) continue;
        await Slot.updateOne(
          { _id: patch._id },
          { $set: { groupNumber: patch.groupNumber, maxCapacity: patch.maxCapacity } },
          { session }
        );
      }

      if (journal.orphans.length) {
        await Slot.insertMany(journal.orphans, { session });
      }

      for (const patch of journal.templatePatches) {
        await ScheduleTemplate.updateOne(
          { _id: patch._id },
          { $set: { tutorialNumber: patch.tutorialNumber, slots: patch.slots } },
          { session }
        );
      }
      for (const patch of journal.schedulePatches) {
        await StudentSchedule.updateOne(
          { _id: patch._id },
          { $set: { template: patch.template, slots: patch.slots } },
          { session }
        );
      }

      await recount(session);
      await mongoose.connection.collection(JOURNALS).deleteOne({ _id: MIGRATION_ID }, { session });
      await locks.deleteOne({ _id: MIGRATION_ID }, { session });
    });
  } finally {
    await session.endSession();
  }

  return { databaseName, rolledBack: true };
}
