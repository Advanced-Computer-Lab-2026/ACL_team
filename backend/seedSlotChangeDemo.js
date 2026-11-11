import "dotenv/config";
import dns from "node:dns";
import mongoose from "mongoose";

import AcademicTerm from "./models/AcademicTerm.js";
import CourseOffering from "./models/CourseOffering.js";
import SlotChangeRequest from "./models/SlotChangeRequest.js";
import Slot from "./models/Slot.js";
import StudentSchedule from "./models/StudentSchedule.js";
import User from "./models/User.js";
import { assignGroup, getCourseGroups, getDraftOverview } from "./services/advisingSlotService.js";
import { findWorkingTerm } from "./services/dashboardService.js";

dns.setServers(["8.8.8.8", "8.8.4.4"]);

/*
| Demo data for testing the slot-change requests (Requirements 40-48).
|
| It gives ONE advising student a schedule that is "Ready for Student Review",
| which is the only state in which they may ask for a slot change.
|
|   npm run seed:slot-change                              the first advising student without a schedule
|   npm run seed:slot-change -- --email=name@student.guc.edu.eg
|   npm run seed:slot-change -- --extend-deadline         also move the advising deadline 14 days ahead
|   npm run seed:slot-change -- --staff-demo               requests from three students in different states,
|                                                         for the Advisor / Coordinator pages (Reqs 43-48)
|   npm run seed:slot-change -- --draft-demo               a Draft schedule with chosen courses and no slots yet,
|                                                         for building it (Reqs 75-78)
|   npm run seed:slot-change -- --draft-demo --fill        the same, with every group already chosen without clashes,
|                                                         for marking it ready / processing / reopening (Reqs 80-82)
|   npm run seed:slot-change -- --reset                 remove this student's slot-change requests and
|                                                         put the schedule back to Ready for Student Review
|
| It never overwrites a real schedule: if the student already has one with slots, it
| stops and says so unless you add --force. It only touches the term deadline when
| you pass --extend-deadline.
*/

const args = new Map(
  process.argv.slice(2).map((arg) => {
    const [key, value] = arg.replace(/^--/, "").split("=");
    return [key, value ?? true];
  })
);

const COURSES_TO_USE = 2;

async function pickStudent(termId) {
  const email = args.get("email");

  if (email) {
    const student = await User.findOne({ email: String(email).toLowerCase(), role: "student", studentType: "advising" });

    if (!student) throw new Error(`No advising student has the email ${email}.`);

    return student;
  }

  // Prefer a student who has no schedule yet (or one that is already Ready for Student Review),
  // so nothing that was set up for another demo is replaced
  const students = await User.find({ role: "student", studentType: "advising", active: { $ne: false } }).sort({ studentId: 1 });
  const schedules = await StudentSchedule.find({ term: termId, student: { $in: students.map((u) => u._id) } })
    .select("student status")
    .lean();
  const statusOf = new Map(schedules.map((x) => [String(x.student), x.status]));

  return students.find((u) => !statusOf.has(String(u._id)) || statusOf.get(String(u._id)) === "Ready for Student Review");
}

// A lecture, tutorial and lab (when the offering has them) for a couple of published courses
async function pickSlots(termId) {
  const offerings = await CourseOffering.find({ term: termId, published: true }).sort({ createdAt: 1 }).limit(COURSES_TO_USE);
  const picked = [];
  const courses = [];

  for (const offering of offerings) {
    const slots = await Slot.find({ offering: offering._id }).sort({ groupNumber: 1 });

    for (const type of ["Lecture", "Tutorial", "Lab"]) {
      const slot = slots.find((s) => s.type === type);

      if (slot) picked.push(slot);
    }

    courses.push(offering.course);
  }

  return { slots: picked, courses };
}

