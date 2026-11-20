// Req 118 test helper: one advising student whose NEXT probation semester is the 2nd in a row.
//
//   npm run probation:add -- you@student.guc.edu.eg   create / reset the student (counter 1)
//   npm run probation:end                             simulate the semester ending (sends the email)
//
// Re-run probation:add any time to test again.
import "dotenv/config";
import bcrypt from "bcryptjs";
import mongoose from "mongoose";
import User from "../models/User.js";
import { recordSemesterStanding } from "../services/probationService.js";

const STUDENT_ID = "64-99001";
const [mode, emailArg] = process.argv.slice(2);

if (!process.env.MONGO_URI) throw new Error("MONGO_URI is missing from backend/.env");
await mongoose.connect(process.env.MONGO_URI);

try {
  if (mode === "add") {
    if (!emailArg?.includes("@")) throw new Error("Usage: npm run probation:add -- your.email@student.guc.edu.eg");
    const password = process.env.SEED_PASSWORD;
    if (!password || password.length < 8) throw new Error("SEED_PASSWORD (8+ chars) is missing from backend/.env");

    await User.updateOne(
      { studentId: STUDENT_ID },
      {
        $set: {
          fullName: "Probation Tester",
          email: emailArg.toLowerCase(),
          password: await bcrypt.hash(password, 10),
          role: "student",
          studentType: "advising",
          active: true,
          faculty: "MET",
          major: "CS",
          currentSemester: 4,
          studyGroup: "4th semester",
          gpa: 3.8,
          academicStanding: "Probation",
          advisingReason: "probation",
          enrollmentStatus: "active",
          consecutiveProbationSemesters: 1, // finished 1 semester on probation already
        },
        $unset: { probationWarningSentAt: "" },
      },
      { upsert: true }
    );
    console.log(`Ready: ${STUDENT_ID} Probation Tester <${emailArg}>, 1 probation semester so far.`);
    console.log("Next: npm run probation:end");
  } else if (mode === "end") {
    const student = await User.findOne({ studentId: STUDENT_ID });
    if (!student) throw new Error("Student not found. Run: npm run probation:add -- your.email@...");
    await recordSemesterStanding(student._id, "Probation");
    const u = await User.findById(student._id);
    console.log("consecutive semesters:", u.consecutiveProbationSemesters);
    console.log("warning sent at:", u.probationWarningSentAt ?? "NOT SENT (see 'Could not send email' above)");
  } else {
    console.log("Usage: probationTestStudent.js add <email> | end");
  }
} finally {
  await mongoose.disconnect();
}
