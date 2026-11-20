// Req 118 test helper. Creates/resets one advising student who has already been
// on probation for 2 consecutive terms, and re-arms the current term so the
// warning email is sent the next time the backend starts.
//   npm run probation:add -- you@gmail.com
import "dotenv/config";
import bcrypt from "bcryptjs";
import mongoose from "mongoose";
import AcademicTerm from "../models/AcademicTerm.js";
import User from "../models/User.js";

const email = process.argv.slice(2).find((a) => a.includes("@"));
if (!email?.includes("@")) throw new Error("Usage: npm run probation:add -- you@gmail.com");
if (!process.env.MONGO_URI) throw new Error("MONGO_URI is missing from backend/.env");
const password = process.env.SEED_PASSWORD;
if (!password || password.length < 8) throw new Error("SEED_PASSWORD (8+ chars) is missing from backend/.env");

await mongoose.connect(process.env.MONGO_URI);
try {
  await User.updateOne(
    { studentId: "64-99001" },
    {
      $set: {
        fullName: "Probation Tester", email: email.toLowerCase(), password: await bcrypt.hash(password, 10),
        role: "student", studentType: "advising", active: true, faculty: "MET", major: "CS",
        currentSemester: 4, studyGroup: "4th semester", gpa: 3.8, academicStanding: "Probation",
        advisingReason: "probation", enrollmentStatus: "active", consecutiveProbationSemesters: 2,
      },
      $unset: { probationWarningSentAt: "" },
    },
    { upsert: true }
  );
  const term = await AcademicTerm.findOne({ termStart: { $lte: new Date() } }).sort({ termStart: -1 });
  if (!term) {
    console.log("Student ready, but NO started term exists. Create a term in the app that starts today, then restart the backend.");
  } else {
    await AcademicTerm.updateOne({ _id: term._id }, { $unset: { probationWarningsSentAt: "" } });
    console.log(`Student 64-99001 ready (2 probation terms, email ${email}). Term re-armed: ${term.season} ${term.academicYear}.`);
    console.log("Now (re)start the backend: npm start");
  }
} finally {
  await mongoose.disconnect();
}
