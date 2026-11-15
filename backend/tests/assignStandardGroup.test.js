import { after, before, describe, test } from "node:test";
import assert from "node:assert/strict";
import express from "express";
import mongoose from "mongoose";
import { MongoMemoryServer } from "mongodb-memory-server";

import User from "../models/User.js";
import Course from "../models/Course.js";
import AcademicTerm from "../models/AcademicTerm.js";
import CourseOffering from "../models/CourseOffering.js";
import Slot from "../models/Slot.js";
import ScheduleTemplate from "../models/ScheduleTemplate.js";
import StudentSchedule from "../models/StudentSchedule.js";
import Notification from "../models/Notification.js";
import assignStandardGroupRoutes from "../routes/assignStandardGroupRoutes.js";
import scheduleRoutes from "../routes/scheduleRoutes.js";
import registeredCoursesRoutes from "../routes/registeredCoursesRoutes.js";
import eligibleSwapGroupsRoutes from "../routes/eligibleSwapGroupsRoutes.js";
import courseSlotRoutes from "../routes/courseSlotRoutes.js";
import {
  assignStandardGroup,
  changeSlotCounts,
  distinctCourseIds,
  slotIdDifference,
} from "../services/assignStandardGroupService.js";

const DAY = 24 * 60 * 60 * 1000;
const PROCESSED_AT = new Date("2026-09-21T08:00:00.000Z");

test("course ids from a template are distinct and slot differences ignore shared ids", () => {
  const slots = [
    { course: { _id: "csen" } },
    { course: { _id: "csen" } },
    { course: { _id: "math" } },
  ];

  assert.deepEqual(distinctCourseIds(slots), ["csen", "math"]);
  assert.deepEqual(slotIdDifference(["a", "b", "c"], ["b"]), ["a", "c"]);
  assert.deepEqual(slotIdDifference(["b"], ["a", "b", "c"]), []);
});

