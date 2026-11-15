import { test } from "node:test";
import assert from "node:assert/strict";
import bcrypt from "bcryptjs";
import mongoose from "mongoose";

import AcademicRecord from "../models/AcademicRecord.js";
import AcademicTerm from "../models/AcademicTerm.js";
import Course from "../models/Course.js";
import User from "../models/User.js";
import { isOnProbation } from "../services/advisingService.js";
import { cairoDateString } from "../utils/cairoTime.js";
import { readDatabaseName } from "../seed/unified/safety.js";
import { buildFoundation } from "../seed/unified/fixtures/foundation.js";
import { transcriptGpa } from "../seed/unified/fixtures/grades.js";
import { buildTerms } from "../seed/unified/fixtures/terms.js";
import { writeAcademicFoundation } from "../seed/unified/writeFoundation.js";

const SOURCE_URI = "mongodb://user:s3cret-password@localhost:27017/scheduleDB";

function snapshot(foundation) {
  return JSON.stringify({
    courses: foundation.courses.map((course) => course.code),
    records: foundation.records.map((record) => ({
      studentId: record.studentId,
      courseCode: record.courseCode,
      season: record.season,
      academicYear: record.academicYear,
      status: record.status,
      grade: record.grade ?? null,
    })),
    terms: foundation.terms.map((term) => term.termStart.toISOString()),
  });
}

function fakeConnection(databaseName, collections = []) {
  return {
    databaseName,
    collections,
    closed: false,
    async listCollections() {
      return this.collections;
    },
    async close() {
      this.closed = true;
    },
  };
}

test("the catalogue has 75 codes, one DMET 502, and resolvable prerequisites", () => {
  const { courses } = buildFoundation();
  const codes = courses.map((course) => course.code);

  assert.equal(new Set(codes).size, 75);
  assert.equal(courses.filter((course) => course.origin === "workbook").length, 65);
  assert.equal(courses.filter((course) => course.origin === "synthetic").length, 10);
  assert.equal(codes.filter((code) => code === "DMET 502").length, 1);

  const graphics = courses.find((course) => course.code === "DMET 502");
  assert.deepEqual(
    graphics.curriculum.map((entry) => `${entry.major}:${entry.semester}`).sort(),
    ["CS:7", "DMET:5"]
  );
  assert.equal(graphics.creditHours, 6);
  assert.deepEqual(graphics.offeringSeason, ["Winter"]);

  for (const course of courses) {
    assert.equal(course.creditHours, course.lectureHours + course.tutorialHours + course.labHours);
    if (course.origin === "workbook") {
      const expected = course.recommendedSemester % 2 === 1 ? ["Winter"] : ["Spring"];
      assert.deepEqual(course.offeringSeason, expected);
    } else {
      assert.deepEqual(course.offeringSeason, ["Winter", "Spring"]);
    }
  }
});

test("stakeholder fixtures keep the approved identities and roles", () => {
  const { people } = buildFoundation();
  const advising = people.students.filter((student) => student.studentType === "advising");
  const normal = people.students.filter((student) => student.studentType === "normal");

  assert.equal(people.users.length, 28);
  assert.equal(advising.length, 10);
  assert.equal(normal.length, 11);
  assert.equal(people.advisors.length, 5);
  assert.deepEqual(
    advising.map((student) => student.studentId),
    ["64-12345", "64-12346", "64-12347", "64-12348", "64-12349", "64-12350", "64-12351", "64-12352", "64-12353", "64-12354"]
  );
  assert.equal(people.users.filter((user) => user.role === "coordinator").length, 1);
  assert.equal(people.users.filter((user) => user.role === "administrator").length, 1);
  assert.equal(people.users.some((user) => user.email.includes("bolbol") || user.studentId?.startsWith("FT-")), false);
  assert.equal(people.users.every((user) => user.faculty === "MET"), true);

  const farah = advising.find((student) => student.studentId === "64-12352");
  const adam = advising.find((student) => student.studentId === "64-12353");

  assert.equal(farah.active, false);
  assert.equal(farah.enrollmentStatus, "inactive");
  assert.equal(adam.assignedAdvisorEmail, null);
  assert.deepEqual(adam.advisorHistory, []);
  assert.equal(adam.studyGroup, "9th semester");
  assert.equal(advising.find((student) => student.studentId === "64-12345").studyGroup, "3rd semester");
  assert.equal(people.advisors.every((advisor) => advisor.inAdvisingSystem === true && advisor.role === "advisor"), true);
});

