import "dotenv/config";
import dns from "node:dns";
import mongoose from "mongoose";

import AcademicTerm from "./models/AcademicTerm.js";
import CourseOffering from "./models/CourseOffering.js";
import SlotChangeRequest from "./models/SlotChangeRequest.js";
import Slot from "./models/Slot.js";
import StudentSchedule from "./models/StudentSchedule.js";
import User from "./models/User.js";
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
|   npm run seed:slot-change -- --reset                   remove this student's slot-change requests and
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

    console.log(`Log in as ${student.email} and open "Slot changes".`);
  } catch (error) {
    console.error(`Slot-change demo seed failed: ${error.message}`);
    process.exitCode = 1;
  } finally {
    await mongoose.disconnect();
  }
}

seedSlotChangeDemo();
