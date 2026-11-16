/*
 * Adds students and request records to the shared baseline so every Sprint 2 requirement has something
 * to test. It ONLY ADDS. It never deletes or edits an existing student, schedule or request.
 *
 * Everything that has rules (drafts, slots, slot-change requests, swaps, exit exams, extra hours)
 * is created through the application's own services, so seats, statuses, notifications and history
 * are exactly what the app itself would produce. The service clock is the baseline's evaluation date.
 */

import bcrypt from "bcryptjs";

import AcademicRecord from "../../models/AcademicRecord.js";
import AcademicTerm from "../../models/AcademicTerm.js";
import Course from "../../models/Course.js";
import CourseOffering from "../../models/CourseOffering.js";
import GraduationPlan from "../../models/GraduationPlan.js";
import ExitExamRequest from "../../models/ExitExamRequest.js";
import ExtraHoursRequest from "../../models/ExtraHoursRequest.js";
import MandatoryRemovalRequest from "../../models/MandatoryRemovalRequest.js";
import ScheduleTemplate from "../../models/ScheduleTemplate.js";
import SchedulingPreference from "../../models/SchedulingPreference.js";
import SlotChangeRequest from "../../models/SlotChangeRequest.js";
import SwapRequest from "../../models/SwapRequest.js";
import Slot from "../../models/Slot.js";
import StudentSchedule from "../../models/StudentSchedule.js";
import User from "../../models/User.js";
import WalletTransaction from "../../models/WalletTransaction.js";
import {
  chooseExtraHoursSettlement,
  createExtraHoursRequest,
  createMandatoryRemovalRequest,
  decideExtraHoursRequest,
  decideMandatoryRemovalRequest,
  getStudentAcademicHistory,
} from "../../services/advisingService.js";
import { assignStandardGroup } from "../../services/assignStandardGroupService.js";
import { assignGroup, getCourseGroups } from "../../services/advisingSlotService.js";
import { markReady, processSchedule, reopenSchedule } from "../../services/advisingWorkflowService.js";
import { addCourse, createDraft, selectMandatoryCourses } from "../../services/draftScheduleService.js";
import { decideExitExamRequest, requestExitExam } from "../../services/exitExamService.js";
import { payExtraHoursWithWallet } from "../../services/extraHoursWalletPaymentService.js";
import { confirmExtraHoursInstallment } from "../../services/extraHoursInstallmentConfirmationService.js";
import { linkExtraHoursSchedule, listLinkableSchedules } from "../../services/extraHoursScheduleLinkService.js";
import {
  createGraduationPlan,
  decideGraduationPlan,
  getPlanEditorContext,
  submitGraduationPlan,
  updateGraduationPlan,
} from "../../services/graduationPlanService.js";
import { saveMyPreferences } from "../../services/schedulingPreferenceService.js";
import { createSlotChangeRequest, withdrawSlotChangeRequest } from "../../services/slotChangeRequestService.js";
import { resolveSlotChangeRequest } from "../../services/staffSlotChangeService.js";
import { completeSwapRequest, createSwapRequest, withdrawSwapRequest } from "../../services/swapRequestService.js";
import { buildCatalogue } from "../unified/fixtures/courses.js";
import { buildRecords } from "../unified/fixtures/records.js";
import { ASSIGNMENT_NOW, EVALUATION_NOW } from "../unified/fixtures/schedules.js";
import { ADVISOR_EMAIL, ALL_NEW_STUDENTS, NEW_ADVISING, NEW_NORMAL } from "./profiles.js";

const ID = (doc) => doc.id ?? String(doc._id);
const overlaps = (a, b) => a.day === b.day && a.startTime < b.endTime && b.startTime < a.endTime;

// [major, semester, group, tutorial subgroup] of the standard schedule each normal student gets
const NORMAL_PLAN = {
  "64-12390": ["CS", 5, 2, 3],
  "64-12391": ["CS", 5, 3, 5],
  "64-12394": ["CS", 5, 1, 1],
  "64-12395": ["CS", 5, 2, 4],
  "64-12392": ["DMET", 5, 1, 1],
  "64-12393": ["CS", 1, 1, 1],
};

