import { after, before, beforeEach, describe, test } from "node:test";
import assert from "node:assert/strict";
import mongoose from "mongoose";
import { MongoMemoryServer } from "mongodb-memory-server";

import AcademicRecord from "../models/AcademicRecord.js";
import AcademicTerm from "../models/AcademicTerm.js";
import Slot from "../models/Slot.js";
import StudentSchedule from "../models/StudentSchedule.js";
import { parseCairoDate } from "../utils/cairoTime.js";
import Course from "../models/Course.js";
import Notification from "../models/Notification.js";
import TutorProfile from "../models/TutorProfile.js";
import TutoringSession from "../models/TutoringSession.js";
import User from "../models/User.js";
import { evaluateEligibility } from "../services/documentEligibilityService.js";
import {
  TutoringError,
  applyToTutor,
  assignTutoring,
  closeAssignment,
  getStudentTutoring,
  getTutoringOverview,
  inviteTutor,
  listTutorCandidates,
  listMyAssignments,
  notifyOverdueAssignments,
  bookSession,
  cancelSession,
  clearLowRatingFlag,
  closeTutoringSessions,
  confirmSession,
  listTutoringAttention,
  rateSession,
  decideTutorCourse,
  getMySuggestions,
  getTutorAvailability,
  listMySessions,
  listSessionMessages,
  sendSessionMessage,
  listMessageThreads,
  getMessageThread,
  listTutors,
  respondToSession,
  sendTutoringReminders,
  getMyTutorContext,
  listTutorApplications,
  setTutorHours,
  tutoringCertificateFacts,
} from "../services/peerTutoringService.js";

// Sprint 3 - Peer tutoring

let mongo;
let fx;

async function expectError(promise, code) {
  await assert.rejects(promise, (error) => {
    assert.ok(error instanceof TutoringError, `expected TutoringError, got ${error}`);
    assert.equal(error.code, code);
    return true;
  });
}

async function createFixtures() {
  const [csen301, math301, csen401] = await Course.create([
    { code: "CSEN 301", name: "Data Structures", creditHours: 4, curriculum: [{ major: "CS", semester: 3 }] },
    { code: "MATH 301", name: "Discrete Math", creditHours: 4, curriculum: [{ major: "CS", semester: 3 }] },
    { code: "CSEN 401", name: "Computer Programming Lab", creditHours: 4, curriculum: [{ major: "CS", semester: 4 }] },
  ]);

  const coordinator = await User.create({ fullName: "Coord", email: "coord@guc.edu.eg", password: "x", role: "coordinator" });
  const student = (studentId, fullName, extra = {}) => ({
    fullName,
    email: `${studentId}@student.guc.edu.eg`,
    password: "x",
    role: "student",
    studentType: "normal",
    studentId,
    major: "CS",
    currentSemester: 5,
    ...extra,
  });
  const [strong, weak, probation] = await User.create([
    student("64-1", "Laila Strong", { gpa: 1.3 }),
    student("64-2", "Youssef Weak", { gpa: 3.2 }),
    student("64-3", "Omar Probation", { gpa: 1.7, academicStanding: "Probation" }),
  ]);

  const record = (who, course, grade, status = "passed", gradePoints = 1.0) => ({
    student: who._id,
    course: course._id,
    courseCode: course.code,
    academicYear: "2025/2026",
    season: "Winter",
    status,
    grade,
    gradePoints,
    creditHours: 4,
  });
  await AcademicRecord.create([
    record(strong, csen301, "A"),
    record(strong, math301, "B+", "passed", 1.7),
    record(strong, csen401, "C", "passed", 2.7),
    record(weak, csen301, "D", "passed", 4.0),
    record(probation, csen301, "A"),
  ]);

  return { coordinator, strong, weak, probation };
}

