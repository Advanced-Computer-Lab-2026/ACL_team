import { after, before, beforeEach, describe, mock, test } from "node:test";
import assert from "node:assert/strict";
import mongoose from "mongoose";
import nodemailer from "nodemailer";
import { MongoMemoryServer } from "mongodb-memory-server";

// Capture emails instead of sending them (must happen before emailService loads)
const sent = [];
mock.method(nodemailer, "createTransport", () => ({
  sendMail: async (mail) => {
    sent.push(mail);
    return {};
  },
}));

const { default: User } = await import("../models/User.js");
const { default: AcademicTerm } = await import("../models/AcademicTerm.js");
const { recordSemesterStanding, recordEndedTermStandings } = await import(
  "../services/probationService.js"
);

describe("probation warning email (Req 118)", { concurrency: false }, () => {
  let mongo;
  before(async () => {
    mongo = await MongoMemoryServer.create();
    await mongoose.connect(mongo.getUri());
  });
  after(async () => {
    await mongoose.disconnect();
    await mongo?.stop();
  });
  beforeEach(async () => {
    sent.length = 0;
    await User.deleteMany({});
    await AcademicTerm.deleteMany({});
  });

  const makeStudent = (n, extra = {}) =>
    User.create({
      fullName: `Student ${n}`,
      email: `s${n}@student.guc.edu.eg`,
      password: "unused",
      role: "student",
      studentType: "advising",
      studentId: `64-9${n}`,
      academicStanding: "Probation",
      ...extra,
    });

  test("1st probation semester: no email", async () => {
    const s = await makeStudent(1);
    await recordSemesterStanding(s._id, "Probation");
    assert.equal(sent.length, 0);
  });

  test("2nd consecutive semester: one warning to the student's email, and only once", async () => {
    const s = await makeStudent(2, { consecutiveProbationSemesters: 1 });
    await recordSemesterStanding(s._id, "Probation");
    assert.equal(sent.length, 1);
    assert.equal(sent[0].to, "s2@student.guc.edu.eg");
    assert.match(sent[0].text, /termination/);
    assert.ok((await User.findById(s._id)).probationWarningSentAt);

    await recordSemesterStanding(s._id, "Probation"); // 3rd
    assert.equal(sent.length, 1);
  });

  test("leaving probation resets the streak", async () => {
    const s = await makeStudent(3, { consecutiveProbationSemesters: 1 });
    await recordSemesterStanding(s._id, "Good Academic Standing");
    assert.equal((await User.findById(s._id)).consecutiveProbationSemesters, 0);
    assert.equal(sent.length, 0);
  });

  test("when a term ends the job warns the student, and only once per term", async () => {
    await makeStudent(4, { consecutiveProbationSemesters: 1 });
    const day = 86400000;
    const now = Date.now();
    await AcademicTerm.collection.insertOne({
      academicYear: "2026/2027",
      season: "Winter",
      termStart: new Date(now - 100 * day),
      termEnd: new Date(now - day),
      teachingStart: new Date(now - 90 * day),
      teachingEnd: new Date(now - 10 * day),
      advisingDeadline: new Date(now - 80 * day),
      swapDeadline: new Date(now - 95 * day),
    });

    await recordEndedTermStandings();
    assert.equal(sent.length, 1);
    await recordEndedTermStandings(); // same term again: nothing
    assert.equal(sent.length, 1);
  });

  test("a term that has not ended is ignored", async () => {
    await makeStudent(5, { consecutiveProbationSemesters: 1 });
    const day = 86400000;
    const now = Date.now();
    await AcademicTerm.collection.insertOne({
      academicYear: "2026/2027",
      season: "Spring",
      termStart: new Date(now - day),
      termEnd: new Date(now + 50 * day),
      teachingStart: new Date(now),
      teachingEnd: new Date(now + 40 * day),
      advisingDeadline: new Date(now + 5 * day),
      swapDeadline: new Date(now - day),
    });
    await recordEndedTermStandings();
    assert.equal(sent.length, 0);
  });
});
