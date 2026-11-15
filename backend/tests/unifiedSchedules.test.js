import { after, before, describe, test } from "node:test";
import assert from "node:assert/strict";
import mongoose from "mongoose";
import { MongoMemoryServer } from "mongodb-memory-server";

import AcademicRecord from "../models/AcademicRecord.js";
import Course from "../models/Course.js";
import ExtraHoursRequest from "../models/ExtraHoursRequest.js";
import Slot from "../models/Slot.js";
import SlotChangeRequest from "../models/SlotChangeRequest.js";
import StudentSchedule from "../models/StudentSchedule.js";
import SwapRequest from "../models/SwapRequest.js";
import { createExtraHoursRequest } from "../services/advisingService.js";
import { assignStandardGroup } from "../services/assignStandardGroupService.js";
import { assignGroup, offeredGroups, requiredTypes } from "../services/advisingSlotService.js";
import { markReady } from "../services/advisingWorkflowService.js";
import {
  addCourse,
  createDraft,
  getDraft,
  saveDraft,
  selectMandatoryCourses,
  validateDraft,
} from "../services/draftScheduleService.js";
import { getEligibleSwapGroups } from "../services/eligibleSwapGroupsService.js";
import { getAssignedCourseSlots } from "../services/courseSlotService.js";
import { getRegisteredCourses } from "../services/registeredCoursesService.js";
import { getStudentPreferences, saveMyPreferences } from "../services/schedulingPreferenceService.js";
import { findStudentSchedule, toScheduleResponse } from "../services/weeklyScheduleService.js";
import { isScheduleVisibleTo } from "../utils/scheduleVisibility.js";
import { buildSchedulePlan, ASSIGNMENT_NOW, EVALUATION_NOW } from "../seed/unified/fixtures/schedules.js";
import { writeSchedules } from "../seed/unified/writeSchedules.js";
import { SeedSafetyError } from "../seed/unified/safety.js";
import { installUnifiedFixtures } from "./helpers/unifiedMemory.js";

const PASSWORD = "foundation-test";
const assignmentNow = new Date(ASSIGNMENT_NOW);
const evaluationNow = new Date(EVALUATION_NOW);

function overlaps(left, right) {
  return left.day === right.day && left.startTime < right.endTime && right.startTime < left.endTime;
}

async function assignMeetings(viewer, studentId, courses, termId, groupNumber) {
  for (const course of courses) {
    const groups = await offeredGroups(course._id, termId);
    const types = requiredTypes(course, new Set(groups.map((group) => group.type)));

    for (const type of types) {
      await assignGroup(viewer, studentId, course._id, { type, groupNumber }, evaluationNow);
    }
  }
}