describe("Peer tutoring - steps 1 and 2", () => {
  before(async () => {
    mongo = await MongoMemoryServer.create();
    await mongoose.connect(mongo.getUri());
  });

  beforeEach(async () => {
    await mongoose.connection.db.dropDatabase();
    fx = await createFixtures();
  });

  test("a strong student can tutor only the courses with an A or B", async () => {
    const context = await getMyTutorContext(fx.strong);
    assert.equal(context.eligibility.allowed, true);
    assert.deepEqual(
      context.eligibility.eligibleCourses.map((c) => `${c.code}:${c.grade}`),
      ["CSEN 301:A", "MATH 301:B+"]
    );
    assert.equal(context.profile, null);
  });

  test("a weak GPA or probation blocks tutoring", async () => {
    const weak = await getMyTutorContext(fx.weak);
    assert.equal(weak.eligibility.allowed, false);
    assert.match(weak.eligibility.reasons[0], /GPA/);

    const probation = await getMyTutorContext(fx.probation);
    assert.equal(probation.eligibility.allowed, false);
    assert.match(probation.eligibility.reasons[0], /probation/);
    await expectError(applyToTutor(fx.probation, { courseCodes: ["CSEN 301"], intro: "Hi" }), "NOT_ELIGIBLE");
  });

  test("applying sends the courses to the coordinator as pending", async () => {
    const profile = await applyToTutor(fx.strong, { courseCodes: ["CSEN 301", "MATH 301"], intro: "Happy to help", weeklyHours: 3 });
    assert.deepEqual(profile.courses.map((c) => c.status), ["Pending", "Pending"]);
    assert.equal(profile.requestedHours, 3);
    assert.equal(await Notification.countDocuments({ recipient: fx.coordinator._id, type: "tutorApplication" }), 1);

    await expectError(applyToTutor(fx.strong, { courseCodes: ["CSEN 301"], intro: "Again" }), "ALREADY_APPLIED");
    await expectError(applyToTutor(fx.strong, { courseCodes: ["CSEN 401"], intro: "C grade" }), "COURSE_NOT_ELIGIBLE");
    await expectError(applyToTutor(fx.strong, { courseCodes: [], intro: "x" }), "NO_COURSES");
  });

  test("the coordinator approves per course, sets the limit, and the student is told", async () => {
    const applied = await applyToTutor(fx.strong, { courseCodes: ["CSEN 301", "MATH 301"], intro: "Happy to help", weeklyHours: 4 });

    const list = await listTutorApplications(fx.coordinator, { status: "Pending" });
    assert.equal(list.length, 1);

    await expectError(decideTutorCourse(fx.coordinator, applied.id, "CSEN 301", { decision: "approve", maxHours: 5 }), "INVALID_HOURS");
    const approved = await decideTutorCourse(fx.coordinator, applied.id, "CSEN 301", { decision: "approve", maxHours: 2 });
    assert.equal(approved.maxHours, 2);
    assert.equal(approved.courses.find((c) => c.code === "CSEN 301").status, "Approved");

    await expectError(decideTutorCourse(fx.coordinator, applied.id, "MATH 301", { decision: "reject" }), "NOTE_REQUIRED");
    const rejected = await decideTutorCourse(fx.coordinator, applied.id, "MATH 301", { decision: "reject", note: "Enough tutors" });
    assert.equal(rejected.courses.find((c) => c.code === "MATH 301").status, "Rejected");
    await expectError(decideTutorCourse(fx.coordinator, applied.id, "CSEN 301", { decision: "reject", note: "x" }), "ALREADY_DECIDED");

    assert.equal(await Notification.countDocuments({ recipient: fx.strong._id, type: "tutorApplicationDecision" }), 2);
    assert.equal((await listTutorApplications(fx.coordinator, { status: "Pending" })).length, 0);

    // After a rejection the student may apply for that course again
    const again = await applyToTutor(fx.strong, { courseCodes: ["MATH 301"], intro: "More time now", weeklyHours: 4 });
    assert.equal(again.courses.find((c) => c.code === "MATH 301").status, "Pending");

    const hours = await setTutorHours(fx.coordinator, applied.id, { maxHours: 3 });
    assert.equal(hours.maxHours, 3);
    assert.equal(await TutorProfile.countDocuments(), 1);
  });

  test("only the coordinator can review", async () => {
    await expectError(listTutorApplications(fx.strong), "FORBIDDEN");
    await expectError(getMyTutorContext(fx.coordinator), "FORBIDDEN");
  });
});

/* ----------------------------------------------------------------- Part 2 */

