/*
 * Adds staff, advising students and normal students (with full transcripts)
 * to scheduleDB_courses. Courses must already be seeded (seedCoursesDb.js).
 *
 *   node seed/seedStudentsDb.js            # validate + print plan (no writes)
 *   node seed/seedStudentsDb.js --write    # insert (refuses if users exist)
 *   node seed/seedStudentsDb.js --write --reset   # clear users/records first
 *
 * All accounts share the password in SEED_PASSWORD (backend/.env), stored
 * bcrypt-hashed like the real login expects.
 */
import "dotenv/config";
import bcrypt from "bcryptjs";
import mongoose from "mongoose";
import User from "../models/User.js";
import Course from "../models/Course.js";
import AcademicRecord from "../models/AcademicRecord.js";
import { buildCatalogue, coursesFor } from "./unified/fixtures/courses.js";
import { buildRecords, unresolvedFailures } from "./unified/fixtures/records.js";
import { ADVISORS, COORDINATOR, ADMINISTRATOR, buildRoster } from "./studentsRoster.js";

const TARGET_DB = "scheduleDB_courses";
const WRITE = process.argv.includes("--write");
const RESET = process.argv.includes("--reset");

const catalogue = buildCatalogue().filter((c) => c.origin === "workbook");
const roster = buildRoster();

// ---- Validate the roster against the curriculum --------------------------
const errors = [];
const ids = new Set();
const emails = new Set();
for (const s of roster) {
  if (ids.has(s.studentId)) errors.push(`duplicate id ${s.studentId}`);
  if (emails.has(s.email)) errors.push(`duplicate email ${s.email}`);
  ids.add(s.studentId);
  emails.add(s.email);
  if (!/^\d{2}-\d{5}$/.test(s.studentId)) errors.push(`${s.studentId}: bad id format`);

  const semesterOf = (code) => {
    const c = catalogue.find((x) => x.code === code);
    const e = c?.curriculum.find((x) => x.major === s.recordMajor);
    return e?.semester;
  };
  for (const code of [...s.failed, ...s.unattended, ...s.makeup.map((m) => m.code)]) {
    const sem = semesterOf(code);
    if (sem == null) errors.push(`${s.studentId}: ${code} not in ${s.recordMajor} curriculum`);
    else if (sem >= s.currentSemester) errors.push(`${s.studentId}: ${code} (sem ${sem}) is not before current sem ${s.currentSemester}`);
  }
  if (s.advisingReason === "probation" && s.gpa < 3.7) errors.push(`${s.studentId}: probation needs GPA >= 3.70`);
  if (s.advisingReason === "failedCourses") {
    const perSem = {};
    for (const code of s.failed) perSem[semesterOf(code)] = (perSem[semesterOf(code)] ?? 0) + 1;
    if (!Object.values(perSem).some((n) => n > 2)) errors.push(`${s.studentId}: failedCourses needs >2 failed in one semester`);
  }
}
if (errors.length) {
  console.error(errors.join("\n"));
  process.exit(1);
}

// ---- Transcripts ---------------------------------------------------------
const recordInput = roster.map((s) => ({ ...s, major: s.recordMajor }));
const records = buildRecords(catalogue, recordInput);

const summary = {};
for (const s of roster) {
  const key = `${s.studentType}`;
  summary[key] = (summary[key] ?? 0) + 1;
}
console.log(`Roster: ${roster.length} students`, summary, `| ${records.length} transcript rows`);
const bySem = {};
for (const s of roster) {
  bySem[s.currentSemester] ??= { advising: 0, normal: 0 };
  bySem[s.currentSemester][s.studentType] += 1;
}
console.table(bySem);

if (!WRITE) {
  console.log("Validation passed. Dry run only; re-run with --write.");
  process.exit(0);
}

// ---- Write ---------------------------------------------------------------
const password = process.env.SEED_PASSWORD;
if (!password || password.length < 8) throw new Error("SEED_PASSWORD (8+ chars) is missing from backend/.env");

const uri = process.env.MONGO_URI;
const dbName = (uri.match(/^mongodb(?:\+srv)?:\/\/[^/?]+\/([^?]*)/i) ?? [])[1];
if (dbName !== TARGET_DB) throw new Error(`MONGO_URI points at "${dbName}", expected ${TARGET_DB}. Refusing to write.`);

await mongoose.connect(uri);
try {
  if ((await Course.countDocuments()) === 0) throw new Error("No courses found; run seed/seedCoursesDb.js first.");
  if ((await User.countDocuments()) > 0) {
    if (!RESET) throw new Error("Users already exist in this database; pass --reset to clear users and records.");
    await Promise.all([User.deleteMany({}), AcademicRecord.deleteMany({})]);
  }

  const hash = await bcrypt.hash(password, 10);
  const staff = await User.insertMany([
    ...ADVISORS.map((a) => ({
      fullName: a.fullName, email: a.email, password: hash, role: "advisor", active: true, inAdvisingSystem: a.inSystem, faculty: "MET",
    })),
    { ...COORDINATOR, password: hash, role: "coordinator", active: true, faculty: "MET" },
    { ...ADMINISTRATOR, password: hash, role: "administrator", active: true, faculty: "MET" },
  ]);
  const advisorId = Object.fromEntries(ADVISORS.map((a, i) => [a.key, staff[i]._id]));
  const coordinatorId = staff.find((u) => u.role === "coordinator")._id;

  const assignedAt = new Date("2026-09-01");
  const students = await User.insertMany(
    roster.map((s) => {
      const history = [];
      if (s.reassignedFrom) {
        history.push({ advisor: advisorId[s.reassignedFrom], assignedBy: coordinatorId, assignedAt: new Date("2026-02-01"), unassignedAt: assignedAt });
      }
      if (s.advisor) history.push({ advisor: advisorId[s.advisor], assignedBy: coordinatorId, assignedAt });
      return {
        fullName: s.fullName, email: s.email, password: hash, role: "student", active: s.active,
        studentType: s.studentType, studentId: s.studentId, faculty: s.faculty,
        ...(s.major ? { major: s.major } : {}),
        currentSemester: s.currentSemester, studyGroup: s.studyGroup,
        ...(s.gpa != null ? { gpa: s.gpa, academicStanding: s.academicStanding } : {}),
        enrollmentStatus: s.enrollmentStatus,
        ...(s.advisingReason ? { advisingReason: s.advisingReason } : {}),
        inAdvisingSystem: s.inAdvisingSystem,
        consecutiveProbationSemesters: s.consecutiveProbationSemesters,
        walletBalance: s.walletBalance,
        ...(s.advisor ? { assignedAdvisor: advisorId[s.advisor] } : {}),
        advisorHistory: history,
      };
    })
  );
  const studentOid = new Map(students.map((u) => [u.studentId, u._id]));
  const courseDocs = await Course.find({}, "code");
  const courseOid = new Map(courseDocs.map((c) => [c.code, c._id]));

  await AcademicRecord.insertMany(
    records.map((r) => {
      if (!courseOid.has(r.courseCode)) throw new Error(`Course ${r.courseCode} missing from DB`);
      return { ...r, student: studentOid.get(r.studentId), course: courseOid.get(r.courseCode) };
    })
  );
  console.log(`Inserted ${staff.length} staff, ${students.length} students, ${records.length} transcript rows into ${TARGET_DB}.`);
} finally {
  await mongoose.disconnect();
}
