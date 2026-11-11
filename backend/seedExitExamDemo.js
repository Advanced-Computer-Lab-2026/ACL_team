import "dotenv/config";
import dns from "node:dns";
import mongoose from "mongoose";

import AcademicRecord from "./models/AcademicRecord.js";
import Course from "./models/Course.js";
import User from "./models/User.js";
import { getStudentAcademicHistory } from "./services/advisingService.js";

dns.setServers(["8.8.8.8", "8.8.4.4"]);

/*
| Member 7 - demo data for exit exams (Requirements 108, 109, 115).
|
| An exit exam can only be requested for an advising student who has EXACTLY ONE
| remaining failed course. In seed.js every advising student has 0, 2 or 3, so
| this script picks one student (default Salma Adel, 64-12350, who failed
| MATH 401 and ELCT 401) and records that they retook and PASSED all but one of
| their failed courses in a later Second Makeup session.
|
|   npm run seed:exit-exam-demo                                   Salma Adel, keeps MATH 401
|   npm run seed:exit-exam-demo -- --studentId=64-12348            another advising student
|   npm run seed:exit-exam-demo -- --studentId=64-12350 --keep="ELCT 401"
|
| It only ADDS passed records; it never edits or deletes the student's existing
| records or anything in seed.js, so the transcript still shows the original
| fail followed by the pass. Running it again changes nothing.
*/

const args = new Map(
  process.argv.slice(2).map((arg) => {
    const [key, ...rest] = arg.replace(/^--/, "").split("=");
    return [key, rest.length ? rest.join("=") : true];
  })
);

async function seedExitExamDemo() {
  try {
    if (!process.env.MONGO_URI) throw new Error("MONGO_URI is missing from your .env file");

    await mongoose.connect(process.env.MONGO_URI);

    const studentId = String(args.get("studentId") ?? "64-12350");
    const student = await User.findOne({ studentId, role: "student", studentType: "advising" })
      .populate("assignedAdvisor", "fullName email")
      .lean();

    if (!student) throw new Error(`No advising student has the ID ${studentId}. Run npm run seed first.`);

    const history = await getStudentAcademicHistory(student._id);
    const failed = (history.mandatoryCandidates ?? [])
      .filter((c) => c.reason === "Failed")
      .map((c) => c.code)
      .sort((a, b) => a.localeCompare(b));

    if (failed.length === 0) {
      throw new Error(`${student.fullName} (${studentId}) has no remaining failed course. Choose another student with --studentId.`);
    }

    const keep = args.has("keep") ? String(args.get("keep")) : failed[failed.length - 1];

    if (!failed.includes(keep)) {
      throw new Error(`${keep} is not one of ${student.fullName}'s remaining failed courses (${failed.join(", ")}).`);
    }

    const toPass = failed.filter((code) => code !== keep);

    for (const code of toPass) {
      const course = await Course.findOne({ code }).lean();
      const lastFail = await AcademicRecord.findOne({ student: student._id, courseCode: code, status: "failed" })
        .sort({ academicYear: -1 })
        .lean();

      // Passed in the Second Makeup of the same academic year as the last fail
      await AcademicRecord.updateOne(
        { student: student._id, courseCode: code, status: "passed" },
        {
          $setOnInsert: {
            student: student._id,
            course: course._id,
            courseCode: code,
            academicYear: lastFail.academicYear,
            season: "Second Makeup",
            semester: lastFail.semester,
            status: "passed",
            grade: "C",
            gradePoints: 3.0,
            creditHours: course.creditHours,
          },
        },
        { upsert: true, runValidators: true }
      );

      console.log(`${student.fullName} passed ${code} in the Second Makeup of ${lastFail.academicYear}.`);
    }

    console.log(
      `Exit-exam demo: ${student.fullName} (${studentId}) now has exactly one remaining failed course, ${keep}. ` +
        (student.assignedAdvisor
          ? `Log in as their advisor ${student.assignedAdvisor.email}, open Graduation plans > My assigned students, and request the exit exam.`
          : "This student has no assigned advisor yet; assign one before requesting the exit exam.")
    );
  } catch (error) {
    console.error("Seeding the exit-exam demo failed");
    console.error(error.message ?? error);
    process.exitCode = 1;
  } finally {
    await mongoose.disconnect();
  }
}

seedExitExamDemo();