describe("Peer tutoring - steps 3 and 5", () => {
  // Sunday 13 Dec 2026, 06:00 in Cairo
  const NOW = new Date(parseCairoDate("2026-12-13").getTime() + 6 * 60 * 60 * 1000);
  let p2;

  before(async () => {
    if (mongoose.connection.readyState !== 1) {
      mongo = await MongoMemoryServer.create();
      await mongoose.connect(mongo.getUri());
    }
  });

  beforeEach(async () => {
    await mongoose.connection.db.dropDatabase();
    fx = await createFixtures();
    const term = await AcademicTerm.create({
      academicYear: "2026/2027",
      season: "Winter",
      termStart: new Date("2026-09-19"),
      termEnd: new Date("2027-01-31"),
      teachingStart: new Date("2026-10-03"),
      teachingEnd: new Date("2027-01-14"),
      advisingDeadline: new Date("2026-12-31"),
      swapDeadline: new Date("2026-12-31"),
    });
    const csen301 = await Course.findOne({ code: "CSEN 301" });
    const slot = (day, startTime, endTime) => ({
      offering: new mongoose.Types.ObjectId(),
      course: csen301._id,
      term: term._id,
      type: "Lecture",
      groupNumber: 1,
      day,
      startTime,
      endTime,
      room: "C3.201",
      maxCapacity: 50,
    });
    const [learnerClass, tutorClass] = await Slot.create([slot("Sunday", "10:00", "11:30"), slot("Sunday", "13:45", "15:15")]);

    // Laila tutors CSEN 301 (2 hours a week = 1 session); Youssef failed it
    const applied = await applyToTutor(fx.strong, { courseCodes: ["CSEN 301"], intro: "Hi", weeklyHours: 3 });
    await decideTutorCourse(fx.coordinator, applied.id, "CSEN 301", { decision: "approve", maxHours: 3 });
    const csen301Record = await AcademicRecord.findOne({ student: fx.weak._id });
    csen301Record.status = "failed";
    csen301Record.grade = "F";
    csen301Record.gradePoints = 5;
    await csen301Record.save();

    const [other] = await User.create([
      { fullName: "Mona Other", email: "64-4@student.guc.edu.eg", password: "x", role: "student", studentType: "normal", studentId: "64-4", major: "CS" },
    ]);
    await StudentSchedule.create([
      { student: fx.weak._id, term: term._id, studentType: "advising", status: "Draft", slots: [learnerClass._id] },
      { student: fx.strong._id, term: term._id, studentType: "normal", status: "Schedule Assigned", slots: [tutorClass._id] },
    ]);
    p2 = { term, other };
  });

  const sunday = (availability) => availability.days.find((d) => d.date === "2026-12-13");

  test("a learner who failed a course is told tutors are available", async () => {
    const { suggestions } = await getMySuggestions(fx.weak);
    assert.deepEqual(suggestions.map((s) => `${s.code}:${s.reason}:${s.tutors}`), ["CSEN 301:Failed:1"]);

    const { tutors, courses } = await listTutors(fx.weak, { course: "CSEN 301" });
    assert.equal(tutors.length, 1);
    assert.equal(tutors[0].fullName, "Laila Strong");
    assert.equal(tutors[0].sessionsPerWeek, 2);
    assert.deepEqual(courses.map((c) => c.code), ["CSEN 301"]);

    // A tutor does not see themselves
    assert.equal((await listTutors(fx.strong, {})).tutors.length, 0);
  });

  test("availability leaves out both students' classes and past times", async () => {
    const availability = await getTutorAvailability(fx.weak, fx.strong._id, "CSEN 301", NOW);
    assert.ok(!availability.days.some((d) => d.weekday === "Friday"));
    const periods = sunday(availability).periods;
    assert.equal(periods[0].free, true); // 08:15
    assert.match(periods[1].reason, /You have CSEN 301/); // the learner's 10:00 class
    assert.equal(periods[3].reason, "Tutor has a class"); // the tutor's 13:45 class
    assert.equal(periods[4].free, true);

    const tooSoon = await getTutorAvailability(fx.weak, fx.strong._id, "CSEN 301", new Date(NOW.getTime() + 2 * 60 * 60 * 1000));
    assert.equal(sunday(tooSoon).periods[0].reason, "Too soon");

    await expectError(getTutorAvailability(fx.weak, fx.strong._id, "MATH 301", NOW), "NOT_A_TUTOR");
  });

  test("booking, accepting, the weekly limit, cancelling and reminders", async () => {
    await expectError(bookSession(fx.weak, { tutorId: fx.strong._id, courseCode: "CSEN 301", date: "2026-12-13", period: 2, topic: "Trees" }, NOW), "TIME_NOT_FREE");
    await expectError(bookSession(fx.weak, { tutorId: fx.strong._id, courseCode: "CSEN 301", date: "2026-12-13", period: 1 }, NOW), "TOPIC_REQUIRED");

    const first = await bookSession(fx.weak, { tutorId: fx.strong._id, courseCode: "CSEN 301", date: "2026-12-13", period: 1, topic: "Trees" }, NOW);
    assert.equal(first.status, "Requested");
    assert.equal(await Notification.countDocuments({ recipient: fx.strong._id, type: "tutoringRequest" }), 1);

    // A pending request already holds the time: the learner sees their session,
    // anyone else sees the tutor as booked
    assert.equal(sunday(await getTutorAvailability(fx.weak, fx.strong._id, "CSEN 301", NOW)).periods[0].reason, "You have a session");
    assert.equal(sunday(await getTutorAvailability(p2.other, fx.strong._id, "CSEN 301", NOW)).periods[0].reason, "Tutor is booked");
    await expectError(
      bookSession(p2.other, { tutorId: fx.strong._id, courseCode: "CSEN 301", date: "2026-12-13", period: 1, topic: "Graphs" }, NOW),
      "TIME_NOT_FREE"
    );
    const second = await bookSession(p2.other, { tutorId: fx.strong._id, courseCode: "CSEN 301", date: "2026-12-13", period: 5, topic: "Graphs" }, NOW);

    await expectError(respondToSession(fx.weak, first.id, { decision: "accept" }, NOW), "FORBIDDEN");
    const accepted = await respondToSession(fx.strong, first.id, { decision: "accept" }, NOW);
    assert.equal(accepted.status, "Accepted");
    const declined = await respondToSession(fx.strong, second.id, { decision: "decline", note: "Busy that day" }, NOW);
    assert.equal(declined.status, "Declined");
    assert.equal((await listMySessions(p2.other)).sessions[0].responseNote, "Busy that day");
    await bookSession(p2.other, { tutorId: fx.strong._id, courseCode: "CSEN 301", date: "2026-12-14", period: 1, topic: "Graphs" }, NOW);

    // 3 hours a week = 2 sessions, and two are already used this week
    const full = await getTutorAvailability(fx.weak, fx.strong._id, "CSEN 301", NOW);
    assert.equal(sunday(full).periods[4].reason, "Tutor's week is full");
    // Next week is open again
    assert.equal(full.days.find((d) => d.date === "2026-12-20").periods[0].free, true);

    // Reminder within 24 hours, sent once
    assert.equal(await sendTutoringReminders(NOW), 1);
    assert.equal(await sendTutoringReminders(NOW), 0);
    assert.equal(await Notification.countDocuments({ type: "tutoringReminder" }), 2);

    const cancelled = await cancelSession(fx.weak, first.id, { note: "Exam moved" }, NOW);
    assert.equal(cancelled.status, "Cancelled");
    assert.equal(await Notification.countDocuments({ recipient: fx.strong._id, type: "tutoringCancelled" }), 1);
    await expectError(cancelSession(fx.weak, first.id, {}, NOW), "NOT_OPEN");
  });
});

