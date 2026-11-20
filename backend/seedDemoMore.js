import { execFileSync } from "node:child_process";
import mongoose from "mongoose";

import AcademicTerm from "./models/AcademicTerm.js";
import CourseOffering from "./models/CourseOffering.js";
import Course from "./models/Course.js";
import ExitExamRequest from "./models/ExitExamRequest.js";
import GraduationPlan from "./models/GraduationPlan.js";
import Notification from "./models/Notification.js";
import ScheduleActivity from "./models/ScheduleActivity.js";
import ScheduleHistory from "./models/ScheduleHistory.js";
import ScheduleTemplate from "./models/ScheduleTemplate.js";
import Slot from "./models/Slot.js";
import SlotChangeRequest from "./models/SlotChangeRequest.js";
import StudentSchedule from "./models/StudentSchedule.js";
import SwapRequest from "./models/SwapRequest.js";
import User from "./models/User.js";
import WalletTransaction from "./models/WalletTransaction.js";
import { assignStandardGroup } from "./services/assignStandardGroupService.js";
import { decideExitExamRequest, requestExitExam } from "./services/exitExamService.js";
import {
  createGraduationPlan,
  decideGraduationPlan,
  getPlanEditorContext,
  submitGraduationPlan,
  updateGraduationPlan,
} from "./services/graduationPlanService.js";
import { notifyUser } from "./services/notificationService.js";
import { resolveSlotChangeRequest } from "./services/staffSlotChangeService.js";
import { createSlotChangeRequest, withdrawSlotChangeRequest } from "./services/slotChangeRequestService.js";
import { completeSwapRequest, createSwapRequest } from "./services/swapRequestService.js";
import { parseCairoDate, cairoDateString } from "./utils/cairoTime.js";

/*
| The rest of the demo data: the requirements of the other members (swaps, wallet, exit exams,
| graduation plans, schedule history, notifications). Every part is rebuilt from scratch each run,
| and each is wrapped so that one problem is reported without stopping the others.
*/

const log = (message) => console.log(`  ${message}`);
const user = (studentId) => User.findOne({ studentId });
const staff = (email) => User.findOne({ email });

async function attempt(name, fn) {
  try {
    await fn();
    log(`${name}: done`);
  } catch (error) {
    log(`${name}: SKIPPED - ${error.message}`);
  }
}