// How each new advising student's schedule ends: where, with groups or not, and its final state
const ADVISING_PLAN = {
  "64-12370": { term: "winter", slots: true, end: "draft" },
  "64-12371": { term: "winter", slots: true, end: "draft" },
  "64-12372": { term: "winter", slots: true, end: "reopened" },
  "64-12384": { term: "winter", slots: true, end: "draft" },
  "64-12382": { term: "winter", slots: true, end: "draft" },
  "64-12383": { term: "winter", slots: true, end: "draft" },
  "64-12379": { term: "winter", slots: true, end: "ready" },
  "64-12380": { term: "winter", slots: true, end: "ready" },
  "64-12381": { term: "winter", slots: true, end: "ready" },
  "64-12375": { term: "winter", slots: true, end: "ready", maxCourses: 3 }, // a light week, so a slot change can find a free replacement
  "64-12376": { term: "winter", slots: true, end: "ready" },
  "64-12373": { term: "spring", slots: false, end: "draft" },
  "64-12374": { term: "spring", slots: false, end: "draft" },
  "64-12377": { term: "spring", slots: false, end: "draft" },
  "64-12378": { term: "spring", slots: false, end: "draft" },
};

export async function applyTopup({ password }) {
  const report = [];
  const now = new Date(EVALUATION_NOW);
  const assignmentNow = new Date(ASSIGNMENT_NOW);

  async function step(name, run) {
    try {
      const detail = await run();
      report.push({ ok: true, name, detail: detail ?? "" });
    } catch (error) {
      report.push({ ok: false, name, detail: String(error?.message ?? error).slice(0, 400) });
    }
  }

  const coordinator = await User.findOne({ role: "coordinator", active: true });
  if (!coordinator) throw new Error("The database has no coordinator. Is this the baseline database?");

  const advisors = new Map((await User.find({ role: "advisor" })).map((user) => [user.email, user]));
  const winter = await AcademicTerm.findOne({ academicYear: "2026/2027", season: "Winter" });
  const spring = await AcademicTerm.findOne({ academicYear: "2026/2027", season: "Spring" });
  if (!winter || !spring) throw new Error("The Winter and Spring 2026/2027 terms are missing.");
  const terms = { winter, spring };

  /* ------------------------------------------------------------ 1. students and their transcripts */
  const existing = new Set((await User.find({ studentId: { $in: ALL_NEW_STUDENTS.map((s) => s.studentId) } }).select("studentId")).map((u) => u.studentId));
  const fresh = ALL_NEW_STUDENTS.filter((s) => !existing.has(s.studentId));

  await step(`students (${fresh.length} new, ${existing.size} already there)`, async () => {
    if (!fresh.length) return "nothing to add";

    const hash = await bcrypt.hash(password, 10);

    await User.insertMany(
      fresh.map((s) => ({
        fullName: s.fullName,
        email: s.email,
        password: hash,
        role: "student",
        active: s.active,
        inAdvisingSystem: s.inAdvisingSystem,
        faculty: s.faculty,
        studentType: s.studentType,
        studentId: s.studentId,
        major: s.major,
        currentSemester: s.currentSemester,
        studyGroup: s.studyGroup,
        enrollmentStatus: s.enrollmentStatus,
        consecutiveProbationSemesters: s.consecutiveProbationSemesters,
        ...(typeof s.gpa === "number" ? { gpa: s.gpa } : {}),
        ...(s.academicStanding ? { academicStanding: s.academicStanding } : {}),
        ...(s.advisingReason ? { advisingReason: s.advisingReason } : {}),
      }))
    );

    for (const s of fresh.filter((item) => item.advisor)) {
      const advisor = advisors.get(ADVISOR_EMAIL[s.advisor]);

      await User.updateOne(
        { studentId: s.studentId },
        {
          assignedAdvisor: advisor._id,
          advisorHistory: [{ advisor: advisor._id, assignedBy: coordinator._id, assignedAt: new Date("2026-09-01T00:00:00.000Z") }],
        }
      );
    }

    const courseByCode = new Map((await Course.find().select("code")).map((c) => [c.code, c._id]));
    const userByStudentId = new Map((await User.find({ studentId: { $in: fresh.map((s) => s.studentId) } }).select("studentId")).map((u) => [u.studentId, u._id]));
    const rows = buildRecords(buildCatalogue(), fresh).filter((r) => courseByCode.has(r.courseCode));

    await AcademicRecord.insertMany(
      rows.map((r) => ({
        student: userByStudentId.get(r.studentId),
        course: courseByCode.get(r.courseCode),
        courseCode: r.courseCode,
        academicYear: r.academicYear,
        season: r.season,
        semester: r.semester,
        status: r.status,
        creditHours: r.creditHours,
        ...(r.grade ? { grade: r.grade, gradePoints: r.gradePoints } : {}),
      }))
    );

    return `${fresh.length} students, ${rows.length} transcript rows`;
  });

  const users = new Map((await User.find({ studentId: { $in: ALL_NEW_STUDENTS.map((s) => s.studentId) } })).map((u) => [u.studentId, u]));
  const isNew = (studentId) => fresh.some((s) => s.studentId === studentId);
  // A re-run finishes what a failed run left undone: every step first checks whether its result is already there
  const idOf = (studentId) => users.get(studentId)?._id;
  const done = {
    schedule: (studentId, term) => StudentSchedule.exists({ student: idOf(studentId), term: term._id }),
    slotChange: (studentId) => SlotChangeRequest.exists({ student: idOf(studentId) }),
    swap: (studentId) => SwapRequest.exists({ requester: idOf(studentId) }),
    exitExam: (studentId) => ExitExamRequest.exists({ student: idOf(studentId) }),
    extraHours: (studentId) => ExtraHoursRequest.exists({ student: idOf(studentId) }),
    removal: (studentId, courseCode) => MandatoryRemovalRequest.exists({ student: idOf(studentId), courseCode }),
    preferences: (studentId) => SchedulingPreference.exists({ student: idOf(studentId), term: winter._id }),
  };
  const advisorOf = (studentId) => advisors.get(ADVISOR_EMAIL[ALL_NEW_STUDENTS.find((s) => s.studentId === studentId).advisor]);

  /* ------------------------------------------------------------ 2. wallets */
  for (const [studentId, amount] of [["64-12382", 5000], ["64-12371", 2000]]) {

    await step(`wallet ${studentId}: ${amount} EGP`, async () => {
      const credited = await User.findOneAndUpdate({ _id: users.get(studentId)._id, walletBalance: { $in: [0, null] } }, { $set: { walletBalance: amount } }, { new: true });
      if (!credited) return "already has a balance, left alone";
      await WalletTransaction.create({ student: credited._id, type: "credit", amount, description: "Development test opening balance", balanceAfter: amount });
      return "credited";
    });
  }

  /* ------------------------------------------------------------ 3. normal students: standard groups */
  const templates = await ScheduleTemplate.find({ term: winter._id });

  for (const [studentId, [major, semester, groupNumber, tutorialNumber]] of Object.entries(NORMAL_PLAN)) {

    await step(`standard group ${studentId}: ${major} sem ${semester} group ${groupNumber}.${tutorialNumber}`, async () => {
      if (await done.schedule(studentId, winter)) return "already has a schedule";

      const template = templates.find((t) => t.major === major && t.semester === semester && t.groupNumber === groupNumber && (t.tutorialNumber ?? 0) === (tutorialNumber ?? 0));
      if (!template) throw new Error("no such standard group in the baseline");

      await assignStandardGroup({ studentId, templateId: String(template._id), coordinatorId: coordinator._id, now: assignmentNow, termId: String(winter._id) });
    });
  }

  /* ------------------------------------------------------------ 4. advising schedules */
  async function offeredCourses(term, major, semester) {
    const offerings = await CourseOffering.find({ term: term._id, published: true, eligibleGroups: { $elemMatch: { major, semester } } }).populate("course", "code").lean();
    return offerings.map((o) => o.course).filter(Boolean);
  }

  async function fillSlots(viewer, user, courses, termId, seed) {
    for (const course of courses) {
      const detail = await getCourseGroups(viewer, user.studentId, course._id, now, termId);

      for (const component of detail.components) {
        const start = component.groups.length ? seed % component.groups.length : 0;
        const ordered = [...component.groups.slice(start), ...component.groups.slice(0, start)];

        for (const group of ordered) {
          try {
            await assignGroup(viewer, user.studentId, course._id, { type: component.type, groupNumber: group.groupNumber }, now, termId);
            break;
          } catch {
            // full or clashing: try the next group
          }
        }
      }
    }
  }

  let seed = 0;

  for (const [studentId, plan] of Object.entries(ADVISING_PLAN)) {

    const profile = NEW_ADVISING.find((s) => s.studentId === studentId);
    const user = users.get(studentId);
    const viewer = advisorOf(studentId);
    const term = terms[plan.term];
    const termId = plan.term === "spring" ? String(term._id) : undefined;

    await step(`schedule ${studentId} (${plan.term}, ${plan.end})`, async () => {
      if (await done.schedule(studentId, term)) return "already has a schedule";

      await createDraft({ viewer, studentId: user._id, termId: term._id });
      await selectMandatoryCourses({ viewer, studentId: user._id, termId: term._id, courseIds: [] });

      const added = [];
      for (const course of await offeredCourses(term, profile.major, profile.currentSemester)) {
        if (added.length >= (plan.maxCourses ?? Infinity)) break;

        try {
          await addCourse({ viewer, studentId: user._id, termId: term._id, courseId: course._id });
          added.push(course);
        } catch {
          // over the credit-hour allowance, or not allowed: keep what fits
        }
      }

      if (plan.slots) await fillSlots(viewer, user, added, termId, (seed += 1));

      if (plan.end === "ready") await markReady(viewer, studentId, now, termId);
      if (plan.end === "reopened") {
        await markReady(viewer, studentId, now, termId);
        await processSchedule(viewer, studentId, now, termId);
        await reopenSchedule(viewer, studentId, { reason: "The student needs a different lab group." }, now, termId);
      }

      return `${added.length} courses`;
    });
  }

  /* ------------------------------------------------------------ 5. slot-change requests */
  async function mySlots(studentId) {
    const schedule = await StudentSchedule.findOne({ student: users.get(studentId)._id, term: winter._id }).populate("slots");
    return schedule?.slots ?? [];
  }

  async function requestChange(studentId, note) {
    const slots = await mySlots(studentId);
    const target = slots.find((s) => s.type === "Tutorial") ?? slots[0];
    if (!target) throw new Error("the student has no slot to change");

    const request = await createSlotChangeRequest(users.get(studentId), { slotId: target._id, note }, now);
    return { request, target, slots };
  }

  await step("slot change: Ibrahim PENDING", async () => {
    if (await done.slotChange("64-12380")) return "already has a request";
    await requestChange("64-12380", "My tutorial clashes with my part-time work. Please move me to another group.");
  });

  await step("slot change: Dalia REJECTED", async () => {
    if (await done.slotChange("64-12381")) return "already has a request";
    const { request } = await requestChange("64-12381", "I would like an afternoon group.");
    await resolveSlotChangeRequest(advisorOf("64-12381"), request.id, { status: "Rejected", responseNote: "No afternoon group has a free seat." });
  });

  await step("slot change: Hossam WITHDRAWN", async () => {
    if (await done.slotChange("64-12376")) return "already has a request";
    const { request } = await requestChange("64-12376", "Changed my mind soon after.");
    await withdrawSlotChangeRequest(users.get("64-12376"), request.id, now);
  });

  await step("slot change: Nada APPROVED, then processed", async () => {
    if (await done.slotChange("64-12375")) return "already has a request";
    if (await StudentSchedule.exists({ student: idOf("64-12375"), term: winter._id, status: "Processed" })) return "already processed";

    const viewer = advisorOf("64-12375");
    const slots = await mySlots("64-12375");
    let pair = null;

    // The first slot of hers that has a replacement with a free seat and no overlap with the rest of her week
    for (const target of slots) {
      const others = slots.filter((s) => String(s._id) !== String(target._id));
      const options = (await Slot.find({ course: target.course, term: winter._id, type: target.type, _id: { $ne: target._id } }).lean()).filter(
        (o) => o.assignedCount < o.maxCapacity && !others.some((s) => overlaps(s, o))
      );

      if (options.length) {
        pair = { target, option: options[0] };
        break;
      }
    }

    const request = await createSlotChangeRequest(users.get("64-12375"), { slotId: (pair?.target ?? slots[0])._id, note: "My group clashes with another commitment." }, now);

    if (!pair) {
      await resolveSlotChangeRequest(viewer, request.id, { status: "Rejected", responseNote: "No suitable replacement slot." });
      return "no clash-free replacement anywhere, so it was rejected instead";
    }

    await resolveSlotChangeRequest(viewer, request.id, { status: "Approved", replacementSlotId: String(pair.option._id), responseNote: "Moved to a group with free seats." });
    await processSchedule(viewer, "64-12375", now);
  });

  /* ------------------------------------------------------------ 6. whole-schedule swaps */
  const tpl = (major, semester, group, tutorial) => templates.find((t) => t.major === major && t.semester === semester && t.groupNumber === group && t.tutorialNumber === tutorial);

  await step("swap: Tarek OPEN (wants Salma's group)", async () => {
    if (await done.swap("64-12390")) return "already has a request";
    await createSwapRequest(users.get("64-12390"), { desiredTemplateIds: [String(tpl("CS", 5, 3, 5)._id)] }, now);
  });

  await step("swap: Mostafa and Jana COMPLETED, then Jana WITHDRAWN", async () => {
    if (await done.swap("64-12394")) return "already has a request";
    const first = await createSwapRequest(users.get("64-12394"), { desiredTemplateIds: [String(tpl("CS", 5, 2, 4)._id)] }, now);
    await completeSwapRequest(users.get("64-12395"), ID(first), now);

    const later = await createSwapRequest(users.get("64-12395"), { desiredTemplateIds: [String(tpl("CS", 5, 3, 6)._id)] }, now);
    await withdrawSwapRequest(users.get("64-12395"), ID(later), now);
  });

  /* ------------------------------------------------------------ 7. exit exams */
  for (const [studentId, courseCode, outcome] of [["64-12370", "MATH 401", "pending"], ["64-12372", "DE 404", "approve"], ["64-12381", "ELCT 201", "reject"]]) {
    await step(`exit exam ${studentId}: ${outcome}`, async () => {
      if (await done.exitExam(studentId)) return "already has a request";

      const request = await requestExitExam(advisorOf(studentId), {
        studentId: String(users.get(studentId)._id),
        courseCode,
        reason: "The course is offered once a year and cannot be repeated before graduation.",
      }, now);

      if (outcome !== "pending") {
        await decideExitExamRequest(coordinator, ID(request), { decision: outcome, note: outcome === "approve" ? "Approved: it cannot be placed before graduation." : "Rejected: place the course in the next Spring term." }, now);
      }
    });
  }

  /* ------------------------------------------------------------ 8. extra hours */
  async function extraHoursItems(studentId) {
    const profile = ALL_NEW_STUDENTS.find((s) => s.studentId === studentId);
    const history = await getStudentAcademicHistory(users.get(studentId)._id);
    const pick = history.remaining.find(
      (c) => c.offeringSeason?.includes("Winter") && Number.isInteger(c.recommendedSemester) && c.recommendedSemester % 2 === profile.currentSemester % 2
    );
    if (!pick) throw new Error("no remaining course fits this student's semester and season");
    return [{ courseCode: pick.code, hours: Math.min(2, pick.creditHours) }];
  }

  async function extraHours(studentId, outcome) {
    const user = users.get(studentId);
    const advisor = advisorOf(studentId);
    const request = await createExtraHoursRequest({ studentId: user._id, items: await extraHoursItems(studentId), note: "Needed to finish on time.", advisorId: advisor._id });
    const requestId = ID(request.request ?? request);

    if (outcome === "pending") return;

    await decideExtraHoursRequest({ requestId, decision: outcome === "reject" ? "rejected" : "approved", note: outcome === "reject" ? "Not approved this term." : "Approved.", coordinatorId: coordinator._id });

    if (outcome === "wallet" || outcome === "installment") {
      await chooseExtraHoursSettlement({ userId: user._id, requestId, option: outcome === "wallet" ? "payNow" : "nextInstallment" });

      // Then the student links the approved hours to one of their draft schedules, and only then pays
      const [schedule] = await listLinkableSchedules(user._id);
      if (!schedule) throw new Error("the student has no draft schedule to link the hours to");
      await linkExtraHoursSchedule({ userId: user._id, requestId, scheduleId: schedule.id ?? schedule._id ?? schedule.scheduleId });

      if (outcome === "wallet") await payExtraHoursWithWallet({ userId: user._id, requestId, method: "wallet" });
      else await confirmExtraHoursInstallment({ userId: user._id, requestId });
    }
  }

  for (const [studentId, outcome] of [["64-12370", "pending"], ["64-12371", "approved"], ["64-12382", "wallet"], ["64-12383", "installment"], ["64-12372", "reject"]]) {
    await step(`extra hours ${studentId}: ${outcome}`, async () => {
      if (await done.extraHours(studentId)) return "already has a request";
      await extraHours(studentId, outcome);
    });
  }

  /* ------------------------------------------------------------ 9. mandatory-course removal requests */
  for (const [studentId, courseCode, outcome] of [["64-12374", "MATH 401", "pending"], ["64-12373", "ELCT 201", "approved"], ["64-12378", "DE 202", "rejected"]]) {
    await step(`removal request ${studentId}: ${courseCode} ${outcome}`, async () => {
      if (await done.removal(studentId, courseCode)) return "already has a request";

      const request = await createMandatoryRemovalRequest({
        studentId: users.get(studentId)._id,
        courseCode,
        reasonType: "incorrect_first_makeup",
        reason: "The student has not used the first makeup for this course yet.",
        advisorId: advisorOf(studentId)._id,
      });

      if (outcome !== "pending") {
        await decideMandatoryRemovalRequest({ requestId: ID(request.request ?? request), decision: outcome, note: outcome === "approved" ? "Approved." : "The makeup was already used.", coordinatorId: coordinator._id });
      }
    });
  }

  /* ------------------------------------------------------------ 10. preferences and a graduation-plan draft */
  for (const studentId of ["64-12379", "64-12382"]) {
    await step(`scheduling preferences ${studentId}`, async () => {
      if (await done.preferences(studentId)) return "already saved";
      await saveMyPreferences({
        studentId: users.get(studentId)._id,
        termId: winter._id,
        body: { preferredDays: ["Sunday", "Tuesday"], avoidedDays: ["Thursday"], desiredDaysOff: ["Saturday"], note: "I travel to university, so I prefer fewer days." },
      });
    });
  }

  // Place every remaining course (and the elective slots) in the earliest term the plan rules accept
  async function fillPlan(advisor, userId, planId, stopAfter = Infinity) {
    const context = await getPlanEditorContext(advisor, String(userId), now);
    const electiveCodes = new Set((context.electives?.options ?? []).map((c) => c.code));
    const electivesNeeded = context.electives?.remainingCount ?? 0;
    const order = [...context.remaining].sort((a, b) => (a.recommendedSemester ?? 99) - (b.recommendedSemester ?? 99));
    const placed = [];
    let electives = 0;

    for (const course of [...order, ...(context.electives?.options ?? [])]) {
      if (placed.length >= stopAfter) break;
      if (course.code === context.exitExamCourseCode) continue;
      if (electiveCodes.has(course.code) && electives >= electivesNeeded) continue;

      for (const term of context.planTerms) {
        if (course.offeringSeason?.length && !course.offeringSeason.includes(term.season)) continue;

        const candidate = [...placed, { courseCode: course.code, termId: term.id }];

        await updateGraduationPlan(advisor, planId, { assignments: candidate }, now);

        const after = await getPlanEditorContext(advisor, String(userId), now);

        if ((after.plan?.validation?.issues ?? after.plan?.issues ?? []).length === 0) {
          placed.push(candidate.at(-1));
          if (electiveCodes.has(course.code)) electives += 1;
          break;
        }

        await updateGraduationPlan(advisor, planId, { assignments: placed }, now);
      }
    }
  }

  for (const [studentId, outcome] of [["64-12384", "submitted"], ["64-12371", "accepted"], ["64-12370", "draft"]]) {
    await step(`graduation plan ${studentId}: ${outcome}`, async () => {

      const advisor = advisorOf(studentId);
      const user = users.get(studentId);

      if (await GraduationPlan.exists({ student: user._id })) return "already has one";

      const created = await createGraduationPlan(advisor, { studentId: String(user._id), assignments: [] }, now);
      const planId = created.id ?? created._id ?? created.plan?.id;

      await fillPlan(advisor, user._id, planId, outcome === "draft" ? 3 : Infinity);

      if (outcome === "draft") return "private draft";

      await submitGraduationPlan(advisor, planId, now);

      if (outcome === "accepted") {
        await decideGraduationPlan(coordinator, planId, { decision: "accept", note: "Accepted: the student can graduate within one year." }, now);
      }
    });
  }

  return { report, created: fresh.map((s) => s.studentId) };
}