// Three students, each with a ready schedule and a mix of requests, so an Advisor or Coordinator has
// something to list, search, filter and open. Running it again rebuilds the same demo.
async function seedStaffDemo(term) {
  const students = await User.find({ role: "student", studentType: "advising", active: { $ne: false } }).sort({ studentId: 1 });
  const schedules = await StudentSchedule.find({ term: term._id, student: { $in: students.map((u) => u._id) } })
    .select("student status")
    .lean();
  const statusOf = new Map(schedules.map((x) => [String(x.student), x.status]));
  const free = students.filter((u) => !statusOf.has(String(u._id)) || statusOf.get(String(u._id)) === "Ready for Student Review" || statusOf.get(String(u._id)) === "Change Request Pending");
  const chosen = free.slice(0, 3);

  if (chosen.length === 0) throw new Error("No advising student is free for the staff demo.");

  const { slots, courses } = await pickSlots(term._id);

  if (slots.length < 2) throw new Error("The term needs a published offering with at least two slots.");

  const spare = await Slot.findOne({ term: term._id, type: "Tutorial", _id: { $nin: slots.map((x) => x._id) } });
  const day = (n) => new Date(Date.now() - n * 24 * 60 * 60 * 1000);

  // [slot index, status, days ago, note, response note]
  const plan = [
    [
      [0, "Pending", 3, "I have a clash with another activity on this day", ""],
      [1, "Pending", 1, "Could I have a later group?", ""],
    ],
    [
      [1, "Approved", 5, "Prefer Monday", "Moved to the Monday group."],
      [0, "Pending", 2, "", ""],
    ],
    [
      [0, "Rejected", 6, "Any Sunday slot", "That group is full."],
      [1, "Withdrawn", 4, "", ""],
    ],
  ];

  for (const [index, student] of chosen.entries()) {
    const schedule = await StudentSchedule.findOneAndUpdate(
      { student: student._id, term: term._id },
      {
        $set: {
          studentType: "advising",
          status: "Change Request Pending",
          blockingStep: "Advisor to resolve the slot-change request",
          courses,
          slots: slots.map((x) => x._id),
        },
      },
      { upsert: true, returnDocument: "after", setDefaultsOnInsert: true }
    );

    await SlotChangeRequest.deleteMany({ student: student._id, term: term._id });

    for (const [slotIndex, status, daysAgo, note, responseNote] of plan[index]) {
      const slot = slots[slotIndex];

      await SlotChangeRequest.create({
        student: student._id,
        advisor: student.assignedAdvisor ?? undefined,
        term: term._id,
        schedule: schedule._id,
        course: slot.course,
        slotType: slot.type,
        currentSlot: slot._id,
        note,
        status,
        submittedAt: day(daysAgo),
        ...(["Approved", "Rejected"].includes(status)
          ? {
              resolvedAt: day(daysAgo - 1),
              resolvedBy: student.assignedAdvisor ?? undefined,
              responseNote,
              ...(status === "Approved" && spare ? { replacementSlot: spare._id } : {}),
            }
          : {}),
        ...(status === "Withdrawn" ? { resolvedAt: day(daysAgo - 1), resolvedBy: student._id } : {}),
      });
    }

    console.log(`  ${student.fullName} (${student.email}): ${plan[index].map((p) => p[1]).join(", ")}`);
  }
}

async function settleDeadline(term) {
  if (args.get("extend-deadline")) {
    const ahead = new Date(Date.now() + 14 * 24 * 60 * 60 * 1000);
    term.advisingDeadline = ahead > term.termEnd ? term.termEnd : ahead;
    await term.save();

    console.log(`Advising deadline moved to ${term.advisingDeadline.toISOString().slice(0, 10)}.`);
  } else if (new Date() > term.advisingDeadline) {
    console.log(
      `Note: the advising deadline (${term.advisingDeadline.toISOString().slice(0, 10)}) has passed, so the page will say ` +
        "slot changes are closed. Run again with --extend-deadline to test an open request."
    );
  }
}