/* ----------------------------------------------------------------- Part 3 */

describe("Peer tutoring - steps 6 and 7", () => {
  const HOUR = 60 * 60 * 1000;
  let csen301;
  let profileId;

  before(async () => {
    if (mongoose.connection.readyState !== 1) {
      mongo = await MongoMemoryServer.create();
      await mongoose.connect(mongo.getUri());
    }
  });

  beforeEach(async () => {
    await mongoose.connection.db.dropDatabase();
    fx = await createFixtures();
    csen301 = await Course.findOne({ code: "CSEN 301" });
    const applied = await applyToTutor(fx.strong, { courseCodes: ["CSEN 301"], intro: "Hi", weeklyHours: 3 });
    await decideTutorCourse(fx.coordinator, applied.id, "CSEN 301", { decision: "approve" });
    profileId = applied.id;
  });

  // An accepted session that started hoursAgo hours ago (1.5 hours long)
  const pastSession = (hoursAgo, extra = {}) => {
    const startsAt = new Date(Date.now() - hoursAgo * HOUR);
    return TutoringSession.create({
      tutor: fx.strong._id,
      learner: fx.weak._id,
      course: csen301._id,
      courseCode: "CSEN 301",
      topic: "Trees",
      date: "2026-12-01",
      period: 1,
      startsAt,
      endsAt: new Date(startsAt.getTime() + 1.5 * HOUR),
      status: "Accepted",
      ...extra,
    });
  };

  test("both sides confirm, the session is completed, rated and the hours are logged", async () => {
    const future = await pastSession(-5);
    await expectError(confirmSession(fx.weak, future._id, { held: true }), "NOT_ENDED");

    const session = await pastSession(3);
    const mine = (await listMySessions(fx.weak)).sessions.find((s) => s.id === String(session._id));
    assert.equal(mine.can.confirm, true);

    const half = await confirmSession(fx.weak, session._id, { held: true });
    assert.equal(half.status, "Accepted");
    assert.equal(half.can.confirm, false);
    await expectError(confirmSession(fx.weak, session._id, { held: true }), "ALREADY_CONFIRMED");
    await expectError(rateSession(fx.weak, session._id, { rating: 5 }), "NOT_COMPLETED");

    const done = await confirmSession(fx.strong, session._id, { held: true });
    assert.equal(done.status, "Completed");
    assert.equal(await Notification.countDocuments({ recipient: fx.weak._id, type: "tutoringRate" }), 1);
    assert.equal(await Notification.countDocuments({ recipient: fx.strong._id, type: "tutoringHours" }), 1);

    await expectError(rateSession(fx.strong, session._id, { rating: 5 }), "FORBIDDEN");
    await expectError(rateSession(fx.weak, session._id, { rating: 2 }), "COMMENT_REQUIRED");
    const rated = await rateSession(fx.weak, session._id, { rating: 4, comment: "Clear explanations" });
    assert.equal(rated.rating, 4);
    assert.equal(rated.can.rate, false);
    await expectError(rateSession(fx.weak, session._id, { rating: 5 }), "ALREADY_RATED");

    const { record } = await getMyTutorContext(fx.strong);
    assert.deepEqual([record.sessions, record.hours, record.rating], [1, 1.5, 4]);
    assert.equal(record.recent[0].comment, "Clear explanations");
  });

  test("the tutoring certificate needs a completed session and shows the record", async () => {
    const check = async (student) => (await evaluateEligibility(student, ["hasTutored"]))[0].met;
    // Approved but nothing completed yet
    assert.equal(await check(fx.strong), false);

    const session = await pastSession(3);
    await confirmSession(fx.weak, session._id, { held: true });
    await confirmSession(fx.strong, session._id, { held: true });
    await rateSession(fx.weak, session._id, { rating: 5 });
    assert.equal(await check(fx.strong), true);
    assert.equal(await check(fx.weak), false);

    const facts = await tutoringCertificateFacts(fx.strong._id);
    assert.equal(facts.tutoringCourses, `CSEN 301 (${csen301.name})`);
    assert.deepEqual([facts.tutoringSessions, facts.tutoringHours], ["1", "1.5"]);
    assert.equal(facts.tutoringRating, "5 out of 5 from 1 rating");
  });

  test("two no-shows are reported to the coordinator", async () => {
    const first = await pastSession(30);
    await confirmSession(fx.strong, first._id, { held: false });
    const missed = await confirmSession(fx.weak, first._id, { held: true });
    assert.equal(missed.status, "No-show");
    assert.equal(missed.noShowBy, "me");
    assert.equal(await Notification.countDocuments({ type: "tutoringNoShowAlert" }), 0);

    // Only the tutor answers; after 48 hours that answer decides alone
    const second = await pastSession(60);
    await confirmSession(fx.strong, second._id, { held: false });
    const result = await closeTutoringSessions();
    assert.equal(result.settled, 1);
    assert.equal((await TutoringSession.findById(second._id)).status, "No-show");
    assert.equal(await Notification.countDocuments({ recipient: fx.coordinator._id, type: "tutoringNoShowAlert" }), 1);

    const attention = await listTutoringAttention(fx.coordinator);
    assert.equal(attention.noShows.length, 1);
    assert.equal(attention.noShows[0].student.fullName, "Youssef Weak");
    assert.equal(attention.noShows[0].count, 2);
  });

  test("the tutor and the learner can message each other once the session is accepted", async () => {
    const requested = await pastSession(-5, { status: "Requested" });
    await expectError(sendSessionMessage(fx.weak, requested._id, { body: "Hi" }), "MESSAGING_CLOSED");

    const session = await pastSession(-5);
    await expectError(sendSessionMessage(fx.probation, session._id, { body: "Hi" }), "FORBIDDEN");
    await expectError(sendSessionMessage(fx.weak, session._id, { body: "   " }), "MESSAGE_REQUIRED");
    await expectError(sendSessionMessage(fx.weak, session._id, { body: "x".repeat(1001) }), "MESSAGE_TOO_LONG");

    const first = await sendSessionMessage(fx.weak, session._id, { body: "Can we meet in C7.201?" });
    assert.equal(first.mine, true);
    await sendSessionMessage(fx.weak, session._id, { body: "I will bring the sheet" });
    // one unread notification per thread, not one per message
    assert.equal(await Notification.countDocuments({ recipient: fx.strong._id, type: "tutoringMessage" }), 1);

    const tutorView = (await listMySessions(fx.strong)).sessions.find((s) => s.id === String(session._id));
    assert.deepEqual(tutorView.messages, { total: 2, unread: 2 });
    assert.equal(tutorView.can.message, true);

    const thread = await listSessionMessages(fx.strong, session._id);
    assert.deepEqual(thread.messages.map((m) => m.mine), [false, false]);
    assert.equal(thread.canMessage, true);
    const after = (await listMySessions(fx.strong)).sessions.find((s) => s.id === String(session._id));
    assert.equal(after.messages.unread, 0);
    assert.equal(await Notification.countDocuments({ recipient: fx.strong._id, type: "tutoringMessage", read: false }), 0);

    await sendSessionMessage(fx.strong, session._id, { body: "Sure, see you there" });
    assert.equal((await listSessionMessages(fx.weak, session._id)).messages[0].readAt !== null, true);

    // The coordinator reads the thread without marking anything as read, and students cannot
    await expectError(listMessageThreads(fx.weak), "FORBIDDEN");
    await sendSessionMessage(fx.weak, session._id, { body: "Thanks!" });
    const { threads } = await listMessageThreads(fx.coordinator, { q: "csen 301" });
    assert.equal(threads.length, 1);
    assert.equal(threads[0].messages, 4);
    assert.equal((await listMessageThreads(fx.coordinator, { q: "nobody" })).threads.length, 0);
    const review = await getMessageThread(fx.coordinator, session._id);
    assert.deepEqual(review.messages.map((m) => m.from), ["learner", "learner", "tutor", "learner"]);
    const stillUnread = (await listMySessions(fx.strong)).sessions.find((s) => s.id === String(session._id));
    assert.equal(stillUnread.messages.unread, 1);

    // Read-only some days after the session
    const old = await pastSession(24 * 5);
    await expectError(sendSessionMessage(fx.weak, old._id, { body: "Thanks" }), "MESSAGING_CLOSED");
    assert.equal((await listSessionMessages(fx.weak, old._id)).canMessage, false);
  });

  test("the job closes unanswered requests and asks both sides to confirm", async () => {
    const request = await pastSession(1, { status: "Requested" });
    const ended = await pastSession(2);
    const result = await closeTutoringSessions();
    assert.deepEqual([result.expired, result.asked, result.settled], [1, 1, 0]);
    assert.equal((await TutoringSession.findById(request._id)).status, "Declined");
    assert.equal(await Notification.countDocuments({ type: "tutoringConfirm" }), 2);
    assert.equal((await closeTutoringSessions()).asked, 0);
    assert.equal((await TutoringSession.findById(ended._id)).status, "Accepted");
  });

  test("low ratings flag the tutor until the coordinator follows up", async () => {
    for (const [i, rating] of [2, 3, 2].entries()) {
      const session = await pastSession(5 + i * 2, { status: "Completed", completedAt: new Date() });
      await rateSession(fx.weak, session._id, { rating, comment: "Hard to follow" });
    }
    assert.ok((await TutorProfile.findById(profileId)).lowRatingFlaggedAt);
    assert.equal(await Notification.countDocuments({ recipient: fx.coordinator._id, type: "tutorLowRating" }), 1);

    const attention = await listTutoringAttention(fx.coordinator);
    assert.equal(attention.lowRated.length, 1);
    assert.equal(attention.lowRated[0].recentAverage, 2.3);

    await expectError(listTutoringAttention(fx.strong), "FORBIDDEN");
    await clearLowRatingFlag(fx.coordinator, profileId, { note: "Let's talk about pacing" });
    assert.equal((await TutorProfile.findById(profileId)).lowRatingFlaggedAt, undefined);
    // The tutor sees the coordinator's message on their tutoring page
    assert.equal((await TutorProfile.findById(profileId)).followUp.note, "Let's talk about pacing");
    assert.equal((await listTutoringAttention(fx.coordinator)).lowRated.length, 0);
  });
});

