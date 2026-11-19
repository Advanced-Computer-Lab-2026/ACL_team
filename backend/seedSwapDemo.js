import "dotenv/config";
import dns from "node:dns";
import mongoose from "mongoose";

import AcademicTerm from "./models/AcademicTerm.js";
import ScheduleTemplate from "./models/ScheduleTemplate.js";
import StudentSchedule from "./models/StudentSchedule.js";
import User from "./models/User.js";
import "./models/Course.js";
import "./models/Slot.js";
import { changeSlotCounts, distinctCourseIds, rollbackSlotCounts } from "./services/assignStandardGroupService.js";
import { getEligibleSwapGroups } from "./services/eligibleSwapGroupsService.js";
import { findCurrentTerm } from "./services/weeklyScheduleService.js";

dns.setServers(["8.8.8.8", "8.8.4.4"]);

/*
| Member 7 - demo data for the whole-schedule swaps (Requirements 35-39).
|
| A swap needs two normal students with processed schedules in DIFFERENT groups
| that have exactly the same courses. seed.js gives Hana Khaled (64-12355) group 1,
| so this script gives a second normal student one of Hana's eligible swap
| groups (normally group 2).
|
|   npm run seed:swap-demo                              uses Omar Farouk (64-12357)
|   npm run seed:swap-demo -- --studentId=64-12358      uses another normal student
|
| It only ADDS a schedule for a student who has none in the current term, and
| takes each seat with the same capacity-safe update the app uses. It never
| changes seed.js data, another student's schedule or the term's swap deadline.
| Note: the AcademicTerm model requires the swap deadline to be on or before the
| teaching start, so once teaching has started a term's swaps cannot be reopened
| from the Academic Terms page.
*/

const REQUESTER_ID = "64-12355";

const args = new Map(
  process.argv.slice(2).map((arg) => {
    const [key, value] = arg.replace(/^--/, "").split("=");
    return [key, value ?? true];
  })
);

async function seedSwapDemo() {
  try {
    if (!process.env.MONGO_URI) throw new Error("MONGO_URI is missing from your .env file");

    await mongoose.connect(process.env.MONGO_URI);

    const now = new Date();
    const current = await findCurrentTerm(now);
    if (!current) throw new Error("There is no academic term in progress. Run npm run seed first.");

    const term = await AcademicTerm.findById(current._id).lean();
    const label = `${term.season} ${term.academicYear}`;

    const requester = await User.findOne({ studentId: REQUESTER_ID, role: "student", studentType: "normal" });
    if (!requester) throw new Error(`Normal student ${REQUESTER_ID} was not found. Run npm run seed first.`);

    const partnerId = String(args.get("studentId") ?? "64-12357");
    const partner = await User.findOne({ studentId: partnerId, role: "student", studentType: "normal" });
    if (!partner) throw new Error(`No normal student has the ID ${partnerId}.`);

    // Hana's eligible destination groups (Requirement 34)
    const eligible = await getEligibleSwapGroups(requester._id, now);
    const destination = eligible.groups[0];

    if (!destination) {
      throw new Error(`${requester.fullName} has no eligible swap group in ${label}, so a second student cannot be placed.`);
    }

    const existing = await StudentSchedule.findOne({ student: partner._id, term: term._id })
      .populate("template", "groupNumber tutorialNumber")
      .lean();

    if (existing) {
      console.log(
        `${partner.fullName} (${partnerId}) already has a ${label} schedule` +
          (existing.template ? ` in group ${existing.template.groupNumber}` : "") +
          `, status "${existing.status}". Nothing was changed.`
      );
    } else {
      const template = await ScheduleTemplate.findById(destination.templateId)
        .populate({ path: "slots", select: "course", populate: { path: "course", select: "code" } })
        .lean();
      const slotIds = template.slots.map((slot) => slot._id);
      const coordinator = await User.findOne({ role: "coordinator" }).select("_id").lean();

      // Takes one seat in every slot, or none at all if any slot is full
      const counts = await changeSlotCounts(slotIds, []);

      try {
        await StudentSchedule.create({
          student: partner._id,
          term: term._id,
          studentType: "normal",
          template: template._id,
          courses: distinctCourseIds(template.slots),
          slots: slotIds,
          status: "Schedule Assigned",
          processedAt: now,
          processedBy: coordinator?._id,
        });
      } catch (error) {
        await rollbackSlotCounts(counts.claimed, counts.released);
        throw error;
      }

      console.log(`${partner.fullName} (${partnerId}) now has a processed ${label} schedule in group ${template.groupNumber}.`);
    }

    console.log(`Swap demo: log in as ${requester.email} to request a swap, and as ${partner.email} to complete it.`);

    if (term.swapDeadline && now > new Date(term.swapDeadline)) {
      const teachingStarted = term.teachingStart && now > new Date(term.teachingStart);

      console.warn(
        `NOTE: the ${label} swap deadline (${new Date(term.swapDeadline).toISOString().slice(0, 10)}) has passed, ` +
          "so new swap requests are blocked. " +
          (teachingStarted
            ? "Teaching has already started, and a term's swap deadline must be on or before its teaching start, " +
              "so it cannot be moved forward on the Academic Terms page. To demo swaps, use a term whose teaching " +
              "has not started yet, or ask the Academic Terms owner about that rule."
            : "Move it forward (to no later than the teaching start) on the Academic Terms page to demo the swaps.")
      );
    }
  } catch (error) {
    console.error("Seeding the swap demo failed");
    console.error(error.message ?? error);
    process.exitCode = 1;
  } finally {
    await mongoose.disconnect();
  }
}

seedSwapDemo();

