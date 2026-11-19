/*
 * Test data for the mandatory courses: the removal request (Req 64) and selecting them (Req 63). The
 * seeded students already cover most reasons; the one thing missing is a course
 * whose last attempt was a FIRST MAKEUP (needed for "Incorrect designation:
 * second makeup"). This marks two failed attempts as first-makeup results and
 * makes sure none of the students used below has a pending request in the way.
 *
 *   node seed/seedRemovalScenarios.js            # plan only
 *   node seed/seedRemovalScenarios.js --write
 */
import "dotenv/config";
import mongoose from "mongoose";
import User from "../models/User.js";
import AcademicRecord from "../models/AcademicRecord.js";

const TARGET_DB = "scheduleDB_courses";
const WRITE = process.argv.includes("--write");

// student, course whose latest failed attempt becomes a "First Makeup" result
const FIRST_MAKEUP_FAILED = [
  ["64-20005", "CSEN 202"], // only 1 failed course  -> second makeup allowed
  ["64-20016", "CSEN 503"], // 3 failed courses      -> second makeup NOT allowed
  ["64-20015", "CSEN 301"], // 2 failed courses; CSEN 301 is a Winter course -> second makeup allowed this season
];

// Requirement 63: 64-20028 Eyad Fares (DMET, semester 9, allowance 24 h) has every semester-7 course
// unattended: 5 + 7 + 4 + 4 + 4 = 24 h, so selecting them uses his WHOLE credit-hour allowance
const UNATTENDED_ALL = [["64-20028", ["CSEN 701", "DMET 702", "DMET 703", "DMET 704"]]];

const uri = process.env.MONGO_URI;
const dbName = (uri?.match(/^mongodb(?:\+srv)?:\/\/[^/?]+\/([^?]*)/i) ?? [])[1];
if (dbName !== TARGET_DB) throw new Error(`MONGO_URI points at "${dbName}", expected ${TARGET_DB}.`);
await mongoose.connect(uri);
try {
  for (const [sid, code] of FIRST_MAKEUP_FAILED) {
    const st = await User.findOne({ studentId: sid }).select("_id").lean();
    const rec = await AcademicRecord.findOne({ student: st._id, courseCode: code, status: "failed" }).sort({ createdAt: -1 });
    if (!rec) { console.log(`${sid} ${code}: no failed record found`); continue; }
    console.log(`${sid} ${code}: ${rec.season} ${rec.academicYear} -> First Makeup`);
    if (WRITE) { rec.season = "First Makeup"; await rec.save(); }
  }
  for (const [sid, codes] of UNATTENDED_ALL) {
    const st = await User.findOne({ studentId: sid }).select("_id").lean();
    const filter = { student: st._id, courseCode: { $in: codes }, status: { $ne: "unattended" } };
    console.log(`${sid}: ${await AcademicRecord.countDocuments(filter)} record(s) -> unattended (${codes.join(", ")})`);
    if (WRITE) {
      await AcademicRecord.updateMany(filter, { $set: { status: "unattended", season: "Winter", academicYear: "2025/2026" }, $unset: { grade: "", gradePoints: "" } });
    }
  }
  if (!WRITE) console.log("Plan only; re-run with --write.");
} finally {
  await mongoose.disconnect();
}
