import { after, before, describe, test } from "node:test";
import assert from "node:assert/strict";
import mongoose from "mongoose";
import { MongoMemoryServer } from "mongodb-memory-server";

import AcademicTerm from "../models/AcademicTerm.js";
import StudentSchedule from "../models/StudentSchedule.js";
import User from "../models/User.js";
import { getAdvisingDeadlineReminders } from "../services/advisingDeadlineReminderService.js";
import { getDashboard } from "../services/dashboardService.js";

const DAY = 24 * 60 * 60 * 1000;

describe("advising deadline reminders", { concurrency: false }, () => {
  let mongo;
  let now;
  let advisors;
  let coordinator;

  before(async () => {
    mongo = await MongoMemoryServer.create();
    await mongoose.connect(mongo.getUri());
  });

  after(async () => {
    await mongoose.disconnect();
    await mongo?.stop();
  });

  async function createStudent(n, advisor, status) {
    const student = await User.create({
      fullName: `Advising Student ${n}`,
      email: `student${n}@student.guc.edu.eg`,
      password: "unused",
      role: "student",
      studentType: "advising",
      studentId: `64-1${String(n).padStart(4, "0")}`,
      assignedAdvisor: advisor?._id,
    });

    await StudentSchedule.create({
      student: student._id,
      term: (await AcademicTerm.findOne())._id,
      studentType: "advising",
      status,
    });

    return student;
  }

  before(async () => {
    now = new Date("2027-01-01T12:00:00.000Z");
    advisors = await User.create([
      {
        fullName: "Advisor One",
        email: "advisor1@guc.edu.eg",
        password: "unused",
        role: "advisor",
        inAdvisingSystem: true,
      },
      {
        fullName: "Advisor Two",
        email: "advisor2@guc.edu.eg",
        password: "unused",
        role: "advisor",
        inAdvisingSystem: true,
      },
    ]);
    coordinator = await User.create({
      fullName: "Coordinator",
      email: "coordinator@guc.edu.eg",
      password: "unused",
      role: "coordinator",
    });
    await AcademicTerm.create({
      academicYear: "2026/2027",
      season: "Winter",
      termStart: new Date(now.getTime() - 20 * DAY),
      termEnd: new Date(now.getTime() + 100 * DAY),
      teachingStart: new Date(now.getTime() - 10 * DAY),
      teachingEnd: new Date(now.getTime() + 90 * DAY),
      advisingDeadline: new Date(now.getTime() + 7 * DAY),
      swapDeadline: new Date(now.getTime() - 15 * DAY),
    });

    await createStudent(1, advisors[0], "Draft");
    await createStudent(2, advisors[0], "Ready for Student Review");
    await createStudent(3, advisors[1], "Pending Approval");
    await createStudent(4, advisors[0], "Processed");
    await createStudent(5, null, "Reopened");
  });

  test("advisors and the coordinator get a reminder with the count of open schedules, and no notification", async () => {
    const [one] = await getAdvisingDeadlineReminders(advisors[0], now);
    const [two] = await getAdvisingDeadlineReminders(advisors[1], now);
    const [coord] = await getAdvisingDeadlineReminders(coordinator, now);

    assert.equal(one.count, 2);
    assert.match(one.label, /^2 assigned advising schedules for Winter 2026\/2027 still open\. The advising deadline is in 7 days/);
    assert.equal(two.count, 1);
    assert.match(two.label, /^1 assigned advising schedule for/);
    assert.equal(coord.count, 4);
    assert.match(coord.label, /^4 advising schedules/);
    assert.equal(one.to, "/advisor/students");
    assert.equal(coord.to, "/pending-work");
    assert.equal(await mongoose.connection.collection("notifications").countDocuments(), 0);
  });

  test("the reminder shows under 'Needs your attention' on the dashboard", async () => {
    const advisorBoard = await getDashboard(advisors[0], now);
    assert.equal(advisorBoard.attention.some((item) => item.key.startsWith("advising-deadline-")), true);

    const coordinatorBoard = await getDashboard(coordinator, now);
    assert.equal(coordinatorBoard.attention.some((item) => item.key.startsWith("advising-deadline-")), true);
  });

  test("nothing is shown before the reminder window, after the deadline, or for other roles", async () => {
    assert.deepEqual(await getAdvisingDeadlineReminders(advisors[0], new Date(now.getTime() - 3 * DAY)), []);
    assert.deepEqual(await getAdvisingDeadlineReminders(advisors[0], new Date(now.getTime() + 8 * DAY)), []);
    assert.deepEqual(await getAdvisingDeadlineReminders({ role: "student", _id: advisors[0]._id }, now), []);
  });

  test("processing a schedule lowers the count, and an advisor with none open sees nothing", async () => {
    await StudentSchedule.updateOne({ student: (await User.findOne({ email: "student3@student.guc.edu.eg" }))._id }, { status: "Processed" });

    assert.deepEqual(await getAdvisingDeadlineReminders(advisors[1], now), []);
    assert.equal((await getAdvisingDeadlineReminders(coordinator, now))[0].count, 3);
  });
});