test("academic standing follows the application probation rule", () => {
  const { people, records } = buildFoundation();

  for (const student of people.students) {
    const own = records.filter((record) => record.studentId === student.studentId);
    const onProbation = isOnProbation(student);

    if (student.gpa == null) {
      assert.equal(transcriptGpa(own), null);
      assert.equal(onProbation, false);
      continue;
    }

    assert.equal(transcriptGpa(own), student.gpa);
    assert.equal(onProbation, student.gpa >= 3.7 || student.academicStanding === "Probation" || student.advisingReason === "probation");
    assert.equal(student.academicStanding === "Probation", student.gpa >= 3.7);
  }
});

test("the evaluation calendar is valid and rejects an inconsistent end date", () => {
  const terms = buildTerms();
  const winter = terms.find((term) => term.key === "2026/2027:Winter");

  assert.equal(terms.length, 5);
  assert.equal(cairoDateString(winter.swapDeadline), "2027-01-31");
  assert.equal(cairoDateString(winter.teachingStart), "2027-02-01");

  for (const term of terms) {
    const document = new AcademicTerm({
      academicYear: term.academicYear,
      season: term.season,
      termStart: term.termStart,
      termEnd: term.termEnd,
      teachingStart: term.teachingStart,
      teachingEnd: term.teachingEnd,
      advisingDeadline: term.advisingDeadline,
      swapDeadline: term.swapDeadline,
    });

    assert.doesNotThrow(() => document.validateDateLogic());
  }

  const shifted = buildTerms({ evaluationEnd: "2027-02-10" });
  assert.equal(cairoDateString(shifted.find((term) => term.season === "Winter" && term.academicYear === "2026/2027").teachingStart), "2027-02-11");
  assert.throws(() => buildTerms({ evaluationEnd: "2027-03-01" }), /2026-11-15 and 2027-02-24/);
  assert.throws(() => buildTerms({ evaluationEnd: "31 Jan 2027" }), /YYYY-MM-DD/);
});

test("transcripts, GPA, and advisor history stay internally consistent", () => {
  const first = buildFoundation();
  const second = buildFoundation();

  assert.equal(snapshot(first), snapshot(second));
  assert.equal(first.counts.records, 695);
  assert.equal(first.counts.recordsByStudent["64-12349"], 30);
  assert.equal(first.counts.recordsByStudent["64-12350"], 30);
  assert.equal(first.counts.recordsByStudent["64-12353"], 51);
  assert.equal(first.counts.recordsByStudent["64-12352"], 36);
  assert.equal(first.records.filter((record) => record.studentId === "64-12352" && record.status === "inProgress").length, 0);
  assert.equal(first.records.filter((record) => record.studentId === "64-11111" && record.status === "inProgress").length, 8);

  const assigned = first.people.students.filter((student) => student.assignedAdvisorEmail);
  assert.equal(assigned.length, 9);
  assert.equal(first.people.students.filter((student) => student.studentType === "normal" && student.assignedAdvisorEmail).length, 0);
  assert.equal(assigned.every((student) => student.advisorHistory.length === 1 && student.advisorHistory[0].open), true);
});

