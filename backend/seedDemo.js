import "dotenv/config";
import dns from "node:dns";
import { execFileSync } from "node:child_process";
import mongoose from "mongoose";

import AcademicTerm from "./models/AcademicTerm.js";
import Course from "./models/Course.js";
import CourseOffering from "./models/CourseOffering.js";
import Notification from "./models/Notification.js";
import ScheduleActivity from "./models/ScheduleActivity.js";
import ScheduleHistory from "./models/ScheduleHistory.js";
import SchedulingPreference from "./models/SchedulingPreference.js";
import Slot from "./models/Slot.js";
import SlotChangeRequest from "./models/SlotChangeRequest.js";
import StudentSchedule from "./models/StudentSchedule.js";
import User from "./models/User.js";
import "./models/AcademicRecord.js";
import "./models/ExitExamRequest.js";
import "./models/ExtraHoursFinancialRecord.js";
import "./models/ScheduleTemplate.js";
import "./models/SwapRequest.js";
import "./models/WalletTransaction.js";
import { seedDatabase } from "./seed/sprint1/seedSprint1.js";
import { seedMore } from "./seedDemoMore.js";
import { assignGroup, getCourseGroups, getDraftOverview } from "./services/advisingSlotService.js";
import { markReady, processSchedule, reopenSchedule } from "./services/advisingWorkflowService.js";
import { createSlotChangeRequest } from "./services/slotChangeRequestService.js";
import { cairoDateString, parseCairoDate } from "./utils/cairoTime.js";

dns.setServers(["8.8.8.8", "8.8.4.4"]);

/*
|--------------------------------------------------------------------------
| Demo database - everything needed to show any Sprint 1-2 requirement live.
|
|   npm run seed:demo -- --reset --yes     empty the database, then build everything
|   npm run seed:demo                      add / refresh the data (nothing is deleted)
|   npm run seed:demo -- --scenarios       only put the advising schedules back to their starting state
|
| The data is built so that each requirement can be PERFORMED in front of someone,
| not just looked at: every advising schedule sits one step before the action
| that is demonstrated. Run --scenarios between demos to put them back.
|
| Dates move with today's date, so the advising and swap windows are always open.
| Schedules are built through the same services the app uses, so seats,
| statuses and history are exactly what the app would produce.
|--------------------------------------------------------------------------
*/

const args = new Set(process.argv.slice(2));
const PASSWORD = "Eval@12345";