/* ----------------------------------------------------------------- Part 4 */

describe("Peer tutoring - step 4", () => {
  const HOUR = 60 * 60 * 1000;
  let advisor;
  let otherAdvisor;
  let csen301;

  before(async () => {
    if (mongoose.connection.readyState !== 1) {
      mongo = await MongoMemoryServer.create();
      await mongoose.connect(mongo.getUri());
    }
  });

  beforeEach(async () => {
    await mongoose.connection.db.dropDatabase();
    fx = await createFixtures();
    csen301 = await Course.findOne({ code: "CSEN 301" });
    [advisor, otherAdvisor] = await User.create([
      { fullName: "Sara Advisor", email: "sara@guc.edu.eg", password: "x", role: "advisor" },
      { fullName: "Other Advisor", email: "other@guc.edu.eg", password: "x", role: "advisor" },
    ]);
    await User.updateOne({ _id: fx.weak._id }, { assignedAdvisor: advisor._id });
    await AcademicRecord.updateOne({ student: fx.weak._id }, { status: "failed", grade: "F", gradePoints: 5 });
    const applied = await applyToTutor(fx.strong, { courseCodes: ["CSEN 301"], intro: "Hi", weeklyHours: 3 });
    await decideTutorCourse(fx.coordinator, applied.id, "CSEN 301", { decision: "approve" });
  });

  const completedSession = async (hoursAgo, status = "Accepted") => {
    const startsAt = new Date(Date.now() - hoursAgo * HOUR);
    return TutoringSession.create({
      tutor: fx.strong._id,
      learner: fx.weak._id,
      course: csen301._id,
      courseCode: "CSEN 301",
      date: "2026-12-01",
      period: 1,
      startsAt,
      endsAt: new Date(startsAt.getTime() + 1.5 * HOUR),
      status,
    });
  };

  test("the advisor sees the courses with tutors and assigns tutoring to their own student", async () => {
    const view = await getStudentTutoring(advisor, fx.weak._id);
    assert.equal(view.canAssign, true);
    assert.deepEqual(view.courses.map((c) => `${c.code}:${c.reason}:${c.tutors}`), ["CSEN 301:Failed:1"]);

    await expectError(getStudentTutoring(otherAdvisor, fx.weak._id), "NOT_YOUR_STUDENT");
    await expectError(assignTutoring(fx.coordinator, fx.weak._id, { courseCode: "CSEN 301", targetSessions: 2 }), "FORBIDDEN");
    await expectError(assignTutoring(advisor, fx.weak._id, { courseCode: "MATH 301", targetSessions: 2 }), "NO_TUTORS");
    await expectError(assignTutoring(advisor, fx.weak._id, { courseCode: "CSEN 301", targetSessions: 0 }), "INVALID_TARGET");

    const assignment = await assignTutoring(advisor, fx.weak._id, { courseCode: "CSEN 301", targetSessions: 2, note: "Before the final" });
    assert.equal(assignment.state, "In progress");
    assert.deepEqual([assignment.progress.completed, assignment.targetSessions], [0, 2]);
    assert.equal(await Notification.countDocuments({ recipient: fx.weak._id, type: "tutoringAssigned" }), 1);
    await expectError(assignTutoring(advisor, fx.weak._id, { courseCode: "CSEN 301", targetSessions: 3 }), "ALREADY_ASSIGNED");

    // The coordinator can look but not assign
    assert.equal((await getStudentTutoring(fx.coordinator, fx.weak._id)).canAssign, false);
    assert.equal((await listMyAssignments(fx.weak)).assignments.length, 1);
  });

  test("completed sessions count towards the target and the advisor is told", async () => {
    await assignTutoring(advisor, fx.weak._id, { courseCode: "CSEN 301", targetSessions: 2 });

    const first = await completedSession(3);
    await confirmSession(fx.weak, first._id, { held: true });
    await confirmSession(fx.strong, first._id, { held: true });
    let [mine] = (await listMyAssignments(fx.weak)).assignments;
    assert.equal(mine.progress.completed, 1);

    // A missed session is reported to the advisor
    const missed = await completedSession(6);
    await confirmSession(fx.strong, missed._id, { held: false });
    await confirmSession(fx.weak, missed._id, { held: true });
    assert.equal(await Notification.countDocuments({ recipient: advisor._id, type: "tutoringAssignmentMissed" }), 1);

    const second = await completedSession(9);
    await confirmSession(fx.weak, second._id, { held: true });
    await confirmSession(fx.strong, second._id, { held: true });
    [mine] = (await listMyAssignments(fx.weak)).assignments;
    assert.equal(mine.state, "Completed");
    assert.deepEqual([mine.progress.completed, mine.progress.missed], [2, 1]);
    assert.equal(await Notification.countDocuments({ recipient: advisor._id, type: "tutoringAssignmentDone" }), 1);

    // Done: the advisor may assign the course again
    await assignTutoring(advisor, fx.weak._id, { courseCode: "CSEN 301", targetSessions: 1 });
  });

  test("closing an assignment and the overdue reminder", async () => {
    const assignment = await assignTutoring(advisor, fx.weak._id, { courseCode: "CSEN 301", targetSessions: 3, dueDate: "2099-01-01" });
    const booked = await completedSession(12);
    await expectError(closeAssignment(otherAdvisor, assignment.id), "NOT_YOUR_STUDENT");
    const closed = await closeAssignment(advisor, assignment.id, { note: "Passed the makeup" });
    assert.equal(closed.state, "Closed");
    assert.equal(await Notification.countDocuments({ recipient: fx.weak._id, type: "tutoringAssignmentClosed" }), 1);
    assert.equal((await listMyAssignments(fx.weak)).assignments.length, 0);
    // The session booked for it shows why the tutoring ended
    const mine = (await listMySessions(fx.weak)).sessions.find((s) => s.id === String(booked._id));
    assert.equal(mine.closedTutoring.note, "Passed the makeup");

    const due = await assignTutoring(advisor, fx.weak._id, { courseCode: "CSEN 301", targetSessions: 3, dueDate: "2099-01-01" });
    assert.equal(await notifyOverdueAssignments(new Date("2099-01-03")), 1);
    assert.equal(await notifyOverdueAssignments(new Date("2099-01-04")), 0);
    const view = await getStudentTutoring(advisor, fx.weak._id, new Date("2099-01-03"));
    assert.equal(view.assignments.find((a) => a.id === due.id).state, "Overdue");
  });
});