test("foundation documents satisfy the current mongoose schemas", async () => {
  const { courses, people, terms, records } = buildFoundation();
  const password = `foundation-${Date.now()}`;
  const passwordHash = await bcrypt.hash(password, 10);

  assert.equal(await bcrypt.compare(password, passwordHash), true);

  for (const course of courses) {
    await new Course({
      code: course.code,
      name: course.name,
      creditHours: course.creditHours,
      totalHours: course.totalHours,
      lectureHours: course.lectureHours,
      tutorialHours: course.tutorialHours,
      labHours: course.labHours,
      courseType: course.courseType,
      faculty: course.faculty,
      major: course.major,
      recommendedSemester: course.recommendedSemester,
      curriculum: course.curriculum,
      offeringSeason: course.offeringSeason,
      prerequisites: course.prerequisites,
      active: course.active,
    }).validate();
  }

  for (const user of people.users) {
    const document = {
      fullName: user.fullName,
      email: user.email,
      password: passwordHash,
      role: user.role,
      active: user.active,
      inAdvisingSystem: user.inAdvisingSystem,
      faculty: user.faculty,
    };

    if (user.role === "student") {
      Object.assign(document, {
        studentType: user.studentType,
        studentId: user.studentId,
        major: user.major,
        currentSemester: user.currentSemester,
        studyGroup: user.studyGroup,
        enrollmentStatus: user.enrollmentStatus,
        consecutiveProbationSemesters: user.consecutiveProbationSemesters,
      });
      if (typeof user.gpa === "number") document.gpa = user.gpa;
      if (user.academicStanding) document.academicStanding = user.academicStanding;
      if (user.advisingReason) document.advisingReason = user.advisingReason;
    }

    await new User(document).validate();
  }

  for (const term of terms) {
    await new AcademicTerm({
      academicYear: term.academicYear,
      season: term.season,
      termStart: term.termStart,
      termEnd: term.termEnd,
      teachingStart: term.teachingStart,
      teachingEnd: term.teachingEnd,
      advisingDeadline: term.advisingDeadline,
      swapDeadline: term.swapDeadline,
    }).validate();
  }

  for (const record of records) {
    await new AcademicRecord({
      student: new mongoose.Types.ObjectId(),
      course: new mongoose.Types.ObjectId(),
      courseCode: record.courseCode,
      academicYear: record.academicYear,
      season: record.season,
      semester: record.semester,
      status: record.status,
      creditHours: record.creditHours,
      ...(record.grade ? { grade: record.grade, gradePoints: record.gradePoints } : {}),
    }).validate();
  }
});

test("foundation writing stays behind the safety gate", async () => {
  const blocked = fakeConnection("scheduleDB");
  let inserts = 0;

  await assert.rejects(
    () => writeAcademicFoundation(
      { mode: "init", databaseName: "scheduleDB", mongoUri: SOURCE_URI, password: "foundation-test" },
      { env: {}, connect: async () => blocked, insert: async () => { inserts += 1; } }
    ),
    (error) => error.name === "SeedSafetyError" && error.message === "Refusing to use scheduleDB."
  );
  assert.equal(inserts, 0);

  const dry = await writeAcademicFoundation(
    { mode: "dry-run", databaseName: "scheduleDB_v2" },
    { env: {}, connect: async () => { throw new Error("connect called"); } }
  );
  assert.equal(dry.wrote, false);
  assert.equal(dry.counts.courses, 75);
  assert.equal(dry.counts.users, 28);

  const connection = fakeConnection("scheduleDB_v2");
  let payload = null;
  const written = await writeAcademicFoundation(
    { mode: "init", databaseName: "scheduleDB_v2", mongoUri: SOURCE_URI, password: "foundation-test" },
    {
      env: {},
      connect: async (uri) => {
        assert.equal(readDatabaseName(uri), "scheduleDB_v2");
        return connection;
      },
      insert: async (_connection, documents) => {
        payload = documents;
      },
    }
  );

  assert.equal(written.wrote, true);
  assert.equal(payload.courses.length, 75);
  assert.equal(payload.users.length, 28);
  assert.equal(payload.terms.length, 5);
  assert.equal(payload.records.length, written.counts.records);
  assert.equal(payload.users.some((user) => user.password === "foundation-test" || user.walletBalance !== undefined), false);
  assert.equal(await bcrypt.compare("foundation-test", payload.users[0].password), true);
  assert.equal(connection.closed, true);

  const mismatch = fakeConnection("scheduleDB");
  inserts = 0;
  await assert.rejects(
    () => writeAcademicFoundation(
      { mode: "init", databaseName: "scheduleDB_v2", mongoUri: SOURCE_URI, password: "foundation-test" },
      { env: {}, connect: async () => mismatch, insert: async () => { inserts += 1; } }
    ),
    (error) => error.name === "SeedSafetyError"
  );
  assert.equal(inserts, 0);
  assert.equal(mismatch.closed, true);
});
