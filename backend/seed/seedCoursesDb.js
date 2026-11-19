/*
 * Creates a NEW database that holds only the courses from the
 * "MET and DMET Curriculum" sheet, each with its correct semester(s).
 *
 * Uses the cluster in MONGO_URI (backend/.env) but swaps the database name.
 * Placeholder rows (Elective I/II, Seminar with code "xxxx") are not real
 * courses, so they are excluded; the synthetic ELEC fixtures are excluded too.
 *
 *   node seed/seedCoursesDb.js            # dry run, prints the plan only
 *   node seed/seedCoursesDb.js --write    # create the database and insert
 */
import "dotenv/config";
import mongoose from "mongoose";
import Course from "../models/Course.js";
import { buildCatalogue } from "./unified/fixtures/courses.js";

const NEW_DB = "scheduleDB_courses";
const WRITE = process.argv.includes("--write");

const uri = process.env.MONGO_URI;
if (!uri) throw new Error("MONGO_URI is missing from backend/.env");

const m = uri.match(/^(mongodb(?:\+srv)?:\/\/[^/?]+)(?:\/[^?]*)?(\?.*)?$/i);
if (!m) throw new Error("Unrecognised MONGO_URI format");
const targetUri = `${m[1]}/${NEW_DB}${m[2] ?? ""}`;

const courses = buildCatalogue()
  .filter((c) => c.origin === "workbook")
  .map(({ origin, seasonBasis, ...course }) => course);

const bySemester = new Map();
for (const c of courses) {
  for (const e of c.curriculum) {
    const key = e.semester;
    if (!bySemester.has(key)) bySemester.set(key, []);
    bySemester.get(key).push(`${c.code} (${e.major})`);
  }
}
console.log(`Target database: ${NEW_DB}  |  ${courses.length} courses`);
for (const s of [...bySemester.keys()].sort((a, b) => a - b)) {
  console.log(`  Semester ${s}: ${bySemester.get(s).length}`);
}

if (!WRITE) {
  console.log("\nDry run only. Re-run with --write to create the database.");
  process.exit(0);
}

await mongoose.connect(targetUri);
const db = mongoose.connection.db;
const existing = await db.listCollections({ name: "courses" }).toArray();
if (existing.length && (await Course.countDocuments()) > 0) {
  throw new Error(`${NEW_DB}.courses already has data; refusing to overwrite.`);
}
await Course.insertMany(courses);
console.log(`Inserted ${await Course.countDocuments()} courses into ${NEW_DB}.`);
await mongoose.disconnect();