/* ----------------------------------------------------------------- Part 5 */

describe("Peer tutoring - step 8", () => {
  let csen301;

  before(async () => {
    if (mongoose.connection.readyState !== 1) {
      mongo = await MongoMemoryServer.create();
      await mongoose.connect(mongo.getUri());
    }
  });

  after(async () => {
    await mongoose.disconnect();
    await mongo.stop();
  });

  beforeEach(async () => {
    await mongoose.connection.db.dropDatabase();
    fx = await createFixtures();
    csen301 = await Course.findOne({ code: "CSEN 301" });
    const applied = await applyToTutor(fx.strong, { courseCodes: ["CSEN 301", "MATH 301"], intro: "Hi", weeklyHours: 3 });
    await decideTutorCourse(fx.coordinator, applied.id, "CSEN 301", { decision: "approve" });
  });

  test("demand vs supply, totals and top tutors", async () => {
    await AcademicRecord.updateOne({ student: fx.weak._id }, { status: "failed", grade: "F", gradePoints: 5 });
    const startsAt = new Date(Date.now() - 48 * 60 * 60 * 1000);
    await TutoringSession.create({
      tutor: fx.strong._id, learner: fx.weak._id, course: csen301._id, courseCode: "CSEN 301", date: "2026-12-01", period: 1,
      startsAt, endsAt: new Date(startsAt.getTime() + 90 * 60 * 1000), status: "Completed", rating: 4,
    });

    const overview = await getTutoringOverview(fx.coordinator);
    const row = overview.courses.find((c) => c.code === "CSEN 301");
    assert.deepEqual([row.needing, row.tutors, row.state], [1, 1, "Covered"]);
    assert.equal(overview.courses.find((c) => c.code === "MATH 301").pending, 1);
    assert.deepEqual([overview.totals.tutors, overview.totals.pendingApplications, overview.totals.hours, overview.totals.rating], [1, 1, 1.5, 4]);
    assert.equal(overview.topTutors[0].fullName, "Laila Strong");
    assert.equal(overview.topTutors[0].learners, 1);
    await expectError(getTutoringOverview(fx.strong), "FORBIDDEN");
  });

  test("impact compares retakes with and without tutoring", async () => {
    const term = (season, termStart, termEnd) => ({
      academicYear: "2025/2026", season, termStart: new Date(termStart), termEnd: new Date(termEnd),
      teachingStart: new Date(termStart), teachingEnd: new Date(termEnd), advisingDeadline: new Date(termStart), swapDeadline: new Date(termStart),
    });
    await AcademicTerm.create([term("Winter", "2025-09-20", "2026-01-31"), term("Spring", "2026-02-01", "2026-06-30")]);
    const [a, b] = await User.create([
      { fullName: "Tutored", email: "t@student.guc.edu.eg", password: "x", role: "student", studentId: "64-10" },
      { fullName: "Alone", email: "a@student.guc.edu.eg", password: "x", role: "student", studentId: "64-11" },
    ]);
    const rec = (who, season, status, grade, gradePoints) => ({
      student: who._id, course: csen301._id, courseCode: "CSEN 301", academicYear: "2025/2026", season, status, grade, gradePoints, creditHours: 4,
    });
    await AcademicRecord.create([
      rec(a, "Winter", "failed", "F", 5), rec(a, "Spring", "passed", "B", 2),
      rec(b, "Winter", "failed", "F", 5), rec(b, "Spring", "failed", "F", 5),
    ]);
    const startsAt = new Date("2026-03-10T08:15:00Z");
    await TutoringSession.create({
      tutor: fx.strong._id, learner: a._id, course: csen301._id, courseCode: "CSEN 301", date: "2026-03-10", period: 1,
      startsAt, endsAt: new Date(startsAt.getTime() + 90 * 60 * 1000), status: "Completed",
    });

    const { impact } = await getTutoringOverview(fx.coordinator);
    assert.deepEqual([impact.attended.students, impact.attended.passRate, impact.attended.averageGradePoints], [1, 100, 2]);
    assert.deepEqual([impact.notAttended.students, impact.notAttended.passRate, impact.notAttended.averageGradePoints], [1, 0, 5]);
    assert.equal(impact.courses[0].code, "CSEN 301");
  });

  test("the coordinator invites strong students who have not applied", async () => {
    const other = await User.create({
      fullName: "Nada Top", email: "64-9@student.guc.edu.eg", password: "x", role: "student", studentId: "64-9", gpa: 1.5,
    });
    await AcademicRecord.create({
      student: other._id, course: csen301._id, courseCode: "CSEN 301", academicYear: "2025/2026", season: "Winter",
      status: "passed", grade: "A+", gradePoints: 0.7, creditHours: 4,
    });

    // Laila already tutors it, the probation student is excluded
    const { candidates } = await listTutorCandidates(fx.coordinator, "CSEN 301");
    assert.deepEqual(candidates.map((c) => c.fullName), ["Nada Top"]);

    await inviteTutor(fx.coordinator, { studentId: other._id, courseCode: "CSEN 301" });
    assert.equal(await Notification.countDocuments({ recipient: other._id, type: "tutorInvitation" }), 1);
    await expectError(inviteTutor(fx.coordinator, { studentId: other._id, courseCode: "CSEN 301" }), "ALREADY_INVITED");
    await expectError(inviteTutor(fx.coordinator, { studentId: fx.weak._id, courseCode: "CSEN 301" }), "NOT_A_CANDIDATE");

    const context = await getMyTutorContext(other);
    assert.equal(context.eligibility.eligibleCourses.find((c) => c.code === "CSEN 301").invited, true);
  });
});
