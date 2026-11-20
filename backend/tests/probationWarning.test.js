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
const { recordSemesterStanding, sendProbationWarningsForNewTerm } = await import(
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

  const termStarted = (extra = {}) => {
    const day = 86400000, now = Date.now();
    return AcademicTerm.collection.insertOne({
      academicYear: "2026/2027", season: "Winter",
      termStart: new Date(now - day), termEnd: new Date(now + 90 * day),
      teachingStart: new Date(now), teachingEnd: new Date(now + 80 * day),
      advisingDeadline: new Date(now + 5 * day), swapDeadline: new Date(now - day / 2),
      ...extra,
    });
  };

  test("new term: student with 2 consecutive probation terms gets one warning", async () => {
    await makeStudent(1, { consecutiveProbationSemesters: 2 });
    await termStarted();
    await sendProbationWarningsForNewTerm();
    assert.equal(sent.length, 1);
    assert.equal(sent[0].to, "s1@student.guc.edu.eg");
    assert.match(sent[0].text, /termination/);
    await sendProbationWarningsForNewTerm(); // same term again
    assert.equal(sent.length, 1);
  });

  test("students at 1 or 3 terms, or in good standing, get nothing", async () => {
    await makeStudent(2, { consecutiveProbationSemesters: 1 });
    await makeStudent(3, { consecutiveProbationSemesters: 3 });
    await makeStudent(4, { consecutiveProbationSemesters: 2, academicStanding: "Good Academic Standing" });
    await termStarted();
    await sendProbationWarningsForNewTerm();
    assert.equal(sent.length, 0);
  });

  test("a term that has not started yet sends nothing", async () => {
    await makeStudent(5, { consecutiveProbationSemesters: 2 });
    const day = 86400000, now = Date.now();
    await termStarted({ termStart: new Date(now + 10 * day), termEnd: new Date(now + 100 * day),
      teachingStart: new Date(now + 20 * day), teachingEnd: new Date(now + 90 * day),
      advisingDeadline: new Date(now + 30 * day), swapDeadline: new Date(now + 5 * day) });
    await sendProbationWarningsForNewTerm();
    assert.equal(sent.length, 0);
  });

  test("recordSemesterStanding counts probation terms and resets on leaving", async () => {
    const s = await makeStudent(6, { consecutiveProbationSemesters: 1 });
    await recordSemesterStanding(s._id, "Probation");
    assert.equal((await User.findById(s._id)).consecutiveProbationSemesters, 2);
    await recordSemesterStanding(s._id, "Good Academic Standing");
    assert.equal((await User.findById(s._id)).consecutiveProbationSemesters, 0);
  });
});