const dayOffset = (offset) => {
  const d = new Date(`${cairoDateString(new Date())}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + offset);

  return d.toISOString().slice(0, 10);
};

/* ------------------------------------------------------------------ more terms */

// A graduation plan needs the next Winter, Spring and Summer terms to exist
export async function addFutureTerms() {
  const terms = [
    { academicYear: "2026/2027", season: "Summer", from: 310, teach: 315, teachEnd: 360, end: 370, advising: 312, swap: 313 },
    { academicYear: "2027/2028", season: "Winter", from: 400, teach: 421, teachEnd: 530, end: 545, advising: 410, swap: 414 },
  ];

  for (const t of terms) {
    const term = await AcademicTerm.findOneAndUpdate(
      { academicYear: t.academicYear, season: t.season },
      {
        $set: {
          termStart: parseCairoDate(dayOffset(t.from)),
          teachingStart: parseCairoDate(dayOffset(t.teach)),
          teachingEnd: parseCairoDate(dayOffset(t.teachEnd), { endOfDay: true }),
          termEnd: parseCairoDate(dayOffset(t.end), { endOfDay: true }),
          advisingDeadline: parseCairoDate(dayOffset(t.advising), { endOfDay: true }),
          swapDeadline: parseCairoDate(dayOffset(t.swap), { endOfDay: true }),
        },
      },
      { upsert: true, returnDocument: "after" }
    );

    term.validateDateLogic();
  }
}


/* ------------------------------------------------------------------ copy offerings between terms (Req 24) */

const DAYS = ["Saturday", "Sunday", "Monday", "Tuesday", "Wednesday", "Thursday"];
// The five official 90-minute periods
const PERIODS = [["08:15", "09:45"], ["10:00", "11:30"], ["11:45", "13:15"], ["13:45", "15:15"], ["15:45", "17:15"]];
const CAPACITY = { Lecture: 60, Tutorial: 25, Lab: 20 };
const SEASON_PARITY = { Winter: 1, Spring: 0 };

// Earlier terms (finished) with published offerings and slots to copy FROM, and empty future terms to copy INTO.
// Spring 2025/2026 -> Spring 2026/2027 and Winter 2025/2026 -> Winter 2027/2028 copy most courses;
// Spring -> Winter shows the courses that are skipped because they do not fit the season.
export async function seedCopySources() {
  const terms = [
    { academicYear: "2025/2026", season: "Winter", from: -520, teach: -505, teachEnd: -400, end: -390, advising: -515, swap: -510 },
    { academicYear: "2025/2026", season: "Spring", from: -330, teach: -315, teachEnd: -220, end: -210, advising: -325, swap: -320 },
  ];

  for (const t of terms) {
    const term = await AcademicTerm.findOneAndUpdate(
      { academicYear: t.academicYear, season: t.season },
      {
        $set: {
          termStart: parseCairoDate(dayOffset(t.from)),
          teachingStart: parseCairoDate(dayOffset(t.teach)),
          teachingEnd: parseCairoDate(dayOffset(t.teachEnd), { endOfDay: true }),
          termEnd: parseCairoDate(dayOffset(t.end), { endOfDay: true }),
          advisingDeadline: parseCairoDate(dayOffset(t.advising), { endOfDay: true }),
          swapDeadline: parseCairoDate(dayOffset(t.swap), { endOfDay: true }),
        },
      },
      { upsert: true, returnDocument: "after" }
    );

    term.validateDateLogic();

    const parity = SEASON_PARITY[t.season];
    const courses = (await Course.find({ active: { $ne: false }, offeringSeason: t.season, totalHours: { $gt: 0 } }).sort({ code: 1 }).lean())
      .filter((c) => (c.curriculum ?? []).some((e) => e.semester % 2 === parity))
      .slice(0, 8);

    await Slot.deleteMany({ term: term._id });
    await CourseOffering.deleteMany({ term: term._id });

    let room = 0;

    for (const [index, course] of courses.entries()) {
      const offering = await CourseOffering.create({
        course: course._id,
        term: term._id,
        instructors: (course.possibleInstructors ?? []).slice(0, 1),
        eligibleGroups: (course.curriculum ?? []).filter((e) => e.semester % 2 === parity).map((e) => ({ major: e.major, semester: e.semester })),
        published: true,
      });

      const types = [
        ["Lecture", course.lectureHours],
        ["Tutorial", course.tutorialHours],
        ["Lab", course.labHours],
      ].filter(([, hours]) => hours > 0);

      for (const [typeIndex, [type]] of types.entries()) {
        for (const groupNumber of [1, 2]) {
          const [startTime, endTime] = PERIODS[(index + typeIndex + groupNumber) % PERIODS.length];

          room += 1;
          await Slot.create({
            offering: offering._id,
            course: course._id,
            term: term._id,
            type,
            groupNumber,
            day: DAYS[(index * 2 + typeIndex + groupNumber) % DAYS.length],
            startTime,
            endTime,
            room: `${type === "Lecture" ? "H" : type === "Tutorial" ? "C3." : "C7."}${100 + room}`,
            maxCapacity: CAPACITY[type],
            assignedCount: 0,
          });
        }
      }
    }

    log(`${t.season} ${t.academicYear}: ${courses.length} published offerings with slots`);
  }

  // The targets start empty every run, so the copy can be repeated
  const targets = await AcademicTerm.find({
    $or: [{ academicYear: "2026/2027", season: "Spring" }, { academicYear: "2027/2028", season: "Winter" }, { academicYear: "2026/2027", season: "Summer" }],
  }).select("_id");

  await Slot.deleteMany({ term: { $in: targets.map((x) => x._id) } });
  await CourseOffering.deleteMany({ term: { $in: targets.map((x) => x._id) } });
}

/* ------------------------------------------------------------------ wallet (Req 89) */

const WALLETS = [
  { id: "64-12346", rows: [["credit", 3500, "Refund of cancelled extra-hours payment", -40], ["debit", 900, "Extra-hours payment from wallet", -20]] },
  { id: "64-12347", rows: [["credit", 1500, "Refund of cancelled extra-hours payment", -30]] },
  { id: "64-12354", rows: [["credit", 400, "Refund of cancelled extra-hours payment", -25]] },
  { id: "64-12349", rows: [] },
];

async function seedWallets() {
  for (const wallet of WALLETS) {
    const student = await user(wallet.id);

    await WalletTransaction.deleteMany({ student: student._id });

    let balance = 0;
    const rows = wallet.rows.map(([type, amount, description, ago]) => {
      balance += type === "credit" ? amount : -amount;

      return { student: student._id, type, amount, description, balanceAfter: balance, createdAt: new Date(Date.now() + ago * 86400000) };
    });

    if (rows.length) await WalletTransaction.insertMany(rows);

    await User.updateOne({ _id: student._id }, { $set: { walletBalance: balance } });
  }
}

/* ------------------------------------------------------------------ whole-schedule swaps (Req 30, 34-39) */

async function seedSwaps(winter, coordinator) {
  await SwapRequest.deleteMany({ term: winter._id });

  const normals = await User.find({ role: "student", studentType: "normal" }).select("_id").lean();
  const old = await StudentSchedule.find({ student: { $in: normals.map((n) => n._id) }, term: winter._id });

  for (const schedule of old) {
    if (schedule.slots?.length) await Slot.releaseSeats(schedule.slots);
  }

  await StudentSchedule.deleteMany({ _id: { $in: old.map((s) => s._id) } });

  const template = async (groupNumber) => ScheduleTemplate.findOne({ term: winter._id, major: "CS", semester: 5, groupNumber });
  const [one, two] = [await template(1), await template(2)];

  const group = { "64-12355": one, "64-12357": two, "64-12356": one, "64-12358": two, "64-12359": one, "64-12360": two };

  for (const [studentId, t] of Object.entries(group)) {
    await assignStandardGroup({ studentId, templateId: String(t._id), coordinatorId: String(coordinator._id), termId: String(winter._id), autoAssigned: true });
  }

  // Ziad (group 1) has an open request for group 2: Laila H (group 2) can complete it, or Ziad can withdraw it
  const ziad = await user("64-12356");

  await createSwapRequest(ziad, { desiredTemplateIds: [String(two._id)] });

  // Yassin (group 1) and Mariam Nour (group 2): a finished swap, for the history list
  const yassin = await user("64-12359");
  const mariamN = await user("64-12360");
  const done = await createSwapRequest(yassin, { desiredTemplateIds: [String(two._id)] });

  await completeSwapRequest(mariamN, done.id ?? done._id);

  // Hana (64-12355) and Omar Farouk (64-12357) start clean, so a swap can be requested and completed live.
  // Kareem Zaki (64-12361) has no schedule yet: assign him a group with Assign standard group.
}

/* ------------------------------------------------------------------ exit exams (Req 108, 109, 115) */

const EXIT_CASES = [
  { id: "64-12350", action: "none" }, // eligible, no request yet: the advisor requests it live
  { id: "64-12348", action: "approve", note: "Approved: the course is not offered again before graduation." },
  { id: "64-12354", action: "reject", note: "Rejected: place the course in the next Spring term." },
  { id: "64-12351", action: "pending" }, // waiting for the Coordinator's decision
];

async function seedExitExams(coordinator) {
  await ExitExamRequest.deleteMany({});

  for (const exam of EXIT_CASES) {
    try {
      execFileSync(process.execPath, ["seedExitExamDemo.js", `--studentId=${exam.id}`], { stdio: "ignore", env: process.env });
    } catch {
      log(`exit-exam records for ${exam.id}: not prepared`);
    }
  }

  for (const exam of EXIT_CASES.filter((c) => c.action !== "none")) {
    const student = await user(exam.id);
    const advisor = await User.findById(student.assignedAdvisor);
    const course = (await import("./services/exitExamService.js")).getExitExamContext;
    const context = await course(advisor, String(student._id));

    if (!context.eligibleCourse) {
      log(`exit exam for ${exam.id}: not eligible, skipped`);
      continue;
    }

    const request = await requestExitExam(advisor, {
      studentId: String(student._id),
      courseCode: context.eligibleCourse.code ?? context.eligibleCourse,
      reason: "The course is offered once a year and cannot be repeated before graduation.",
    });

    if (exam.action !== "pending") {
      await decideExitExamRequest(coordinator, request.id ?? request._id, { decision: exam.action, note: exam.note });
    }
  }
}

/* ------------------------------------------------------------------ graduation plans (Req 103-114) */

// Place every remaining course in the earliest term the service accepts, one at a time
async function fillPlan(advisor, studentId, planId, { stopAfter = Infinity } = {}) {
  const context = await getPlanEditorContext(advisor, studentId);
  const placed = [];
  const order = [...context.remaining].sort((a, b) => (a.recommendedSemester ?? 99) - (b.recommendedSemester ?? 99));
  // Elective slots are part of "every remaining course": try the offered electives until the slots are full
  const electiveCodes = new Set((context.electives?.options ?? []).map((c) => c.code));
  const electivesNeeded = context.electives?.remainingCount ?? 0;
  let electivesPlaced = 0;

  for (const course of [...order, ...(context.electives?.options ?? [])]) {
    if (placed.length >= stopAfter) break;
    if (course.code === context.exitExamCourseCode) continue;
    if (electiveCodes.has(course.code) && electivesPlaced >= electivesNeeded) continue;

    for (const term of context.planTerms) {
      if (course.offeringSeason?.length && !course.offeringSeason.includes(term.season)) continue;

      const candidate = [...placed, { courseCode: course.code, termId: term.id }];

      await updateGraduationPlan(advisor, planId, { assignments: candidate });

      const after = await getPlanEditorContext(advisor, studentId);
      const issues = after.plan?.validation?.issues ?? after.plan?.issues ?? [];

      if (issues.length === 0) {
        placed.push(candidate.at(-1));
        if (electiveCodes.has(course.code)) electivesPlaced += 1;
        break;
      }

      await updateGraduationPlan(advisor, planId, { assignments: placed });
    }
  }

  return placed;
}

async function seedPlans(coordinator) {
  await GraduationPlan.deleteMany({});

  const cases = [
    { id: "64-12351", status: "draft", partial: 3 }, // a private draft the advisor can still edit or delete
    { id: "64-12354", status: "submitted" }, // 7th semester: waiting for the Coordinator to accept or reject
    { id: "64-12352", status: "accepted" }, // 6th semester: the student can open the accepted plan
  ];

  for (const c of cases) {
    await attempt(`graduation plan ${c.id} (${c.status})`, async () => {
      const student = await user(c.id);
      const advisor = await User.findById(student.assignedAdvisor);
      const created = await createGraduationPlan(advisor, { studentId: String(student._id), assignments: [] });
      const planId = created.id ?? created._id ?? created.plan?.id;

      await fillPlan(advisor, String(student._id), planId, { stopAfter: c.partial });

      if (c.status === "draft") return;

      await submitGraduationPlan(advisor, planId);

      if (c.status === "accepted") {
        await decideGraduationPlan(coordinator, planId, { decision: "accept", note: "Accepted: the student can graduate within one year." });
      }
    });
  }
}

/* ------------------------------------------------------------------ slot-change history (Req 41, 46) */

async function seedSlotChangeHistory(winter, coordinator) {
  const laila = await user("64-12354");
  const advisor = await User.findById(laila.assignedAdvisor);
  const schedule = await StudentSchedule.findOne({ student: laila._id, term: winter._id }).populate("slots");
  const slots = schedule.slots;
  const by = (code, type) => slots.find((s) => String(s.course) === String(code) && s.type === type);

  const courses = await Course.find({ code: { $in: ["MATH 501", "DMET 501", "CSEN 503"] } }).select("_id code").lean();
  const id = (code) => courses.find((c) => c.code === code)._id;

  // Rejected
  const rejected = await createSlotChangeRequest(laila, { slotId: by(id("DMET 501"), "Lecture")._id, note: "I would like an afternoon lecture." });

  await resolveSlotChangeRequest(advisor, rejected.id, { status: "Rejected", responseNote: "No afternoon group has a free seat." });

  // Withdrawn
  const withdrawn = await createSlotChangeRequest(laila, { slotId: by(id("CSEN 503"), "Lecture")._id, note: "Changed my mind soon after." });

  await withdrawSlotChangeRequest(laila, withdrawn.id);

  // Approved: the first of her slots that has a replacement with a free seat and no overlap at all
  const used = new Set([by(id("DMET 501"), "Lecture")._id, by(id("CSEN 503"), "Lecture")._id].map(String));

  for (const target of slots.filter((s) => !used.has(String(s._id)))) {
    const others = slots.filter((s) => String(s._id) !== String(target._id));
    const clear = (o) => !others.some((s) => s.day === o.day && s.startTime < o.endTime && o.startTime < s.endTime);
    const options = (await Slot.find({ course: target.course, term: winter._id, type: target.type, _id: { $ne: target._id } }).lean()).filter(
      (o) => clear(o) && o.assignedCount < o.maxCapacity
    );

    if (options.length === 0) continue;

    const request = await createSlotChangeRequest(laila, { slotId: target._id, note: "My group clashes with my commitments at another faculty." });

    await resolveSlotChangeRequest(advisor, request.id, {
      status: "Approved",
      replacementSlotId: String(options[0]._id),
      responseNote: "Moved to a group with free seats.",
    });

    return;
  }

  log("no clash-free replacement exists in Laila's week, so no Approved example was created");
}

/* ------------------------------------------------------------------ schedule activity history (Req 123-126) */

async function seedHistory(winter, coordinator) {
  // Older entries by different staff, so the filters, search and export have something to work on
  const entries = [
    ["64-12351", "Processed", 30, "dina.samir@guc.edu.eg", ""],
    ["64-12351", "Reopened", 28, "dina.samir@guc.edu.eg", "Wrong lab group chosen for CSEN 501."],
    ["64-12349", "Processed", 21, "coordinator@guc.edu.eg", ""],
    ["64-12349", "Reopened", 18, "mohamed.hassan@guc.edu.eg", "Student changed a mandatory course."],
    ["64-12346", "Processed", 12, "sara.ahmed@guc.edu.eg", ""],
    ["64-12354", "Processed", 9, "karim.adel@guc.edu.eg", ""],
    ["64-12347", "Reopened", 6, "nadia.ali@guc.edu.eg", "Room change for the CSEN 503 tutorial."],
  ];

  for (const [studentId, action, ago, email, reason] of entries) {
    const student = await user(studentId);
    const actor = await staff(email);
    const schedule = await StudentSchedule.findOne({ student: student._id, term: winter._id });

    if (!student || !actor || !schedule) continue;

    const entry = await ScheduleActivity.create({
      student: student._id,
      term: winter._id,
      schedule: schedule._id,
      action,
      actor: actor._id,
      actorRole: actor.role,
      reason: reason || undefined,
      version: action === "Reopened" ? 2 : 1,
    });

    const when = new Date(Date.now() - ago * 86400000);

    await ScheduleActivity.collection.updateOne({ _id: entry._id }, { $set: { createdAt: when } });

    // The History Schedules page reads this model
    const history = await ScheduleHistory.create({
      student: student._id,
      action,
      scheduleVersion: action === "Reopened" ? 2 : 1,
      performedBy: actor._id,
      reason: reason || undefined,
    });

    await ScheduleHistory.collection.updateOne({ _id: history._id }, { $set: { createdAt: when } });
  }
}

/* ------------------------------------------------------------------ notifications (Req 5, 117, 119-121) */

async function seedNotifications() {
  const items = [
    ["64-12347", "Your schedule is ready for review", "Your advisor finished your schedule. Open it and request a change if you need one.", "schedule-review", "/schedule"],
    ["64-12354", "Slot-change request answered", "Your advisor answered one of your slot-change requests.", "slot-change", "/slot-change-requests"],
    ["64-12356", "Swap request open", "Your whole-schedule swap request is open for eligible students.", "swap", "/swap-requests"],
    ["64-12358", "A swap you can complete", "A student in group 1 would like to swap into your group.", "swap", "/swap-requests"],
  ];

  for (const [studentId, title, message, type, link] of items) {
    const student = await user(studentId);

    if (student) await Notification.deleteMany({ recipient: student._id, title });
    if (student) await notifyUser(student._id, { title, message, type, link });
  }

  for (const [email, title, message, type, link] of [
    ["karim.adel@guc.edu.eg", "Student assigned to you", "Nour Ibrahim and Laila Amr are assigned to you.", "advisor-assigned", "/advisor/students"],
    ["coordinator@guc.edu.eg", "Graduation plan submitted", "A graduation plan is waiting for your decision.", "graduation-plan", "/graduation-plans"],
    ["coordinator@guc.edu.eg", "Exit-exam request submitted", "An exit-exam request is waiting for your decision.", "exit-exam", "/exit-exams"],
  ]) {
    const recipient = await staff(email);

    if (recipient) await Notification.deleteMany({ recipient: recipient._id, title });
    if (recipient) await notifyUser(recipient._id, { title, message, type, link });
  }
}

/* ------------------------------------------------------------------ all of it */

export async function seedMore(winter, coordinator) {
  await attempt("future terms (Summer, next Winter)", addFutureTerms);
  await attempt("offerings to copy (Req 24)", seedCopySources);
  await attempt("wallets", seedWallets);
  await attempt("swap requests and normal-student groups", () => seedSwaps(winter, coordinator));
  await attempt("exit-exam requests", () => seedExitExams(coordinator));
  await attempt("graduation plans", () => seedPlans(coordinator));
  await attempt("slot-change history", () => seedSlotChangeHistory(winter, coordinator));
  await attempt("schedule history", () => seedHistory(winter, coordinator));
  await attempt("notifications", seedNotifications);
}

export { mongoose };