describe("assign standard schedule group", { concurrency: false }, () => {
  let mongo;
  let server;
  let baseUrl;
  let fixtures;

  function buildApp() {
    const app = express();
    app.use(express.json());
    app.use("/api/schedules", scheduleRoutes);
    app.use("/api/schedules", assignStandardGroupRoutes);
    app.use("/api/me/registered-courses", registeredCoursesRoutes);
    app.use("/api/me/eligible-swap-groups", eligibleSwapGroupsRoutes);
    app.use("/api/registered-courses", courseSlotRoutes);
    return app;
  }

  async function request(method, path, { asEmail, body } = {}) {
    process.env.DEV_USER_EMAIL = asEmail ?? "";
    const response = await fetch(`${baseUrl}${path}`, {
      method,
      headers: body === undefined ? undefined : { "Content-Type": "application/json" },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    const text = await response.text();

    return { status: response.status, body: text ? JSON.parse(text) : null };
  }

  function groupPath(studentId) {
    return `/api/schedules/students/${studentId}/standard-group`;
  }

  async function slotCounts(slots) {
    const docs = await Slot.find({ _id: { $in: slots.map((slot) => slot._id) } })
      .select("assignedCount")
      .lean();
    return Object.fromEntries(docs.map((slot) => [String(slot._id), slot.assignedCount]));
  }

  before(async () => {
    mongo = await MongoMemoryServer.create();
    await mongoose.connect(mongo.getUri());
    fixtures = await createFixtures();
    server = buildApp().listen(0);
    await new Promise((resolve) => server.once("listening", resolve));
    baseUrl = `http://127.0.0.1:${server.address().port}`;
  });

  after(async () => {
    delete process.env.DEV_USER_EMAIL;
    server?.close();
    await mongoose.disconnect();
    await mongo?.stop();
  });

  test("a coordinator sees an unassigned student and only matching published groups", async () => {
    const { status, body } = await request("GET", groupPath(fixtures.students.ziad.studentId), {
      asEmail: fixtures.coordinator.email,
    });

    assert.equal(status, 200);
    assert.equal(body.student.fullName, "Ziad Fathy");
    assert.equal(body.student.major, "CS");
    assert.equal(body.student.currentSemester, 5);
    assert.equal(body.term.label, "Winter 2026/2027");
    assert.equal(body.currentGroup, null);

    const ids = body.groups.map((group) => group.templateId);
    assert.equal(ids.includes(String(fixtures.templates.group1._id)), true);
    assert.equal(ids.includes(String(fixtures.templates.group2._id)), true);
    assert.equal(ids.includes(String(fixtures.templates.alternate._id)), true);
    assert.equal(ids.includes(String(fixtures.templates.full._id)), true);
    assert.equal(ids.includes(String(fixtures.templates.unpublished._id)), false);
    assert.equal(ids.includes(String(fixtures.templates.hiddenOffering._id)), false);
    assert.equal(ids.includes(String(fixtures.templates.otherMajor._id)), false);
    assert.equal(ids.includes(String(fixtures.templates.otherSemester._id)), false);
    assert.equal(ids.includes(String(fixtures.templates.otherTerm._id)), false);

    const group1 = body.groups.find((group) => group.groupNumber === 1);
    assert.deepEqual(group1.courseCodes, ["CSEN 501", "MATH 501"]);
    assert.equal(group1.slotCount, 3);
    assert.deepEqual(
      ids,
      [...ids].sort((left, right) => {
        const leftGroup = body.groups.find((group) => group.templateId === left);
        const rightGroup = body.groups.find((group) => group.templateId === right);
        return leftGroup.groupNumber - rightGroup.groupNumber;
      })
    );
  });

  test("an assigned student is shown with their current group", async () => {
    const { status, body } = await request("GET", groupPath(fixtures.students.hana.studentId), {
      asEmail: fixtures.coordinator.email,
    });

    assert.equal(status, 200);
    assert.equal(body.currentGroup.templateId, String(fixtures.templates.group1._id));
    assert.equal(body.currentGroup.groupNumber, 1);
  });

  test("the coordinator assigns an unassigned normal student from the published template", async () => {
    const ziad = fixtures.students.ziad;
    const userBefore = await User.findById(ziad._id).lean();
    const templateBefore = await ScheduleTemplate.findById(fixtures.templates.group1._id).lean();
    const countsBefore = await slotCounts(fixtures.slots.group1);
    const { status, body } = await request("PUT", groupPath(ziad.studentId), {
      asEmail: fixtures.coordinator.email,
      body: { templateId: String(fixtures.templates.group1._id) },
    });

    assert.equal(status, 200);
    assert.equal(body.studentId, ziad.studentId);
    assert.equal(body.status, "Schedule Assigned");
    assert.equal(body.templateId, String(fixtures.templates.group1._id));
    assert.equal(body.groupNumber, 1);
    assert.deepEqual(body.courseCodes, ["CSEN 501", "MATH 501"]);
    assert.deepEqual(
      body.slotIds,
      fixtures.slots.group1.map((slot) => String(slot._id))
    );
    assert.ok(Math.abs(Date.parse(body.processedAt) - Date.now()) < 5000);

    const schedule = await StudentSchedule.findOne({ student: ziad._id, term: fixtures.term._id }).lean();
    assert.equal(schedule.studentType, "normal");
    assert.equal(String(schedule.template), String(fixtures.templates.group1._id));
    assert.equal(schedule.status, "Schedule Assigned");
    assert.equal(schedule.version, 1);
    assert.equal(schedule.blockingStep, null);
    assert.equal(String(schedule.processedBy), String(fixtures.coordinator._id));
    assert.deepEqual(
      schedule.slots.map(String),
      fixtures.slots.group1.map((slot) => String(slot._id))
    );
    assert.equal(schedule.courses.length, 2);
    const notification = await Notification.findOne({ recipient: ziad._id }).lean();
    assert.equal(notification.type, "scheduleProcessed");
    assert.deepEqual(
      new Set(schedule.courses.map(String)),
      new Set([String(fixtures.courses.csen._id), String(fixtures.courses.math._id)])
    );

    const countsAfter = await slotCounts(fixtures.slots.group1);
    for (const slot of fixtures.slots.group1) {
      assert.equal(countsAfter[String(slot._id)], countsBefore[String(slot._id)] + 1);
    }

    const userAfter = await User.findById(ziad._id).lean();
    assert.equal(userAfter.studyGroup, "5th semester");
    assert.deepEqual(userAfter, userBefore);

    const templateAfter = await ScheduleTemplate.findById(fixtures.templates.group1._id).lean();
    assert.equal(templateAfter.assignedCount, undefined);
    assert.deepEqual(templateAfter.slots.map(String), templateBefore.slots.map(String));
  });

  test("assigning the student's current group changes nothing", async () => {
    const student = fixtures.students.same;
    const scheduleBefore = await StudentSchedule.findOne({ student: student._id }).lean();
    const countsBefore = await slotCounts(fixtures.slots.group1);
    let wrote = false;
    const unchanged = await assignStandardGroup({
      studentId: student.studentId,
      templateId: String(fixtures.templates.group1._id),
      coordinatorId: fixtures.coordinator._id,
      writeSchedule: async () => {
        wrote = true;
        throw new Error("same-group assignment must not write");
      },
    });

    assert.equal(wrote, false);
    assert.equal(unchanged.groupNumber, 1);
    assert.equal(unchanged.processedAt, PROCESSED_AT.toISOString());

    const { status, body } = await request("PUT", groupPath(student.studentId), {
      asEmail: fixtures.coordinator.email,
      body: { templateId: String(fixtures.templates.group1._id) },
    });
    const scheduleAfter = await StudentSchedule.findOne({ student: student._id }).lean();
    const countsAfter = await slotCounts(fixtures.slots.group1);

    assert.equal(status, 200);
    assert.equal(body.templateId, String(fixtures.templates.group1._id));
    assert.equal(body.processedAt, PROCESSED_AT.toISOString());
    assert.deepEqual(scheduleAfter, scheduleBefore);
    assert.deepEqual(countsAfter, countsBefore);
  });

  test("reassignment replaces the group and moves counts off the old slots", async () => {
    const hana = fixtures.students.hana;
    const oldSlots = fixtures.slots.group1;
    const newSlots = fixtures.slots.group2;
    const oldBefore = await slotCounts(oldSlots);
    const newBefore = await slotCounts(newSlots);
    const { status, body } = await request("PUT", groupPath(hana.studentId), {
      asEmail: fixtures.coordinator.email,
      body: { templateId: String(fixtures.templates.group2._id) },
    });

    assert.equal(status, 200);
    assert.equal(body.groupNumber, 2);
    assert.deepEqual(body.courseCodes, ["CSEN 901"]);
    assert.deepEqual(body.slotIds, newSlots.map((slot) => String(slot._id)));

    const schedule = await StudentSchedule.findOne({ student: hana._id, term: fixtures.term._id }).lean();
    assert.equal(String(schedule.template), String(fixtures.templates.group2._id));
    assert.equal(schedule.status, "Schedule Assigned");
    assert.equal(schedule.version, 1);
    assert.deepEqual(schedule.slots.map(String), newSlots.map((slot) => String(slot._id)));
    assert.deepEqual(schedule.courses.map(String), [String(fixtures.courses.extra._id)]);
    assert.equal(String(schedule.processedBy), String(fixtures.coordinator._id));
    assert.ok(schedule.processedAt > PROCESSED_AT);
    assert.equal(
      oldSlots.some((slot) => schedule.slots.map(String).includes(String(slot._id))),
      false
    );

    const oldAfter = await slotCounts(oldSlots);
    const newAfter = await slotCounts(newSlots);
    for (const slot of oldSlots) {
      assert.equal(oldAfter[String(slot._id)], oldBefore[String(slot._id)] - 1);
    }
    for (const slot of newSlots) {
      assert.equal(newAfter[String(slot._id)], newBefore[String(slot._id)] + 1);
    }

    const user = await User.findById(hana._id).lean();
    assert.equal(user.studyGroup, "5th semester");
  });

  test("a full shared slot does not block a move that keeps the student in it", async () => {
    const student = fixtures.students.shared;
    const kept = fixtures.slots.sharedKept;
    const released = fixtures.slots.sharedOld;
    const claimed = fixtures.slots.sharedNew;
    const before = await slotCounts([kept, released, claimed]);
    const { status, body } = await request("PUT", groupPath(student.studentId), {
      asEmail: fixtures.coordinator.email,
      body: { templateId: String(fixtures.templates.sharedDest._id) },
    });

    assert.equal(status, 200);
    assert.deepEqual(body.slotIds, [String(kept._id), String(claimed._id)]);

    const schedule = await StudentSchedule.findOne({ student: student._id }).lean();
    assert.deepEqual(schedule.slots.map(String), [String(kept._id), String(claimed._id)]);
    const after = await slotCounts([kept, released, claimed]);
    assert.equal(after[String(kept._id)], before[String(kept._id)]);
    assert.equal(after[String(released._id)], before[String(released._id)] - 1);
    assert.equal(after[String(claimed._id)], before[String(claimed._id)] + 1);
  });

  test("a full new slot rejects the assignment without writes", async () => {
    const student = fixtures.students.full;
    const beforeCount = (await slotCounts([fixtures.slots.full]))[String(fixtures.slots.full._id)];
    const { status, body } = await request("PUT", groupPath(student.studentId), {
      asEmail: fixtures.coordinator.email,
      body: { templateId: String(fixtures.templates.full._id) },
    });
    const schedule = await StudentSchedule.findOne({ student: student._id });

    assert.equal(status, 409);
    assert.equal(body.code, "GROUP_FULL");
    assert.equal(schedule, null);
    assert.equal((await slotCounts([fixtures.slots.full]))[String(fixtures.slots.full._id)], beforeCount);
  });

  test("unpublished, wrong term, wrong major, wrong semester and unpublished offerings are rejected", async () => {
    const student = fixtures.students.clean;
    const cases = [
      [fixtures.templates.unpublished, "TEMPLATE_UNPUBLISHED"],
      [fixtures.templates.otherTerm, "TEMPLATE_WRONG_TERM"],
      [fixtures.templates.otherMajor, "TEMPLATE_MISMATCH"],
      [fixtures.templates.otherSemester, "TEMPLATE_MISMATCH"],
      [fixtures.templates.hiddenOffering, "OFFERING_UNPUBLISHED"],
    ];

    for (const [template, code] of cases) {
      const countsBefore = await slotCounts(template.slots.map((id) => ({ _id: id })));
      const { status, body } = await request("PUT", groupPath(student.studentId), {
        asEmail: fixtures.coordinator.email,
        body: { templateId: String(template._id) },
      });

      assert.equal(status, 409, code);
      assert.equal(body.code, code);
      assert.equal(await StudentSchedule.findOne({ student: student._id }), null);
      assert.deepEqual(
        await slotCounts(template.slots.map((id) => ({ _id: id }))),
        countsBefore
      );
    }
  });

  test("a swap status blocks reassignment without writes", async () => {
    const student = fixtures.students.swap;
    const before = await StudentSchedule.findOne({ student: student._id }).lean();
    const countsBefore = await slotCounts(fixtures.slots.swap);
    const { status, body } = await request("PUT", groupPath(student.studentId), {
      asEmail: fixtures.coordinator.email,
      body: { templateId: String(fixtures.templates.group2._id) },
    });
    const after = await StudentSchedule.findOne({ student: student._id }).lean();

    assert.equal(status, 409);
    assert.equal(body.code, "SCHEDULE_NOT_REASSIGNABLE");
    assert.equal(after.status, "Swap Request Open");
    assert.deepEqual(after, before);
    assert.deepEqual(await slotCounts(fixtures.slots.swap), countsBefore);
  });

  test("advising students, unknown students and bad ids are rejected", async () => {
    const advising = await request("PUT", groupPath(fixtures.students.advising.studentId), {
      asEmail: fixtures.coordinator.email,
      body: { templateId: String(fixtures.templates.group1._id) },
    });
    assert.equal(advising.status, 403);
    assert.equal(advising.body.code, "NOT_NORMAL_STUDENT");

    const missing = await request("GET", groupPath("64-99999"), {
      asEmail: fixtures.coordinator.email,
    });
    assert.equal(missing.status, 404);
    assert.equal(missing.body.code, "STUDENT_NOT_FOUND");

    const badStudent = await request("PUT", groupPath("student"), {
      asEmail: fixtures.coordinator.email,
      body: { templateId: String(fixtures.templates.group1._id) },
    });
    assert.equal(badStudent.status, 400);
    assert.equal(badStudent.body.code, "INVALID_STUDENT_ID");

    const badTemplate = await request("PUT", groupPath(fixtures.students.clean.studentId), {
      asEmail: fixtures.coordinator.email,
      body: { templateId: "not-a-template" },
    });
    assert.equal(badTemplate.status, 400);
    assert.equal(badTemplate.body.code, "INVALID_TEMPLATE_ID");

    const unknownTemplate = await request("PUT", groupPath(fixtures.students.clean.studentId), {
      asEmail: fixtures.coordinator.email,
      body: { templateId: String(new mongoose.Types.ObjectId()) },
    });
    assert.equal(unknownTemplate.status, 404);
    assert.equal(unknownTemplate.body.code, "TEMPLATE_NOT_FOUND");
  });

  test("students, advisors, administrators and signed-out users cannot assign a group", async () => {
    const path = groupPath(fixtures.students.ziad.studentId);
    const callers = [
      fixtures.students.ziad.email,
      fixtures.students.advising.email,
      fixtures.advisor.email,
      fixtures.administrator.email,
    ];

    for (const email of callers) {
      const { status, body } = await request("PUT", path, {
        asEmail: email,
        body: { templateId: String(fixtures.templates.group2._id) },
      });
      assert.equal(status, 403);
      assert.equal(body.code, "FORBIDDEN");
    }

    const signedOut = await request("GET", path, { asEmail: "" });
    assert.equal(signedOut.status, 401);
    assert.equal(signedOut.body.code, "UNAUTHENTICATED");
  });

  test("a failed claim or release puts every count back", async () => {
    const open = await makeSlot({
      offering: fixtures.offerings.csen,
      course: fixtures.courses.csen,
      term: fixtures.term,
      type: "Lab",
      groupNumber: 31,
      assignedCount: 0,
      maxCapacity: 5,
    });
    const full = await makeSlot({
      offering: fixtures.offerings.math,
      course: fixtures.courses.math,
      term: fixtures.term,
      type: "Lab",
      groupNumber: 31,
      assignedCount: 1,
      maxCapacity: 1,
    });

    await assert.rejects(
      () => changeSlotCounts([open._id, full._id], []),
      (error) => error.code === "GROUP_FULL"
    );
    assert.equal((await Slot.findById(open._id)).assignedCount, 0);
    assert.equal((await Slot.findById(full._id)).assignedCount, 1);

    const empty = await makeSlot({
      offering: fixtures.offerings.extra,
      course: fixtures.courses.extra,
      term: fixtures.term,
      type: "Tutorial",
      groupNumber: 32,
      assignedCount: 0,
      maxCapacity: 5,
    });

    await assert.rejects(
      () => changeSlotCounts([open._id], [empty._id]),
      (error) => error.code === "COUNT_RELEASE_FAILED"
    );
    assert.equal((await Slot.findById(open._id)).assignedCount, 0);
    assert.equal((await Slot.findById(empty._id)).assignedCount, 0);
  });

  test("a failed schedule write rolls initial assignment and reassignment counts back", async () => {
    const fresh = fixtures.students.rollback;
    const destination = fixtures.slots.rollback;
    const before = await slotCounts(destination);

    await assert.rejects(
      () =>
        assignStandardGroup({
          studentId: fresh.studentId,
          templateId: String(fixtures.templates.rollback._id),
          coordinatorId: fixtures.coordinator._id,
          writeSchedule: async () => {
            const counts = await slotCounts(destination);
            assert.equal(counts[String(destination[0]._id)], before[String(destination[0]._id)] + 1);
            throw new Error("forced schedule failure");
          },
        }),
      /forced schedule failure/
    );

    assert.equal(await StudentSchedule.findOne({ student: fresh._id }), null);
    assert.deepEqual(await slotCounts(destination), before);

    const moving = fixtures.students.rollbackMove;
    const source = fixtures.slots.rollbackSource;
    const target = fixtures.slots.rollbackTarget;
    const sourceBefore = await slotCounts(source);
    const targetBefore = await slotCounts(target);
    const scheduleBefore = await StudentSchedule.findOne({ student: moving._id }).lean();

    await assert.rejects(
      () =>
        assignStandardGroup({
          studentId: moving.studentId,
          templateId: String(fixtures.templates.rollbackTarget._id),
          coordinatorId: fixtures.coordinator._id,
          writeSchedule: async () => {
            const released = await slotCounts(source);
            const claimed = await slotCounts(target);
            assert.equal(released[String(source[0]._id)], sourceBefore[String(source[0]._id)] - 1);
            assert.equal(claimed[String(target[0]._id)], targetBefore[String(target[0]._id)] + 1);
            throw new Error("forced reassignment failure");
          },
        }),
      /forced reassignment failure/
    );

    const scheduleAfter = await StudentSchedule.findOne({ student: moving._id }).lean();
    assert.deepEqual(scheduleAfter.slots.map(String), scheduleBefore.slots.map(String));
    assert.deepEqual(scheduleAfter.courses.map(String), scheduleBefore.courses.map(String));
    assert.equal(String(scheduleAfter.template), String(scheduleBefore.template));
    assert.deepEqual(await slotCounts(source), sourceBefore);
    assert.deepEqual(await slotCounts(target), targetBefore);
  });

  test("assignment and reassignment are readable by requirements 31, 32, 33 and 34", async () => {
    const student = fixtures.students.integration;
    const group1Before = await slotCounts(fixtures.slots.group1);
    const alternateBefore = await slotCounts(fixtures.slots.alternate);
    const assigned = await request("PUT", groupPath(student.studentId), {
      asEmail: fixtures.coordinator.email,
      body: { templateId: String(fixtures.templates.group1._id) },
    });

    assert.equal(assigned.status, 200);

    // The term starts: schedules are now readable, and manual assignment is closed
    await startTerm(true);
    process.env.DEV_USER_EMAIL = student.email;
    const schedule = await request("GET", "/api/schedules/me", { asEmail: student.email });
    const courses = await request("GET", "/api/me/registered-courses", { asEmail: student.email });
    const csen = courses.body.courses.find((course) => course.code === "CSEN 501");
    const slots = await request("GET", `/api/registered-courses/${csen.id}/slots`, {
      asEmail: student.email,
    });
    const swaps = await request("GET", "/api/me/eligible-swap-groups", { asEmail: student.email });

    assert.equal(schedule.status, 200);
    assert.equal(schedule.body.groupNumber, 1);
    assert.equal(schedule.body.status, "Schedule Assigned");
    assert.deepEqual(
      schedule.body.meetings.map((meeting) => meeting.id),
      fixtures.slots.group1.map((slot) => String(slot._id))
    );
    assert.deepEqual(
      courses.body.courses.map((course) => course.code),
      ["CSEN 501", "MATH 501"]
    );
    assert.equal(courses.body.totalCreditHours, 11);
    assert.equal(slots.status, 200);
    assert.equal(slots.body.components.Lecture.slots.length, 1);
    assert.equal(slots.body.components.Tutorial.slots.length, 1);
    assert.equal(slots.body.components.Lab.slots.length, 0);
    assert.equal(swaps.status, 200);
    assert.equal(swaps.body.currentGroup.groupNumber, 1);
    assert.deepEqual(
      swaps.body.groups.map((group) => group.groupNumber),
      [6, 10]
    );

    const group1AfterAssign = await slotCounts(fixtures.slots.group1);
    for (const slot of fixtures.slots.group1) {
      assert.equal(group1AfterAssign[String(slot._id)], group1Before[String(slot._id)] + 1);
    }

    // Back before the term start for the reassignment, then started again to read it
    await startTerm(false);
    const moved = await request("PUT", groupPath(student.studentId), {
      asEmail: fixtures.coordinator.email,
      body: { templateId: String(fixtures.templates.alternate._id) },
    });
    assert.equal(moved.status, 200);
    assert.equal(moved.body.groupNumber, 10);
    await startTerm(true);

    const scheduleAfter = await request("GET", "/api/schedules/me", { asEmail: student.email });
    const coursesAfter = await request("GET", "/api/me/registered-courses", {
      asEmail: student.email,
    });
    const swapsAfter = await request("GET", "/api/me/eligible-swap-groups", {
      asEmail: student.email,
    });
    const math = coursesAfter.body.courses.find((course) => course.code === "MATH 501");
    const mathSlots = await request("GET", `/api/registered-courses/${math.id}/slots`, {
      asEmail: student.email,
    });
    const oldCourse = await request(
      "GET",
      `/api/registered-courses/${fixtures.courses.csen._id}/slots`,
      { asEmail: student.email }
    );

    assert.equal(scheduleAfter.body.groupNumber, 10);
    assert.deepEqual(
      scheduleAfter.body.meetings.map((meeting) => meeting.id),
      fixtures.slots.alternate.map((slot) => String(slot._id))
    );
    assert.deepEqual(
      coursesAfter.body.courses.map((course) => course.code),
      ["CSEN 501", "MATH 501"]
    );
    assert.equal(mathSlots.body.components.Lecture.slots[0].id, String(fixtures.slots.alternate[1]._id));
    assert.equal(oldCourse.status, 200);
    assert.equal(oldCourse.body.components.Lecture.slots[0].id, String(fixtures.slots.alternate[0]._id));
    assert.equal(oldCourse.body.components.Tutorial.slots.length, 0);
    assert.equal(swapsAfter.body.currentGroup.templateId, String(fixtures.templates.alternate._id));
    assert.deepEqual(
      swapsAfter.body.groups.map((group) => group.groupNumber),
      [1, 6]
    );
    assert.deepEqual(await slotCounts(fixtures.slots.group1), group1Before);
    const alternateAfter = await slotCounts(fixtures.slots.alternate);
    for (const slot of fixtures.slots.alternate) {
      assert.equal(alternateAfter[String(slot._id)], alternateBefore[String(slot._id)] + 1);
    }
  });

  test("the coordinator can pick the term to assign in", async () => {
    await startTerm(false);
    const student = fixtures.students.clean;
    const asCoordinator = { asEmail: fixtures.coordinator.email };
    const termId = String(fixtures.term._id);

    // Choosing the (upcoming) fixture term works and is still open
    const chosen = await request("GET", `${groupPath(student.studentId)}?term=${termId}`, asCoordinator);
    assert.equal(chosen.status, 200);
    assert.equal(chosen.body.term.label, "Winter 2026/2027");
    assert.equal(chosen.body.assignmentWindow.open, true);

    // Choosing a term that already ended: deadline passed
    const past = await AcademicTerm.findOne({ academicYear: "2025/2026" }).lean();
    const closed = await request("PUT", groupPath(student.studentId), {
      ...asCoordinator,
      body: { templateId: String(fixtures.templates.group1._id), termId: String(past._id) },
    });
    assert.equal(closed.status, 409);
    assert.equal(closed.body.code, "ASSIGNMENT_DEADLINE_PASSED");

    // A made-up term and a malformed id
    const missing = await request("GET", `${groupPath(student.studentId)}?term=${new mongoose.Types.ObjectId()}`, asCoordinator);
    assert.equal(missing.status, 404);
    assert.equal(missing.body.code, "TERM_NOT_FOUND");
    const malformed = await request("GET", `${groupPath(student.studentId)}?term=abc`, asCoordinator);
    assert.equal(malformed.status, 400);
  });

  test("once the term has started, manual assignment is closed and the page says so", async () => {
    await startTerm(true);
    const student = fixtures.students.clean;

    const lookup = await request("GET", groupPath(student.studentId), { asEmail: fixtures.coordinator.email });
    assert.equal(lookup.status, 200);
    assert.equal(lookup.body.assignmentWindow.open, false);

    const closed = await request("PUT", groupPath(student.studentId), {
      asEmail: fixtures.coordinator.email,
      body: { templateId: String(fixtures.templates.rollbackTarget._id) },
    });
    assert.equal(closed.status, 409);
    assert.equal(closed.body.code, "ASSIGNMENT_DEADLINE_PASSED");
    assert.equal(await StudentSchedule.findOne({ student: student._id }), null);

    await startTerm(false);
    const open = await request("GET", groupPath(student.studentId), { asEmail: fixtures.coordinator.email });
    assert.equal(open.body.assignmentWindow.open, true);
  });
});

// Moves the fixture term's start into the past (started) or the future (upcoming)
async function startTerm(started) {
  await AcademicTerm.updateOne(
    { academicYear: "2026/2027", season: "Winter" },
    { termStart: new Date(Date.now() + (started ? -10 : 10) * DAY) }
  );
}

async function createFixtures() {
  const now = new Date();
  const term = await AcademicTerm.create({
    academicYear: "2026/2027",
    season: "Winter",
    // Manual assignment closes when the term starts, so the term is still upcoming.
    // The test that reads schedules starts it (see startTerm) and puts it back.
    termStart: new Date(now.getTime() + 10 * DAY),
    termEnd: new Date(now.getTime() + 130 * DAY),
    teachingStart: new Date(now.getTime() + 15 * DAY),
    teachingEnd: new Date(now.getTime() + 110 * DAY),
    advisingDeadline: new Date(now.getTime() + 25 * DAY),
    swapDeadline: new Date(now.getTime() + 30 * DAY),
  });
  const pastTerm = await AcademicTerm.create({
    academicYear: "2025/2026",
    season: "Spring",
    termStart: new Date(now.getTime() - 250 * DAY),
    termEnd: new Date(now.getTime() - 100 * DAY),
    teachingStart: new Date(now.getTime() - 240 * DAY),
    teachingEnd: new Date(now.getTime() - 110 * DAY),
    advisingDeadline: new Date(now.getTime() - 230 * DAY),
    swapDeadline: new Date(now.getTime() - 225 * DAY),
  });

  const [csen, math, extra, hiddenCourse] = await Course.create([
    { code: "CSEN 501", name: "Data Base I", creditHours: 6 },
    { code: "MATH 501", name: "Mathematics V", creditHours: 5 },
    { code: "CSEN 901", name: "Extra Topic", creditHours: 4 },
    { code: "CSEN 700", name: "Unpublished Offering", creditHours: 3 },
  ]);
  const courses = { csen, math, extra };

  async function offering(course, termDoc, published = true) {
    return CourseOffering.create({
      course: course._id,
      term: termDoc._id,
      published,
    });
  }

  const offerings = {
    csen: await offering(csen, term),
    math: await offering(math, term),
    extra: await offering(extra, term),
    hidden: await offering(hiddenCourse, term, false),
    past: await offering(csen, pastTerm),
  };

  const group1 = [
    await makeSlot({ offering: offerings.csen, course: csen, term, type: "Lecture", groupNumber: 1, assignedCount: 2 }),
    await makeSlot({ offering: offerings.csen, course: csen, term, type: "Tutorial", groupNumber: 1, day: "Sunday", assignedCount: 2 }),
    await makeSlot({ offering: offerings.math, course: math, term, type: "Lecture", groupNumber: 1, day: "Monday", assignedCount: 2 }),
  ];
  const group2 = [
    await makeSlot({ offering: offerings.extra, course: extra, term, type: "Lecture", groupNumber: 2, day: "Tuesday", assignedCount: 0 }),
  ];
  const alternate = [
    await makeSlot({ offering: offerings.csen, course: csen, term, type: "Lecture", groupNumber: 10, day: "Wednesday", assignedCount: 0 }),
    await makeSlot({ offering: offerings.math, course: math, term, type: "Lecture", groupNumber: 10, day: "Thursday", assignedCount: 0 }),
  ];
  const full = await makeSlot({
    offering: offerings.math,
    course: math,
    term,
    type: "Tutorial",
    groupNumber: 4,
    assignedCount: 1,
    maxCapacity: 1,
  });
  const hidden = await makeSlot({
    offering: offerings.hidden,
    course: hiddenCourse,
    term,
    type: "Lab",
    groupNumber: 5,
    assignedCount: 0,
  });
  const past = await makeSlot({
    offering: offerings.past,
    course: csen,
    term: pastTerm,
    type: "Lecture",
    groupNumber: 1,
    assignedCount: 0,
  });
  const sharedKept = await makeSlot({
    offering: offerings.csen,
    course: csen,
    term,
    type: "Lecture",
    groupNumber: 6,
    assignedCount: 1,
    maxCapacity: 1,
  });
  const sharedOld = await makeSlot({
    offering: offerings.math,
    course: math,
    term,
    type: "Lecture",
    groupNumber: 6,
    day: "Sunday",
    assignedCount: 1,
  });
  const sharedNew = await makeSlot({
    offering: offerings.extra,
    course: extra,
    term,
    type: "Tutorial",
    groupNumber: 8,
    assignedCount: 0,
  });
  const rollback = [
    await makeSlot({ offering: offerings.extra, course: extra, term, type: "Tutorial", groupNumber: 7, day: "Tuesday", assignedCount: 0 }),
    await makeSlot({ offering: offerings.extra, course: extra, term, type: "Lab", groupNumber: 7, day: "Tuesday", assignedCount: 0 }),
  ];
  const rollbackSource = [
    await makeSlot({ offering: offerings.extra, course: extra, term, type: "Lab", groupNumber: 11, assignedCount: 1 }),
  ];
  const rollbackTarget = [
    await makeSlot({ offering: offerings.csen, course: csen, term, type: "Lab", groupNumber: 12, assignedCount: 0 }),
  ];
  const swap = [
    await makeSlot({ offering: offerings.math, course: math, term, type: "Lab", groupNumber: 9, assignedCount: 1 }),
  ];

  async function template({ term: termDoc = term, major = "CS", semester = 5, groupNumber, slots, published = true }) {
    return ScheduleTemplate.create({
      term: termDoc._id,
      major,
      semester,
      groupNumber,
      slots: slots.map((slot) => slot._id),
      published,
    });
  }

  const templates = {
    group1: await template({ groupNumber: 1, slots: group1 }),
    group2: await template({ groupNumber: 2, slots: group2 }),
    alternate: await template({ groupNumber: 10, slots: alternate }),
    full: await template({ groupNumber: 4, slots: [full] }),
    unpublished: await template({ groupNumber: 3, slots: group1, published: false }),
    hiddenOffering: await template({ groupNumber: 5, slots: [hidden] }),
    otherMajor: await template({ major: "DMET", groupNumber: 1, slots: group2 }),
    otherSemester: await template({ semester: 6, groupNumber: 1, slots: group2 }),
    otherTerm: await template({ term: pastTerm, groupNumber: 1, slots: [past] }),
    sharedSource: await template({ groupNumber: 6, slots: [sharedKept, sharedOld] }),
    sharedDest: await template({ groupNumber: 8, slots: [sharedKept, sharedNew] }),
    rollback: await template({ groupNumber: 7, slots: rollback }),
    rollbackSource: await template({ groupNumber: 11, slots: rollbackSource }),
    rollbackTarget: await template({ groupNumber: 12, slots: rollbackTarget }),
    swap: await template({ groupNumber: 9, slots: swap }),
  };

  const [coordinator, advisor, administrator] = await User.create([
    { fullName: "Project Coordinator", email: "coordinator@guc.edu.eg", password: "x", role: "coordinator" },
    { fullName: "Dina Samir", email: "dina.samir@guc.edu.eg", password: "x", role: "advisor", inAdvisingSystem: true },
    { fullName: "System Administrator", email: "admin@guc.edu.eg", password: "x", role: "administrator" },
  ]);

  function student(studentId, fullName, studentType = "normal", extraFields = {}) {
    return {
      fullName,
      email: `${studentId.replace("-", "")}@student.guc.edu.eg`,
      password: "x",
      role: "student",
      studentType,
      studentId,
      major: "CS",
      currentSemester: 5,
      studyGroup: "5th semester",
      ...extraFields,
    };
  }

  const created = await User.create([
    student("64-12355", "Hana Khaled"),
    student("64-12356", "Ziad Fathy"),
    student("64-12360", "Same Group"),
    student("64-12361", "Shared Seats"),
    student("64-12362", "Full Target"),
    student("64-12363", "Clean Student"),
    student("64-12364", "Swap Student"),
    student("64-12365", "Rollback Student"),
    student("64-12366", "Rollback Move"),
    student("64-12367", "Integration Student"),
    student("64-12349", "Youssef Samir", "advising"),
  ]);
  const students = {
    hana: created[0],
    ziad: created[1],
    same: created[2],
    shared: created[3],
    full: created[4],
    clean: created[5],
    swap: created[6],
    rollback: created[7],
    rollbackMove: created[8],
    integration: created[9],
    advising: created[10],
  };

  async function schedule(person, templateDoc, slots, status = "Schedule Assigned") {
    return StudentSchedule.create({
      student: person._id,
      term: term._id,
      studentType: "normal",
      template: templateDoc._id,
      courses: [...new Set(slots.map((slot) => String(slot.course)))].map(
        (id) => slots.find((slot) => String(slot.course) === id).course
      ),
      slots: slots.map((slot) => slot._id),
      status,
      processedAt: PROCESSED_AT,
      processedBy: coordinator._id,
    });
  }

  await schedule(students.hana, templates.group1, group1);
  await schedule(students.same, templates.group1, group1);
  await schedule(students.shared, templates.sharedSource, [sharedKept, sharedOld]);
  await schedule(students.swap, templates.swap, swap, "Swap Request Open");
  await schedule(students.rollbackMove, templates.rollbackSource, rollbackSource);

  return {
    term,
    courses,
    offerings,
    slots: {
      group1,
      group2,
      alternate,
      full,
      sharedKept,
      sharedOld,
      sharedNew,
      rollback,
      rollbackSource,
      rollbackTarget,
      swap,
    },
    templates,
    coordinator,
    advisor,
    administrator,
    students,
  };
}

let slotSerial = 0;

async function makeSlot({
  offering,
  course,
  term,
  type = "Lecture",
  groupNumber = 1,
  day = "Saturday",
  assignedCount = 0,
  maxCapacity = 10,
}) {
  slotSerial += 1;

  return Slot.create({
    offering: offering._id,
    course: course._id,
    term: term._id,
    type,
    groupNumber,
    day,
    startTime: "08:15",
    endTime: "10:15",
    room: `R${slotSerial}`,
    maxCapacity,
    assignedCount,
  });
}
