import { after, before, describe, test } from "node:test";
import assert from "node:assert/strict";
import express from "express";
import mongoose from "mongoose";
import { MongoMemoryServer } from "mongodb-memory-server";

import User from "../models/User.js";
import Course from "../models/Course.js";
import AcademicTerm from "../models/AcademicTerm.js";
import AcademicRecord from "../models/AcademicRecord.js";
import GraduationPlan from "../models/GraduationPlan.js";
import StudentSchedule from "../models/StudentSchedule.js";
import DocumentTemplate from "../models/DocumentTemplate.js";
import DocumentType from "../models/DocumentType.js";
import TutorProfile from "../models/TutorProfile.js";
import TutoringSession from "../models/TutoringSession.js";
import documentRoutes from "../routes/documentRoutes.js";
import authenticate from "../middleware/authenticate.js";
import { signToken } from "../services/authService.js";
import { DOCUMENTS } from "../seed/documents/catalogue.js";

/* Feature 4, step 2: the catalogue a student sees, with eligibility checked against the real records. In-memory MongoDB only. */
describe("Official documents - student catalogue", { concurrency: false }, () => {
  let mongo;
  let server;
  let baseUrl;

  async function catalogue(email) {
    const headers = email ? { Authorization: `Bearer ${signToken(await User.findOne({ email }))}` } : {};
    const response = await fetch(`${baseUrl}/api/documents/catalogue`, { headers });
    const text = await response.text();
    return { status: response.status, body: text ? JSON.parse(text) : null };
  }
  const entry = (res, key) => res.body.documents.find((d) => d.key === key);
  const unmet = (doc) => doc.requirements.filter((r) => !r.met).map((r) => r.key);

  const day = 24 * 60 * 60 * 1000;

  before(async () => {
    process.env.JWT_SECRET = process.env.JWT_SECRET || "documents-catalogue-secret";
    mongo = await MongoMemoryServer.create();
    await mongoose.connect(mongo.getUri());

    const advisor = await User.create({ fullName: "Advisor", email: "adv@guc.edu.eg", password: "x", role: "advisor", active: true });
    await User.create({ fullName: "Admin", email: "admin@guc.edu.eg", password: "x", role: "administrator", active: true });
    const [ready, probation, bare] = await User.create([
      { fullName: "Ready Student", email: "ready@student.guc.edu.eg", password: "x", role: "student", studentType: "advising", studentId: "64-80001", gpa: 1.9, academicStanding: "Good Academic Standing", enrollmentStatus: "active", assignedAdvisor: advisor._id, active: true },
      { fullName: "Probation Student", email: "prob@student.guc.edu.eg", password: "x", role: "student", studentType: "advising", studentId: "64-80002", gpa: 3.9, academicStanding: "Probation", enrollmentStatus: "active", assignedAdvisor: advisor._id, active: true },
      { fullName: "New Student", email: "bare@student.guc.edu.eg", password: "x", role: "student", studentType: "normal", studentId: "64-80003", enrollmentStatus: "active", active: true },
    ]);

    const course = await Course.create({ code: "CSEN 603", name: "Software Engineering", creditHours: 4 });
    const term = await AcademicTerm.create({
      academicYear: "2026/2027", season: "Winter",
      termStart: new Date(Date.now() - 30 * day), termEnd: new Date(Date.now() + 90 * day),
      teachingStart: new Date(Date.now() - 20 * day), teachingEnd: new Date(Date.now() + 80 * day),
      advisingDeadline: new Date(Date.now() + 10 * day), swapDeadline: new Date(Date.now() + 20 * day),
    });
    for (const s of [ready, probation]) await StudentSchedule.create({ student: s._id, term: term._id, studentType: "advising", status: "Draft", courses: [course._id] });
    for (const s of [ready, probation]) await AcademicRecord.create({ student: s._id, course: course._id, courseCode: "CSEN 603", academicYear: "2025/2026", season: "Winter", status: "passed", grade: "B", gradePoints: 2.7, creditHours: 4 });
    await GraduationPlan.create({ student: ready._id, advisor: advisor._id, status: "Accepted", assignments: [] });
    // The ready student is also a peer tutor with one completed session (peer tutoring certificate)
    await TutorProfile.create({ student: ready._id, requestedHours: 3, maxHours: 3, courses: [{ course: course._id, courseCode: "CSEN 603", grade: "B", status: "Approved" }] });
    await TutoringSession.create({ tutor: ready._id, learner: probation._id, course: course._id, courseCode: "CSEN 603", topic: "Testing", date: "2026-12-01", period: 1, startsAt: new Date(Date.now() - 3 * day), endsAt: new Date(Date.now() - 3 * day + 90 * 60 * 1000), status: "Completed", completedAt: new Date() });

    await DocumentType.init();
    await DocumentTemplate.init();
    for (const d of DOCUMENTS) {
      const { template, ...config } = d;
      await DocumentTemplate.create({ key: d.key, version: 1, title: template.title, body: template.body });
      await DocumentType.create({ ...config, templateKey: d.key });
    }

    server = express().use(express.json()).use(authenticate).use("/api/documents", documentRoutes).listen(0);
    await new Promise((resolve) => server.once("listening", resolve));
    baseUrl = `http://127.0.0.1:${server.address().port}`;
  });

  after(async () => {
    server?.close();
    await mongoose.disconnect();
    await mongo?.stop();
  });

  test("only a student can open the catalogue", async () => {
    assert.equal((await catalogue()).status, 401);
    assert.equal((await catalogue("admin@guc.edu.eg")).status, 403);
    assert.equal((await catalogue("adv@guc.edu.eg")).status, 403);
  });

  test("a student sees every active document with its fee, how it is issued and how long it lasts", async () => {
    const res = await catalogue("ready@student.guc.edu.eg");
    assert.equal(res.status, 200);
    assert.equal(res.body.documents.length, 7);

    const transcript = entry(res, "official-transcript");
    assert.equal(transcript.fee, 150);
    assert.equal(transcript.free, false);
    assert.equal(transcript.autoIssue, false);
    assert.deepEqual(transcript.approvalFlow, ["coordinator"]);
    assert.equal(entry(res, "enrollment-certificate").free, true);
    assert.equal(entry(res, "enrollment-certificate").autoIssue, true);
    assert.equal(entry(res, "enrollment-certificate").validityDays, 180);
    assert.ok(entry(res, "enrollment-certificate").verifierSees.includes("Student name"));
  });

  test("a student who meets every requirement is told they can request each document", async () => {
    const res = await catalogue("ready@student.guc.edu.eg");
    for (const d of res.body.documents) assert.equal(d.eligible, true, `${d.key} should be available: ${unmet(d)}`);
  });

  test("a student on probation does not qualify for the good standing certificate, and is told why", async () => {
    const res = await catalogue("prob@student.guc.edu.eg");
    const standing = entry(res, "good-standing-certificate");
    assert.equal(standing.eligible, false);
    assert.deepEqual(unmet(standing), ["goodStanding"]);
    assert.match(standing.requirements.find((r) => r.key === "goodStanding").reason, /probation/i);
    // other documents are not affected
    assert.equal(entry(res, "enrollment-certificate").eligible, true);
    assert.equal(entry(res, "official-transcript").eligible, true);
  });

  test("a new student with no registration, grades, advisor or graduation plan fails exactly those requirements", async () => {
    const res = await catalogue("bare@student.guc.edu.eg");
    assert.equal(entry(res, "enrollment-certificate").eligible, true);
    assert.deepEqual(unmet(entry(res, "registration-certificate")), ["registeredThisTerm"]);
    assert.deepEqual(unmet(entry(res, "official-transcript")), ["hasGradedCourses"]);
    assert.deepEqual(unmet(entry(res, "expected-graduation-letter")).sort(), ["acceptedGraduationPlan", "hasAdvisor"]);
    assert.deepEqual(unmet(entry(res, "recommendation-letter")).sort(), ["hasAdvisor", "hasGradedCourses"]);
    assert.deepEqual(unmet(entry(res, "peer-tutoring-certificate")), ["hasTutored"]);
  });

  test("a graduation plan that is not accepted does not count", async () => {
    const bare = await User.findOne({ email: "bare@student.guc.edu.eg" });
    await GraduationPlan.create({ student: bare._id, advisor: bare._id, status: "Submitted", assignments: [] });
    const res = await catalogue("bare@student.guc.edu.eg");
    assert.ok(unmet(entry(res, "expected-graduation-letter")).includes("acceptedGraduationPlan"));
  });

  test("an inactive student account fails the active student rule", async () => {
    await User.updateOne({ email: "bare@student.guc.edu.eg" }, { enrollmentStatus: "inactive" });
    const res = await catalogue("bare@student.guc.edu.eg");
    assert.deepEqual(unmet(entry(res, "enrollment-certificate")), ["activeStudent"]);
    assert.equal(entry(res, "enrollment-certificate").eligible, false);
    await User.updateOne({ email: "bare@student.guc.edu.eg" }, { enrollmentStatus: "active" });
  });

  test("a hidden document and a document without wording are not offered", async () => {
    await DocumentType.updateOne({ key: "enrollment-certificate" }, { active: false });
    await DocumentTemplate.updateOne({ key: "recommendation-letter" }, { active: false });
    const res = await catalogue("ready@student.guc.edu.eg");
    assert.equal(entry(res, "enrollment-certificate"), undefined);
    assert.equal(entry(res, "recommendation-letter"), undefined);
    assert.equal(res.body.documents.length, 5);
    await DocumentType.updateOne({ key: "enrollment-certificate" }, { active: true });
    await DocumentTemplate.updateOne({ key: "recommendation-letter" }, { active: true });
  });

  test("a change by the Administrator shows up in the catalogue straight away", async () => {
    await DocumentType.updateOne({ key: "good-standing-certificate" }, { fee: 75 });
    assert.equal(entry(await catalogue("ready@student.guc.edu.eg"), "good-standing-certificate").fee, 75);
  });
});