describe("unified schedule fixtures", { concurrency: false }, () => {
  let mongo;
  let installed;
  let plan;
  let coordinator;
  let winter;
  let spring;

  before(async () => {
    mongo = await MongoMemoryServer.create();
    await mongoose.connect(mongo.getUri());
    installed = await installUnifiedFixtures(PASSWORD);
    plan = buildSchedulePlan(installed.foundation, installed.scheduling);
    coordinator = installed.userByEmail.get("coordinator@guc.edu.eg");
    winter = installed.termByKey.get("2026/2027:Winter");
    spring = installed.termByKey.get("2026/2027:Spring");
  });

  after(async () => {
    await mongoose.disconnect();
    await mongo?.stop();
  });

  test("the writer describes the plan and does not open a database", async () => {
    const dry = await writeSchedules(
      { mode: "dry-run", databaseName: "scheduleDB_v2" },
      { env: {}, connect: async () => { throw new Error("connect called"); } }
    );

    assert.equal(dry.wrote, false);
    assert.equal(dry.counts.schedules, 13);
    assert.equal(dry.counts.preferences, 1);
    await assert.rejects(
      () => writeSchedules({ mode: "init", databaseName: "scheduleDB_v2" }, { env: {} }),
      SeedSafetyError
    );
  });

  test("nine normal students receive their approved groups", async () => {
    for (const assignment of plan.normal) {
      const template = installed.scheduling.templates.find(
        (item) => item.major === assignment.major
          && item.semester === assignment.semester
          && item.groupNumber === assignment.groupNumber
      );
      const result = await assignStandardGroup({
        studentId: assignment.studentId,
        templateId: String(installed.templateByKey.get(template.key)._id),
        coordinatorId: coordinator._id,
        now: assignmentNow,
        termId: String(winter._id),
      });

      assert.equal(result.status, "Schedule Assigned");
      assert.equal(result.groupNumber, assignment.groupNumber);
    }

    for (const assignment of plan.normal) {
      const student = installed.userByStudentId.get(assignment.studentId);
      const schedule = await StudentSchedule.findOne({ student: student._id, term: winter._id })
        .populate("courses", "code creditHours")
        .populate("slots", "course type groupNumber day startTime endTime")
        .populate("template", "major semester groupNumber slots");
      const template = installed.templateByKey.get(
        installed.scheduling.templates.find(
          (item) => item.major === assignment.major
            && item.semester === assignment.semester
            && item.groupNumber === assignment.groupNumber
        ).key
      );
      const hours = schedule.courses.reduce((sum, course) => sum + course.creditHours, 0);

      assert.equal(schedule.status, "Schedule Assigned");
      assert.equal(schedule.studentType, "normal");
      assert.equal(String(schedule.template._id), String(template._id));
      assert.deepEqual(
        schedule.slots.map((slot) => String(slot._id)).sort(),
        template.slots.map((id) => String(id)).sort()
      );
      assert.equal(hours, assignment.semester === 1 ? 34 : 28);
      assert.equal(schedule.slots.some((left, index) => schedule.slots.slice(index + 1).some((right) => overlaps(left, right))), false);
      assert.equal(isScheduleVisibleTo(student, schedule), true);
    }
  });

  test("weekly schedule, registered courses, slot details and swap eligibility use the assigned rows", async () => {
    const hana = installed.userByStudentId.get("64-12355");
    const schedule = await findStudentSchedule(hana._id, winter._id);
    const weekly = toScheduleResponse({ student: hana, term: winter, schedule });
    const registered = await getRegisteredCourses(hana._id, evaluationNow);
    const course = installed.courseByCode.get("CSEN 501");
    const details = await getAssignedCourseSlots(hana._id, course._id, evaluationNow);
    const swaps = await getEligibleSwapGroups(hana._id, evaluationNow);
    const selim = installed.userByStudentId.get("64-12362");
    const dmetSwaps = await getEligibleSwapGroups(selim._id, evaluationNow);

    assert.equal(weekly.status, "Schedule Assigned");
    assert.equal(weekly.unscheduledCourses.length, 0);
    assert.equal(registered.totalCreditHours, 28);
    assert.equal(registered.courses.length, 6);
    assert.ok(details.components.Lecture.slots.length > 0);
    assert.deepEqual(swaps.groups.map((group) => group.groupNumber), [2, 3]);
    assert.equal(swaps.groups.every((group) => group.major === "CS"), true);
    assert.deepEqual(dmetSwaps.groups.map((group) => `${group.major}-${group.groupNumber}`), ["DMET-2"]);
    assert.equal(await SwapRequest.countDocuments(), 0);
  });

  test("Youssef stays an editable 28-hour draft that blocks readiness and can request four repeated hours", async () => {
    const student = installed.userByStudentId.get("64-12349");
    const advisor = installed.userByEmail.get("dina.samir@guc.edu.eg");
    const courses = plan.advising[0].courses.map((code) => installed.courseByCode.get(code));

    await createDraft({ viewer: advisor, studentId: student._id, termId: winter._id });
    await selectMandatoryCourses({ viewer: advisor, studentId: student._id, termId: winter._id, courseIds: [] });

    for (const course of courses) {
      await addCourse({ viewer: advisor, studentId: student._id, termId: winter._id, courseId: course._id });
    }

    await assignMeetings(advisor, student.studentId, courses, winter._id, 1);
    const validation = await validateDraft({ viewer: advisor, studentId: student._id, termId: winter._id });
    const view = await getDraft({ viewer: advisor, studentId: student._id, termId: winter._id });

    assert.equal(view.draft.status, "Draft");
    assert.equal(view.hours.selectedHours, 28);
    assert.equal(view.allowance.allowedHours, 30);
    assert.equal(validation.ready, false);
    assert.equal(validation.issues.some((issue) => issue.type === "MISSING_MANDATORY" && issue.message.includes("CHEMt 102")), true);

    const created = await createExtraHoursRequest({
      studentId: student._id,
      advisorId: advisor._id,
      items: [{ courseCode: "CHEMt 102", hours: 4 }],
      note: "isolated eligibility check",
    });

    assert.equal(created.request.items[0].repeated, true);
    assert.equal(created.request.items[0].pricePerHour, 1000);
    assert.equal(created.request.totalCost, 4000);
    await ExtraHoursRequest.deleteMany({ student: student._id });
    assert.equal(await ExtraHoursRequest.countDocuments(), 0);

    const transition = await markReady(advisor, student.studentId, evaluationNow);
    assert.equal(transition.status, "Ready for Student Review");
    await StudentSchedule.updateOne({ student: student._id }, { status: "Draft", blockingStep: undefined });

    const schedule = await StudentSchedule.findOne({ student: student._id });
    assert.equal(schedule.status, "Draft");
    assert.equal(isScheduleVisibleTo(student, schedule), false);
  });

  test("Salma reaches Ready for Student Review at 22 hours", async () => {
    const student = installed.userByStudentId.get("64-12350");
    const advisor = installed.userByEmail.get("sara.ahmed@guc.edu.eg");
    const courses = plan.advising[1].courses.map((code) => installed.courseByCode.get(code));

    await createDraft({ viewer: advisor, studentId: student._id, termId: winter._id });
    await selectMandatoryCourses({ viewer: advisor, studentId: student._id, termId: winter._id, courseIds: [] });

    for (const course of courses) {
      await addCourse({ viewer: advisor, studentId: student._id, termId: winter._id, courseId: course._id });
    }

    await assignMeetings(advisor, student.studentId, courses, winter._id, 1);
    const validation = await validateDraft({ viewer: advisor, studentId: student._id, termId: winter._id });

    assert.equal(validation.ready, true);
    assert.equal(validation.issues.length, 0);
    await markReady(advisor, student.studentId, evaluationNow);

    const schedule = await StudentSchedule.findOne({ student: student._id }).populate("courses", "creditHours");
    const hours = schedule.courses.reduce((sum, course) => sum + course.creditHours, 0);

    assert.equal(schedule.status, "Ready for Student Review");
    assert.equal(hours, 22);
    assert.equal(isScheduleVisibleTo(student, schedule), true);
    assert.equal(await SlotChangeRequest.countDocuments(), 0);
  });

  test("Omar and Kareem keep editable Spring drafts without slots", async () => {
    const omar = installed.userByStudentId.get("64-12347");
    const kareem = installed.userByStudentId.get("64-12351");
    const nadia = installed.userByEmail.get("nadia.ali@guc.edu.eg");
    const mohamed = installed.userByEmail.get("mohamed.hassan@guc.edu.eg");
    const mandatory = plan.advising[3].courses.map((code) => installed.courseByCode.get(code));

    await createDraft({ viewer: nadia, studentId: omar._id, termId: spring._id });
    await selectMandatoryCourses({ viewer: nadia, studentId: omar._id, termId: spring._id, courseIds: [] });
    const omarView = await saveDraft({ viewer: nadia, studentId: omar._id, termId: spring._id });
    const omarValidation = await validateDraft({ viewer: nadia, studentId: omar._id, termId: spring._id });

    assert.equal(omarView.draft.status, "Draft");
    assert.ok(omarView.draft.mandatorySelectedAt);
    assert.equal(omarView.hours.selectedHours, 0);
    assert.equal(omarValidation.ready, false);

    await createDraft({ viewer: mohamed, studentId: kareem._id, termId: spring._id });
    await selectMandatoryCourses({
      viewer: mohamed,
      studentId: kareem._id,
      termId: spring._id,
      courseIds: mandatory.map((course) => course._id),
    });
    const kareemView = await getDraft({ viewer: mohamed, studentId: kareem._id, termId: spring._id });
    const kareemValidation = await validateDraft({ viewer: mohamed, studentId: kareem._id, termId: spring._id });
    const kareemSchedule = await StudentSchedule.findOne({ student: kareem._id });

    assert.equal(kareemView.draft.status, "Draft");
    assert.equal(kareemView.hours.selectedHours, 14);
    assert.deepEqual(kareemSchedule.slots, []);
    assert.equal(kareemValidation.ready, false);
    assert.equal(kareemValidation.issues.some((issue) => issue.type === "MISSING_SLOT"), true);
    assert.equal(isScheduleVisibleTo(kareem, kareemSchedule), false);
  });

  test("Nour's invalid draft is rejected by the service and is not stored", async () => {
    const nour = installed.userByStudentId.get("64-12348");
    const advisor = installed.userByEmail.get("karim.adel@guc.edu.eg");
    const firstCode = plan.nour.intendedCourses[0];

    await createDraft({ viewer: advisor, studentId: nour._id, termId: spring._id });
    await selectMandatoryCourses({ viewer: advisor, studentId: nour._id, termId: spring._id, courseIds: [] });
    await assert.rejects(
      () => addCourse({
        viewer: advisor,
        studentId: nour._id,
        termId: spring._id,
        courseId: installed.courseByCode.get(firstCode)._id,
      }),
      (error) => error.code === "NOT_ELIGIBLE"
    );
    await StudentSchedule.deleteOne({ student: nour._id });

    const hidden = await AcademicRecord.find({ student: nour._id, status: "inProgress" }).lean();
    await AcademicRecord.deleteMany({ student: nour._id, status: "inProgress" });

    await createDraft({ viewer: advisor, studentId: nour._id, termId: spring._id });
    await selectMandatoryCourses({ viewer: advisor, studentId: nour._id, termId: spring._id, courseIds: [] });

    let rejected = null;

    for (const code of plan.nour.intendedCourses) {
      try {
        await addCourse({
          viewer: advisor,
          studentId: nour._id,
          termId: spring._id,
          courseId: installed.courseByCode.get(code)._id,
        });
      } catch (error) {
        if (error.code !== "EXTRA_HOURS_NOT_APPROVED" && error.code !== "NOT_ELIGIBLE") throw error;
        if (error.code === "EXTRA_HOURS_NOT_APPROVED") {
          rejected = error;
          break;
        }
      }
    }

    const leftover = await StudentSchedule.findOne({ student: nour._id });

    assert.equal(rejected?.code, "EXTRA_HOURS_NOT_APPROVED");
    assert.equal(leftover.status, "Draft");
    await StudentSchedule.deleteOne({ student: nour._id });
    await AcademicRecord.insertMany(hidden.map((record) => {
      const copy = { ...record };
      delete copy._id;
      return copy;
    }));
    assert.equal(await StudentSchedule.exists({ student: nour._id }), null);
    assert.equal(await AcademicRecord.countDocuments({ student: nour._id, status: "inProgress" }), hidden.length);
  });

  test("the remaining students have no schedule, and Mohamed can read Mariam's preferences", async () => {
    for (const student of plan.unscheduled) {
      const user = installed.userByStudentId.get(student.studentId);
      assert.equal(await StudentSchedule.exists({ student: user._id }), null);
    }

    const mariam = installed.userByStudentId.get("64-12346");
    const mohamed = installed.userByEmail.get("mohamed.hassan@guc.edu.eg");
    const { studentId, termKey, ...body } = plan.preferences;

    await saveMyPreferences({ studentId: mariam._id, termId: winter._id, body });
    const read = await getStudentPreferences({ viewer: mohamed, studentId: mariam._id, termId: winter._id });

    assert.equal(studentId, "64-12346");
    assert.equal(termKey, "2026/2027:Winter");
    assert.deepEqual(read.preferences.preferredDays, ["Sunday", "Monday"]);
    assert.deepEqual(read.preferences.desiredDaysOff, ["Thursday"]);
    assert.equal(await StudentSchedule.exists({ student: mariam._id }), null);
  });

  test("occupancy comes from the schedules and no slot is over capacity", async () => {
    const schedules = await StudentSchedule.find().populate("slots", "maxCapacity assignedCount").lean();
    const references = new Map();

    for (const schedule of schedules) {
      for (const slot of schedule.slots) {
        references.set(String(slot._id), (references.get(String(slot._id)) ?? 0) + 1);
      }
    }

    const slots = await Slot.find().lean();

    assert.equal(schedules.length, 13);
    assert.equal(slots.length, installed.scheduling.counts.slots);
    assert.equal(slots.some((slot) => slot.assignedCount > slot.maxCapacity), false);
    assert.equal(slots.some((slot) => slot.room.includes("(group ")), false);

    for (const slot of slots) {
      assert.equal(slot.assignedCount, references.get(String(slot._id)) ?? 0);
    }

    for (const expected of plan.occupancy) {
      assert.equal(installed.slotByKey.get(expected.slotKey).assignedCount, 0);
      const live = slots.find((slot) => String(slot._id) === String(installed.slotByKey.get(expected.slotKey)._id));
      assert.equal(live.assignedCount, expected.assignedCount);
    }
  });
});