// A draft with three chosen courses and no slots, to build with "Build schedule" (Reqs 75-78).
// Running it again empties the draft and gives the seats back.
async function seedDraftDemo(term, student) {
  const offerings = await CourseOffering.find({ term: term._id, published: true }).sort({ createdAt: 1 }).limit(3);

  if (offerings.length === 0) throw new Error("The term needs published offerings with slots.");

  const existing = await StudentSchedule.findOne({ student: student._id, term: term._id });

  // A processed schedule is finished work: only replace it when asked to
  if (existing?.status === "Processed" && !args.get("force")) {
    throw new Error(`${student.fullName} already has a Processed schedule. Nothing was changed. Add --force to replace it.`);
  }

  if (existing?.slots?.length) await Slot.releaseSeats(existing.slots);

  // Requests about the old slots would point at slots that are no longer in the draft
  await SlotChangeRequest.deleteMany({ student: student._id, term: term._id });

  await StudentSchedule.findOneAndUpdate(
    { student: student._id, term: term._id },
    {
      $set: {
        studentType: "advising",
        status: "Draft",
        blockingStep: "Advisor to complete and validate the draft",
        courses: offerings.map((o) => o.course),
        slots: [],
      },
    },
    { upsert: true, returnDocument: "after", setDefaultsOnInsert: true }
  );

  // --fill: complete the draft through the real assign rules (seats, clashes), so it can be sent on straight away
  if (args.get("fill")) {
    const coordinator = await User.findOne({ role: "coordinator" });

    if (!coordinator) throw new Error("--fill needs a coordinator account.");

    const overview = await getDraftOverview(coordinator, student.studentId);
    let filled = 0;

    for (const course of overview.courses) {
      const detail = await getCourseGroups(coordinator, student.studentId, course.courseId);

      for (const component of detail.components) {
        if (component.assignedGroup) continue;

        for (const group of component.groups) {
          try {
            await assignGroup(coordinator, student.studentId, course.courseId, { type: component.type, groupNumber: group.groupNumber });
            filled += 1;
            break;
          } catch {
            // full or clashing: try the next group
          }
        }
      }
    }

    console.log(`Filled ${filled} group(s) without clashes.`);
  }

  const advisor = student.assignedAdvisor ? await User.findById(student.assignedAdvisor).select("fullName email") : null;

  console.log(`${student.fullName} (${student.studentId}) now has a Draft schedule with ${offerings.length} chosen courses and no slots.`);
  console.log(advisor ? `Log in as their advisor ${advisor.email}, or as a coordinator, and open /advising-schedules/${student.studentId}` : `Log in as a coordinator and open /advising-schedules/${student.studentId}`);
}

async function seedSlotChangeDemo() {
  try {
    if (!process.env.MONGO_URI) {
      throw new Error("MONGO_URI is missing from your .env file");
    }

    await mongoose.connect(process.env.MONGO_URI);

    const working = await findWorkingTerm();

    if (!working.term) throw new Error("There is no academic term yet. Create one first.");

    const term = await AcademicTerm.findById(working.term._id);
    const student = await pickStudent(term._id);

    if (!student) {
      throw new Error("Every advising student already has a schedule. Choose one with --email=... (add --force to replace it).");
    }

    if (args.get("draft-demo")) {
      await seedDraftDemo(term, student);
      await settleDeadline(term);

      return;
    }

    if (args.get("staff-demo")) {
      console.log("Staff demo: requests from three advising students");
      await seedStaffDemo(term);
      await settleDeadline(term);
      console.log("Log in as a coordinator (or the students' advisor) and open \"Slot-change requests\".");

      return;
    }

    const existing = await StudentSchedule.findOne({ student: student._id, term: term._id });

    if (args.get("reset") && existing) {
      const removed = await SlotChangeRequest.deleteMany({ student: student._id, term: term._id });

      existing.status = "Ready for Student Review";
      existing.blockingStep = "Student to review the schedule";
      await existing.save();

      console.log(`Reset: removed ${removed.deletedCount} request(s); ${student.fullName}'s schedule is Ready for Student Review.`);
    } else {
      if (existing && existing.slots?.length && !args.get("force") && existing.status !== "Ready for Student Review") {
        throw new Error(
          `${student.fullName} already has a ${existing.status} schedule with ${existing.slots.length} slot(s). ` +
            "Nothing was changed. Pick another student with --email=..., or add --force to replace it."
        );
      }

      const { slots, courses } = await pickSlots(term._id);

      if (slots.length === 0) {
        throw new Error(`${working.term.season} ${working.term.academicYear} has no published offering with slots.`);
      }

      await StudentSchedule.findOneAndUpdate(
        { student: student._id, term: term._id },
        {
          $set: {
            studentType: "advising",
            status: "Ready for Student Review",
            blockingStep: "Student to review the schedule",
            courses,
            slots: slots.map((s) => s._id),
          },
        },
        { upsert: true, returnDocument: "after", setDefaultsOnInsert: true }
      );

      console.log(
        `${student.fullName} (${student.email}) now has a schedule that is Ready for Student Review ` +
          `with ${slots.length} slot(s).`
      );
    }

    await settleDeadline(term);

    console.log(`Log in as ${student.email} and open "Slot changes".`);
  } catch (error) {
    console.error(`Slot-change demo seed failed: ${error.message}`);
    process.exitCode = 1;
  } finally {
    await mongoose.disconnect();
  }
}

seedSlotChangeDemo();
