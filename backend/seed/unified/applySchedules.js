/*
 * Creates the approved schedules through the application services.
 * Assignment and evaluation times are arguments to those services.
 * This module does not replace the process clock and does not send email.
 */

import User from "../../models/User.js";
import WalletTransaction from "../../models/WalletTransaction.js";
import { assignStandardGroup } from "../../services/assignStandardGroupService.js";
import { assignGroup, offeredGroups, requiredTypes } from "../../services/advisingSlotService.js";
import { markReady } from "../../services/advisingWorkflowService.js";
import { addCourse, createDraft, saveDraft, selectMandatoryCourses } from "../../services/draftScheduleService.js";
import { saveMyPreferences } from "../../services/schedulingPreferenceService.js";
import { ASSIGNMENT_NOW, EVALUATION_NOW, buildSchedulePlan } from "./fixtures/schedules.js";

export const OPENING_BALANCE = 5000;
export const OPENING_BALANCE_DESCRIPTION = "Development test opening balance";

const assignmentNow = new Date(ASSIGNMENT_NOW);
const evaluationNow = new Date(EVALUATION_NOW);

async function assignMeetings(viewer, studentId, courses, termId, groupNumber) {
  for (const course of courses) {
    const groups = await offeredGroups(course._id, termId);
    const types = requiredTypes(course, new Set(groups.map((group) => group.type)));

    for (const type of types) {
      await assignGroup(viewer, studentId, course._id, { type, groupNumber }, evaluationNow);
    }
  }
}

export async function applyBaselineSchedules(installed) {
  const plan = buildSchedulePlan(installed.foundation, installed.scheduling);
  const coordinator = installed.userByEmail.get("coordinator@guc.edu.eg");
  const winter = installed.termByKey.get("2026/2027:Winter");
  const spring = installed.termByKey.get("2026/2027:Spring");

  for (const assignment of plan.normal) {
    const template = installed.scheduling.templates.find(
      (item) => item.major === assignment.major
        && item.semester === assignment.semester
        && item.groupNumber === assignment.groupNumber
    );

    await assignStandardGroup({
      studentId: assignment.studentId,
      templateId: String(installed.templateByKey.get(template.key)._id),
      coordinatorId: coordinator._id,
      now: assignmentNow,
      termId: String(winter._id),
    });
  }

  const youssef = installed.userByStudentId.get("64-12349");
  const salma = installed.userByStudentId.get("64-12350");
  const omar = installed.userByStudentId.get("64-12347");
  const kareem = installed.userByStudentId.get("64-12351");
  const dina = installed.userByEmail.get("dina.samir@guc.edu.eg");
  const sara = installed.userByEmail.get("sara.ahmed@guc.edu.eg");
  const nadia = installed.userByEmail.get("nadia.ali@guc.edu.eg");
  const mohamed = installed.userByEmail.get("mohamed.hassan@guc.edu.eg");

  const youssefCourses = plan.advising[0].courses.map((code) => installed.courseByCode.get(code));
  await createDraft({ viewer: dina, studentId: youssef._id, termId: winter._id });
  await selectMandatoryCourses({ viewer: dina, studentId: youssef._id, termId: winter._id, courseIds: [] });
  for (const course of youssefCourses) {
    await addCourse({ viewer: dina, studentId: youssef._id, termId: winter._id, courseId: course._id });
  }
  await assignMeetings(dina, youssef.studentId, youssefCourses, winter._id, 1);

  const salmaCourses = plan.advising[1].courses.map((code) => installed.courseByCode.get(code));
  await createDraft({ viewer: sara, studentId: salma._id, termId: winter._id });
  await selectMandatoryCourses({ viewer: sara, studentId: salma._id, termId: winter._id, courseIds: [] });
  for (const course of salmaCourses) {
    await addCourse({ viewer: sara, studentId: salma._id, termId: winter._id, courseId: course._id });
  }
  await assignMeetings(sara, salma.studentId, salmaCourses, winter._id, 1);
  await markReady(sara, salma.studentId, evaluationNow);

  await createDraft({ viewer: nadia, studentId: omar._id, termId: spring._id });
  await selectMandatoryCourses({ viewer: nadia, studentId: omar._id, termId: spring._id, courseIds: [] });
  await saveDraft({ viewer: nadia, studentId: omar._id, termId: spring._id });

  const mandatory = plan.advising[3].courses.map((code) => installed.courseByCode.get(code));
  await createDraft({ viewer: mohamed, studentId: kareem._id, termId: spring._id });
  await selectMandatoryCourses({
    viewer: mohamed,
    studentId: kareem._id,
    termId: spring._id,
    courseIds: mandatory.map((course) => course._id),
  });

  const mariam = installed.userByStudentId.get(plan.preferences.studentId);
  const { studentId, termKey, ...body } = plan.preferences;
  await saveMyPreferences({ studentId: mariam._id, termId: winter._id, body });

  const credited = await User.findOneAndUpdate(
    { _id: youssef._id, walletBalance: 0 },
    { $set: { walletBalance: OPENING_BALANCE } },
    { new: true }
  );

  if (!credited) {
    throw new Error("Youssef's opening balance could not be recorded.");
  }

  await WalletTransaction.create({
    student: youssef._id,
    type: "credit",
    amount: OPENING_BALANCE,
    description: OPENING_BALANCE_DESCRIPTION,
    balanceAfter: OPENING_BALANCE,
  });

  return { plan, studentId, termKey };
}
