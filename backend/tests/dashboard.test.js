import { after, before, describe, test } from "node:test";
import assert from "node:assert/strict";
import mongoose from "mongoose";
import { MongoMemoryServer } from "mongodb-memory-server";

import AcademicTerm from "../models/AcademicTerm.js";
import Course from "../models/Course.js";
import CourseOffering from "../models/CourseOffering.js";
import Notification from "../models/Notification.js";
import ScheduleTemplate from "../models/ScheduleTemplate.js";
import Slot from "../models/Slot.js";
import StudentSchedule from "../models/StudentSchedule.js";
import User from "../models/User.js";
import { SESSION_USER_FIELDS } from "../services/authService.js";
import { getDashboard } from "../services/dashboardService.js";

// A Saturday morning (09:00 in Cairo), inside the fixture term
const NOW = new Date("2026-10-10T06:00:00.000Z");

describe("role dashboards", { concurrency: false }, () => {
  let mongo;
  let f;

  const person = (studentId, fullName, extra = {}) => ({
    fullName,
    email: `${fullName.toLowerCase().replace(" ", ".")}@student.guc.edu.eg`,
    password: "x",
    role: "student",
    studentType: "normal",
    studentId,
    major: "CS",
    currentSemester: 5,
    studyGroup: "5th semester",
    ...extra,
  });

  before(async () => {
    mongo = await MongoMemoryServer.create();
    await mongoose.connect(mongo.getUri());

    const term = await AcademicTerm.create({
      academicYear: "2026/2027",
      season: "Winter",
      termStart: new Date("2026-09-20T00:00:00.000Z"),
      termEnd: new Date("2027-01-31T00:00:00.000Z"),
      teachingStart: new Date("2026-10-04T00:00:00.000Z"),
      teachingEnd: new Date("2027-01-14T00:00:00.000Z"),
      advisingDeadline: new Date("2026-10-15T00:00:00.000Z"),
      swapDeadline: new Date("2026-10-20T00:00:00.000Z"),
    });
    const course = await Course.create({ code: "CSEN 501", name: "Databases", creditHours: 6 });
    const offering = await CourseOffering.create({
      course: course._id,
      term: term._id,
      instructors: ["Dr. A"],
      eligibleGroups: [{ major: "CS", semester: 5 }],
      published: true,
    });
    const slot = (type, groupNumber, day, startTime, endTime, room) =>
      Slot.create({
        offering: offering._id,
        course: course._id,
        term: term._id,
        type,
        groupNumber,
        day,
        startTime,
        endTime,
        room,
        maxCapacity: 10,
        assignedCount: 5,
      });
    const saturday = await slot("Lecture", 1, "Saturday", "08:15", "09:45", "H1");
    const sunday = await slot("Tutorial", 1, "Sunday", "10:00", "11:30", "C3.101");

    const published = await ScheduleTemplate.create({
      term: term._id,
      major: "CS",
      semester: 5,
      groupNumber: 1,
      slots: [saturday._id, sunday._id],
      published: true,
    });
    await ScheduleTemplate.create({
      term: term._id,
      major: "CS",
      semester: 5,
      groupNumber: 2,
      slots: [saturday._id],
      published: false,
    });

    const [coordinator, admin, advisor] = await User.create([
      { fullName: "Project Coordinator", email: "coordinator@guc.edu.eg", password: "x", role: "coordinator" },
      { fullName: "System Administrator", email: "admin@guc.edu.eg", password: "x", role: "administrator" },
      { fullName: "Dina Samir", email: "dina.samir@guc.edu.eg", password: "x", role: "advisor", inAdvisingSystem: true },
    ]);
    const [scheduled, waiting, advising] = await User.create([
      person("64-30001", "Hana Khaled"),
      person("64-30002", "Ziad Fathy"),
      person("64-30003", "Youssef Samir", { studentType: "advising", assignedAdvisor: advisor._id, walletBalance: 250 }),
    ]);

    await StudentSchedule.create({
      student: scheduled._id,
      term: term._id,
      studentType: "normal",
      template: published._id,
      courses: [course._id],
      slots: [saturday._id, sunday._id],
      status: "Schedule Assigned",
    });
    await Notification.create([
      { recipient: coordinator._id, title: "One", message: "m", type: "test" },
      { recipient: coordinator._id, title: "Two", message: "m", type: "test" },
      { recipient: coordinator._id, title: "Read", message: "m", type: "test", read: true },
    ]);

    f = { term, coordinator, admin, advisor, scheduled, waiting, advising };
  });

  after(async () => {
    await mongoose.disconnect();
    await mongo?.stop();
  });

  test("the coordinator sees who still has no schedule, the templates, the seats and what needs attention", async () => {
    const d = await getDashboard(f.coordinator, NOW);

    assert.equal(d.role, "coordinator");
    assert.equal(d.term.label, "Winter 2026/2027");
    assert.equal(d.term.phase, "in progress");
    assert.ok(d.term.progressPercent > 0 && d.term.progressPercent < 100);

    assert.equal(d.stats.normalStudents, 2);
    assert.equal(d.stats.advisingStudents, 1);
    assert.equal(d.stats.students, 3);
    assert.equal(d.stats.unscheduledStudents, 1);
    assert.equal(d.unscheduledPreview[0].studentId, "64-30002");
    assert.equal(d.stats.templatesPublished, 1);
    assert.equal(d.stats.templatesDraft, 1);
    assert.equal(d.stats.seatsUsedPercent, 50);
    assert.deepEqual(d.charts.statusDistribution, [{ status: "Schedule Assigned", count: 1 }]);

    assert.equal(d.unreadNotifications, 2);
    assert.deepEqual(d.attention.map((a) => a.key), ["unscheduled", "draft-templates", "unread"]);
    assert.equal(d.attention[0].to, "/assign-group");
  });

  test("the administrator sees offerings, clashes, courses, accounts and seat use", async () => {
    const d = await getDashboard(f.admin, NOW);

    assert.equal(d.stats.offerings, 1);
    assert.equal(d.stats.offeringsPublished, 1);
    assert.equal(d.stats.offeringsUnpublished, 0);
    assert.equal(d.stats.conflicts, 0);
    assert.equal(d.stats.courses, 1);
    assert.equal(d.stats.accounts, 6);
    assert.equal(d.charts.seats.byType.Lecture.percent, 50);
    assert.equal(d.attention.find((a) => a.key === "conflicts"), undefined);
  });

  test("an advisor sees the advising students and their own", async () => {
    const d = await getDashboard(f.advisor, NOW);

    assert.equal(d.stats.advisingStudents, 1);
    assert.equal(d.stats.myStudents, 1);
    assert.equal(d.stats.studentsWithoutAdvisor, 0);
    assert.equal(d.myStudentsPreview[0].fullName, "Youssef Samir");
  });

  test("a normal student sees today's classes, the next class and their totals", async () => {
    const d = await getDashboard(f.scheduled, NOW);

    assert.equal(d.stats.scheduleStatus, "Schedule Assigned");
    assert.equal(d.stats.groupNumber, 1);
    assert.equal(d.stats.creditHours, 6);
    assert.equal(d.stats.courses, 1);
    assert.equal(d.stats.classesPerWeek, 2);
    assert.deepEqual(d.stats.daysOff, ["Monday", "Tuesday", "Wednesday", "Thursday"]);
    assert.equal(d.todayName, "Saturday");
    assert.equal(d.today.length, 1);
    assert.equal(d.today[0].courseCode, "CSEN 501");
    // The Saturday 08:15 lecture is over at 09:00, so the next class is Sunday's tutorial
    assert.equal(d.nextClass.day, "Sunday");
    assert.equal(d.nextClass.type, "Tutorial");
  });

  test("a normal student without a schedule is told so", async () => {
    const d = await getDashboard(f.waiting, NOW);

    assert.equal(d.stats.scheduleStatus, null);
    assert.equal(d.nextClass, null);
    assert.ok(d.attention.some((a) => a.key === "no-schedule"));
  });

  test("an advising student sees their advisor, wallet and what is still to do", async () => {
    // The login puts only these fields on req.user, so the advisor must come from the database
    const sessionUser = await User.findById(f.advising._id).select(SESSION_USER_FIELDS).lean();
    const d = await getDashboard(sessionUser, NOW);

    assert.equal(d.stats.advisor.fullName, "Dina Samir");
    assert.equal(d.stats.walletBalance, 250);
    assert.equal(d.stats.preferencesSubmitted, false);
    assert.equal(d.stats.scheduleStatus, "Not Started");
    assert.ok(d.attention.some((a) => a.key === "preferences"));
  });

  test("with no term in progress, the next upcoming term is shown", async () => {
    const d = await getDashboard(f.admin, new Date("2026-06-01T00:00:00.000Z"));

    assert.equal(d.term.phase, "upcoming");
    assert.ok(d.term.daysUntilStart > 0);
  });
});
