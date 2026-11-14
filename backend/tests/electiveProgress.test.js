import { after, before, beforeEach, describe, test } from "node:test";
import assert from "node:assert/strict";
import mongoose from "mongoose";
import { MongoMemoryServer } from "mongodb-memory-server";

import AcademicRecord from "../models/AcademicRecord.js";
import Course from "../models/Course.js";
import User from "../models/User.js";
import { getStudentAcademicHistory } from "../services/advisingService.js";
import { ELECTIVES_REQUIRED, getElectiveProgress } from "../services/electiveProgressService.js";

// Member 7 - Elective progress: 4 electives required (MET and DMET Curriculum sheet), used by Reqs 54 and 103

let mongo;
let fx;

function elective(code, { majors = ["CS", "DMET"], active = true } = {}) {
  return {
    code,
    name: `${code} name`,
    creditHours: 4,
    courseType: "elective",
    major: majors.length === 2 ? "both" : majors[0],
    curriculum: majors.map((major) => ({ major, semester: 9 })),
    prerequisites: [],
    offeringSeason: ["Winter", "Spring"],
    active,
  };
}

async function createFixtures() {
  const courses = await Course.create([
    elective("ELEC 001"),
    elective("ELEC 002"),
    elective("ELEC 003"),
    elective("ELEC 004"),
    elective("ELEC 005"),
    elective("ELEC 006", { majors: ["DMET"] }), // not offered to CS students
    elective("ELEC 007", { active: false }), // removed from the catalogue
    {
      code: "CSEN 301",
      name: "Data Structures",
      creditHours: 4,
      courseType: "core",
      major: "CS",
      curriculum: [{ major: "CS", semester: 3 }],
      prerequisites: [],
      offeringSeason: ["Winter", "Spring"],
    },
  ]);
  const byCode = Object.fromEntries(courses.map((c) => [c.code, c]));

  const student = await User.create({
    fullName: "Laila Amr",
    email: "6412352@student.guc.edu.eg",
    password: "not-used",
    role: "student",
    studentType: "advising",
    studentId: "64-12352",
    major: "CS",
    currentSemester: 9,
  });

  return { byCode, student };
}

const attempt = (code, academicYear, season, status, grade) => ({
  student: fx.student._id,
  course: fx.byCode[code]._id,
  courseCode: code,
  academicYear,
  season,
  status,
  grade,
  gradePoints: grade === "F" ? 5 : grade ? 2 : undefined,
  creditHours: 4,
});

describe("Elective progress", { concurrency: false }, () => {
  before(async () => {
    mongo = await MongoMemoryServer.create();
    await mongoose.connect(mongo.getUri());
  });

  after(async () => {
    await mongoose.disconnect();
    await mongo?.stop();
  });

  beforeEach(async () => {
    await mongoose.connection.db.dropDatabase();
    fx = await createFixtures();
  });

  test("a student with no electives needs all 4, choosing from active electives of their major", async () => {
    const progress = await getElectiveProgress(fx.student);

    assert.equal(ELECTIVES_REQUIRED, 4);
    assert.equal(progress.required, 4);
    assert.equal(progress.remainingCount, 4);
    assert.deepEqual(progress.completed, []);
    assert.deepEqual(progress.current, []);
    // ELEC 006 is DMET only, ELEC 007 is inactive, CSEN 301 is not an elective
    assert.deepEqual(progress.options.map((c) => c.code), ["ELEC 001", "ELEC 002", "ELEC 003", "ELEC 004", "ELEC 005"]);
  });

  test("passed and in-progress electives fill slots; a failed one stays a choice until passed", async () => {
    await AcademicRecord.create([
      attempt("ELEC 001", "2025/2026", "Winter", "passed", "B"),
      attempt("ELEC 002", "2026/2027", "Winter", "inProgress"),
      attempt("ELEC 003", "2025/2026", "Spring", "failed", "F"),
      // ELEC 004 failed, then passed in the makeup
      attempt("ELEC 004", "2025/2026", "Winter", "failed", "F"),
      attempt("ELEC 004", "2025/2026", "First Makeup", "passed", "C"),
    ]);

    const progress = await getElectiveProgress(fx.student);

    assert.deepEqual(progress.completed.map((c) => [c.code, c.grade]), [["ELEC 001", "B"], ["ELEC 004", "C"]]);
    assert.deepEqual(progress.current.map((c) => c.code), ["ELEC 002"]);
    assert.equal(progress.remainingCount, 1);
    assert.deepEqual(progress.options.map((c) => [c.code, c.failedBefore]), [["ELEC 003", true], ["ELEC 005", false]]);
  });

  test("more than 4 passed electives never gives a negative count", async () => {
    await AcademicRecord.create(
      ["ELEC 001", "ELEC 002", "ELEC 003", "ELEC 004", "ELEC 005"].map((code) => attempt(code, "2025/2026", "Winter", "passed", "B"))
    );

    const progress = await getElectiveProgress(fx.student);
    assert.equal(progress.completed.length, 5);
    assert.equal(progress.remainingCount, 0);
    assert.deepEqual(progress.options, []);
  });

  test("Req 54: the academic history includes the electives, and electives stay out of the remaining courses", async () => {
    await AcademicRecord.create([attempt("ELEC 001", "2025/2026", "Winter", "passed", "A")]);

    const history = await getStudentAcademicHistory(fx.student._id, { includeNormal: true });

    assert.equal(history.electives.required, 4);
    assert.equal(history.electives.remainingCount, 3);
    assert.deepEqual(history.electives.completed.map((c) => c.code), ["ELEC 001"]);
    assert.ok(history.remaining.every((c) => !c.code.startsWith("ELEC")));
    assert.deepEqual(history.remaining.map((c) => c.code), ["CSEN 301"]);
  });
});