const day = (offset) => {
  const d = new Date(`${cairoDateString(new Date())}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + offset);

  return d.toISOString().slice(0, 10);
};

const at = (offset, endOfDay = false) => parseCairoDate(day(offset), { endOfDay });

/* ------------------------------------------------------------------ reset */

async function resetDatabase() {
  const name = mongoose.connection.name;

  if (!args.has("--yes")) {
    console.log(`This would EMPTY every collection of the database "${name}".`);
    console.log("Run again with --reset --yes to do it.");
    process.exit(0);
  }

  for (const modelName of mongoose.modelNames()) {
    const { deletedCount } = await mongoose.model(modelName).deleteMany({});

    console.log(`  emptied ${modelName} (${deletedCount})`);
  }
}

/* ------------------------------------------------------------------ terms, seats, groups */

// The advising and swap windows are open now; teaching starts in three weeks (swap must close before it)
async function anchorTerms() {
  const winter = await AcademicTerm.findOneAndUpdate(
    { academicYear: "2026/2027", season: "Winter" },
    {
      $set: {
        termStart: at(-20),
        advisingDeadline: at(10, true),
        swapDeadline: at(14, true),
        teachingStart: at(21),
        teachingEnd: at(130, true),
        termEnd: at(145, true),
      },
    },
    { upsert: true, returnDocument: "after" }
  );

  winter.validateDateLogic();

  const spring = await AcademicTerm.findOneAndUpdate(
    { academicYear: "2026/2027", season: "Spring" },
    {
      $set: {
        termStart: at(160),
        advisingDeadline: at(165, true),
        swapDeadline: at(170, true),
        teachingStart: at(180),
        teachingEnd: at(290, true),
        termEnd: at(300, true),
      },
    },
    { upsert: true, returnDocument: "after" }
  );

  spring.validateDateLogic();

  return { winter, spring };
}

const SHIFT_DAY = { Saturday: "Sunday", Sunday: "Monday", Monday: "Tuesday", Tuesday: "Wednesday", Wednesday: "Thursday", Thursday: "Saturday" };

// Roomy groups, plus a third group on rotated days so a student always has a real choice
async function widenGroups(term) {
  for (const [type, capacity] of [["Lecture", 60], ["Tutorial", 25], ["Lab", 20]]) {
    await Slot.updateMany({ term: term._id, type }, { $set: { maxCapacity: capacity } });
  }

  const groupOnes = await Slot.find({ term: term._id, groupNumber: 1 }).lean();

  for (const slot of groupOnes) {
    await Slot.updateOne(
      { offering: slot.offering, type: slot.type, groupNumber: 3, day: SHIFT_DAY[slot.day], startTime: slot.startTime },
      {
        $setOnInsert: {
          course: slot.course,
          term: slot.term,
          endTime: slot.endTime,
          room: String(slot.room).replace(/1(?!.*\d)/, "3").replace(/101$/, "103"),
          maxCapacity: slot.maxCapacity,
          assignedCount: 0,
        },
      },
      { upsert: true }
    );
  }
}

// assignedCount always equals the schedules that really hold the slot
async function recountSeats(term) {
  const counts = await StudentSchedule.aggregate([
    { $match: { term: term._id } },
    { $unwind: "$slots" },
    { $group: { _id: "$slots", count: { $sum: 1 } } },
  ]);
  const bySlot = new Map(counts.map((c) => [String(c._id), c.count]));
  const slots = await Slot.find({ term: term._id }, { _id: 1 }).lean();

  await Slot.bulkWrite(
    slots.map((s) => ({ updateOne: { filter: { _id: s._id }, update: { $set: { assignedCount: bySlot.get(String(s._id)) ?? 0 } } } }))
  );
}

/* ------------------------------------------------------------------ advising schedules */

const SIX = ["MATH 501", "DMET 501", "CSEN 501", "CSEN 503", "CSEN 605", "CSEN 502"];

// Each advising student ends one step BEFORE the action that is shown with them
const SCENARIOS = [
  { id: "64-12345", state: "emptyDraft", courses: SIX.slice(0, 3), shows: "Req 75-78: choose groups for a draft (3 courses)" },
  { id: "64-12350", state: "emptyDraft", courses: SIX.slice(0, 5), shows: "Req 75-78 (spare, 5 courses)" },
  { id: "64-12346", state: "fullDraft", courses: SIX, shows: "Req 80: mark ready for student review" },
  { id: "64-12347", state: "ready", courses: SIX, shows: "Req 81: process the schedule" },
  { id: "64-12349", state: "processed", courses: SIX, shows: "Req 82: reopen with a reason" },
  { id: "64-12351", state: "processed", courses: SIX, shows: "Req 82 (spare)" },
  { id: "64-12354", state: "ready", courses: SIX, shows: "Req 40-42: the student requests a slot change" },
  { id: "64-12348", state: "pending", courses: SIX, shows: "Req 43-47: staff answer a slot-change request" },
  { id: "64-12352", state: "none", courses: [], shows: "inactive student (no schedule)" },
  { id: "64-12353", state: "none", courses: [], shows: "student without an advisor" },
];

// Choose every missing group through the real rules; `skip` rotates which group is tried first
async function fillDraft(coordinator, studentId, skip) {
  const overview = await getDraftOverview(coordinator, studentId);

  for (const course of overview.courses) {
    const detail = await getCourseGroups(coordinator, studentId, course.courseId);

    for (const component of detail.components) {
      if (component.assignedGroup) continue;

      const groups = [...component.groups.slice(skip % component.groups.length), ...component.groups.slice(0, skip % component.groups.length)];

      for (const group of groups) {
        try {
          await assignGroup(coordinator, studentId, course.courseId, { type: component.type, groupNumber: group.groupNumber });
          break;
        } catch {
          // full or clashing: try the next group
        }
      }
    }
  }
}

async function buildScenarios(term, coordinator) {
  let index = 0;

  for (const scenario of SCENARIOS) {
    const student = await User.findOne({ studentId: scenario.id });

    if (!student) continue;

    const existing = await StudentSchedule.findOne({ student: student._id, term: term._id });

    if (existing?.slots?.length) await Slot.releaseSeats(existing.slots);

    await SlotChangeRequest.deleteMany({ student: student._id, term: term._id });
    await ScheduleActivity.deleteMany({ student: student._id, term: term._id });
    await ScheduleHistory.deleteMany({ student: student._id });
    await StudentSchedule.deleteOne({ student: student._id, term: term._id });

    if (scenario.state === "none") continue;

    const courses = await Course.find({ code: { $in: scenario.courses } }).select("_id code").lean();

    await StudentSchedule.create({
      student: student._id,
      term: term._id,
      studentType: "advising",
      status: "Draft",
      blockingStep: "Advisor to complete and validate the draft",
      courses: scenario.courses.map((code) => courses.find((c) => c.code === code)._id),
      slots: [],
    });

    if (scenario.state === "emptyDraft") continue;

    await fillDraft(coordinator, scenario.id, index);
    index += 1;

    if (scenario.state === "fullDraft") continue;

    await markReady(coordinator, scenario.id);

    if (scenario.state === "ready") continue;

    if (scenario.state === "pending") {
      const slot = (await StudentSchedule.findOne({ student: student._id, term: term._id }).populate("slots")).slots.find((s) => s.type === "Tutorial");

      await createSlotChangeRequest(student, { slotId: slot._id, note: "This tutorial clashes with my part-time work. Please move me to another group." });

      const advisor = student.assignedAdvisor;

      if (advisor) {
        await Notification.create({
          recipient: advisor,
          title: "New slot-change request",
          message: `${student.fullName} asked to change a tutorial group.`,
          type: "slot-change",
          link: "/staff/slot-changes",
        });
      }

      continue;
    }

    await processSchedule(coordinator, scenario.id);
  }

  await recountSeats(term);

  // One group is deliberately full, so "Full" can be shown next to groups that still have seats.
  // It is a third group, which no standard schedule group (and so no swap) uses.
  const demoFull = await Slot.findOne({ term: term._id, groupNumber: 3, assignedCount: { $gte: 1 } }).sort({ assignedCount: -1 });

  if (demoFull) {
    await Slot.updateOne({ _id: demoFull._id }, { $set: { maxCapacity: demoFull.assignedCount } });
  }
}

/* ------------------------------------------------------------------ the other models */

async function seedPreferences(winter) {
  // One normal student has already set scheduling preferences; everyone else can create theirs
  const hana = await User.findOne({ studentId: "64-12355" }).select("_id").lean();

  if (hana) {
    await SchedulingPreference.findOneAndUpdate(
      { student: hana._id, term: winter._id },
      {
        $set: {
          preferredDays: ["Sunday", "Tuesday"],
          avoidedDays: ["Thursday"],
          desiredDaysOff: ["Saturday"],
          preferredTimeRanges: [{ start: "10:00", end: "14:00" }],
          avoidedTimeRanges: [{ start: "08:00", end: "09:00" }],
          preferredGroups: [2],
          priorityOrder: ["desiredDaysOff", "avoidedDays", "preferredDays"],
          note: "I travel from Alexandria, so early mornings are hard.",
        },
      },
      { upsert: true }
    );
  }
}

// The teammates' own demo seeds (swap, exit exam, financial records), run as they are
function runTeamSeeds() {
  for (const file of ["seedFinancialRecords.js"]) {
    try {
      execFileSync(process.execPath, [file], { stdio: "inherit", env: process.env });
    } catch {
      console.log(`  (${file} did not finish; run it by itself to see why)`);
    }
  }
}

/* ------------------------------------------------------------------ main */

async function main() {
  if (!process.env.MONGO_URI) throw new Error("MONGO_URI is missing from your .env file");

  await mongoose.connect(process.env.MONGO_URI);
  console.log(`Database: ${mongoose.connection.name}`);

  const scenariosOnly = args.has("--scenarios");

  if (args.has("--reset")) {
    await resetDatabase();
  }

  if (!scenariosOnly) {
    await mongoose.disconnect();
    await seedDatabase(); // base data: courses, users, records, term, offerings, wallet, notifications
    await mongoose.connect(process.env.MONGO_URI);
  }

  const { winter } = await anchorTerms();
  const coordinator = await User.findOne({ role: "coordinator" });

  if (!coordinator) throw new Error("No coordinator found. Run without --scenarios once first.");

  await widenGroups(winter);
  await buildScenarios(winter, coordinator);

  console.log("Other members' data:");
  await seedMore(winter, coordinator);

  if (!scenariosOnly) {
    await seedPreferences(winter);
    runTeamSeeds();
  }

  const advisors = await User.find({ role: "advisor" }).select("fullName email assignedAdvisor").lean();
  const ids = Object.fromEntries((await User.find({ studentId: { $in: SCENARIOS.map((s) => s.id) } }).select("studentId fullName email assignedAdvisor").lean()).map((u) => [u.studentId, u]));
  const advisorName = (u) => advisors.find((a) => String(a._id) === String(u?.assignedAdvisor))?.email ?? "no advisor";

  console.log("\n=== Who to log in as (password for everyone: " + PASSWORD + ") ===");
  console.log("Coordinator: coordinator@guc.edu.eg   Administrator: admin@guc.edu.eg");

  for (const s of SCENARIOS) {
    const u = ids[s.id];

    if (u) console.log(`  ${s.id} ${u.fullName.padEnd(16)} ${s.shows}\n           advisor: ${advisorName(u)}   student: ${u.email}`);
  }

  console.log(`
Normal students (Winter, CS semester 5), email = firstname.lastname@student.guc.edu.eg:
  Hana Khaled (group 1) and Omar Farouk (group 2): a clean pair. Request a swap as Hana, complete it as Omar (Req 34-39).
  Ziad Fathy (group 1): has an OPEN swap request for group 2. Laila Hassan (group 2) can complete it, or Ziad can withdraw it.
  Yassin Ali and Mariam Nour: a COMPLETED swap, for the history list. Kareem Zaki: no schedule yet.
Exit exams (Req 108-109, 115): Salma Adel is eligible with no request (her advisor makes it); Kareem Mostafa is PENDING
  (the Coordinator decides); Nour Ibrahim is Approved; Laila Amr is Rejected.
Graduation plans (Req 103-114): Kareem Mostafa has a private DRAFT. Submitted and accepted plans are NOT seeded: the plan rules
  now also require the elective slots to be filled, so create and submit one in the app (try Laila Amr, 7th semester).
Copy offerings (Req 24), as Administrator on /offerings/copy: Spring 2025/2026 -> Spring 2026/2027 copies 8 courses;
  Winter 2025/2026 -> Winter 2027/2028 copies 8; Spring 2025/2026 -> Winter 2027/2028 copies 0 and lists why each was skipped.
  The targets are empty every time you run the seed.
Wallets (Req 89): Mariam Hassan 2600, Omar Mohamed 1500, Laila Amr 400.
Slot-change history (Req 41, 46): Laila Amr has Approved, Rejected and Withdrawn requests.
Schedule history (Req 123-126): nine entries by different staff over the last 30 days (Coordinator or Administrator).
Extra-hours financial records (Req 98-102, 127): five demo rows.
Not seeded because the code does not exist yet: mandatory-course removal requests (64-69), extra-hours requests (83-97),
  calendar sync (116), the payment gateway (91).
`);
  console.log("\nWinter 2026/2027: advising deadline", day(10), "| swap deadline", day(14), "| teaching starts", day(21));
  console.log("Put the schedules back before a demo with: npm run seed:demo -- --scenarios");
}

main()
  .catch((error) => {
    console.error("\nDEMO SEED FAILED");
    console.error(error);
    process.exitCode = 1;
  })
  .finally(() => mongoose.disconnect());
