/*
 * Sprint 3 - Peer tutoring demo data
 *
 *   npm run seed:tutoring            add the demo tutors and their tutoring data
 *   npm run seed:tutoring -- --reset remove the demo data first, then add it again
 *   npm run seed:tutoring -- --remove only remove the demo data
 *
 * Additive: it creates new demo students (IDs 64-601xx) with strong transcripts
 * and their tutoring records. Existing students are only read (as learners) and
 * never changed. The demo students get the same password as student 64-60051,
 * or SEED_PASSWORD (default Eval@12345) when that student does not exist.
 */
import dns from "node:dns";
import "dotenv/config";
import bcrypt from "bcryptjs";
import mongoose from "mongoose";

import AcademicRecord from "../models/AcademicRecord.js";
import Course from "../models/Course.js";
import TutorProfile from "../models/TutorProfile.js";
import TutoringAssignment from "../models/TutoringAssignment.js";
import TutorInvitation from "../models/TutorInvitation.js";
import TutoringSession from "../models/TutoringSession.js";
import Notification from "../models/Notification.js";
import ScheduleTemplate from "../models/ScheduleTemplate.js";
import Slot from "../models/Slot.js";
import StudentSchedule from "../models/StudentSchedule.js";
import User from "../models/User.js";
import { bookSession, getTutorAvailability, respondToSession } from "../services/peerTutoringService.js";
import { findCurrentTerm } from "../services/weeklyScheduleService.js";
import { cairoDateString, parseCairoDate } from "../utils/cairoTime.js";

dns.setServers(["8.8.8.8", "8.8.4.4"]);

const ID_PREFIX = "64-601";
const TEMPLATE_STUDENT = "64-60012"; // a semester-9 CS transcript to copy
const PASSWORD_FROM = "64-60051";
const GRADES = [
  ["A+", 0.7],
  ["A", 1.0],
  ["A-", 1.3],
  ["B+", 1.7],
  ["B", 2.0],
  ["B-", 2.3],
  ["C+", 2.7],
];
const gradePoints = Object.fromEntries(GRADES);

/*
 * The demo tutors. `best` are the courses they did best in (A+/A); every other
 * passed course gets an A- to B, so all of them can tutor several courses.
 *   state: "none"     eligible, has not applied (try flow step 1 as them)
 *          "pending"  applied, waiting for the coordinator (flow step 2)
 *          "approved" approved tutor (bookable in step 5)
 */
const TUTORS = [
  { studentId: "64-60101", fullName: "Yasmin Raouf", best: ["CSEN 301", "CSEN 403"], state: "none" },
  {
    studentId: "64-60102",
    fullName: "Ziad Mourad",
    best: ["CSEN 301", "MATH 301"],
    state: "pending",
    hours: 3,
    apply: ["CSEN 301", "MATH 301"],
    intro: "I got an A in Data Structures and enjoy explaining recursion and trees step by step.",
  },
  {
    studentId: "64-60103",
    fullName: "Hoda Sherif",
    best: ["CSEN 702", "CSEN 703"],
    state: "pending",
    hours: 4,
    apply: ["CSEN 702", "CSEN 703"],
    intro: "Senior student, happy to help with project work and exam preparation in the semester-7 courses.",
  },
  {
    studentId: "64-60104",
    fullName: "Karim Nassar",
    best: ["CSEN 301", "CSEN 403"],
    state: "approved",
    hours: 3,
    approve: ["CSEN 301", "CSEN 403"],
    intro: "I tutored Data Structures last term. I focus on solving past exam questions together.",
  },
  {
    studentId: "64-60105",
    fullName: "Salma Ramadan",
    best: ["MATH 301", "MATH 203"],
    state: "approved",
    hours: 3,
    maxHours: 2,
    approve: ["MATH 301", "MATH 203"],
    reject: { "PHYS 202": "We already have enough physics tutors this term." },
    intro: "Maths is my favourite subject. I can help with proofs, logic and exam practice.",
  },
  {
    studentId: "64-60106",
    fullName: "Amir Wasfy",
    best: ["CSEN 702", "CSEN 703", "CSEN 704"],
    state: "approved",
    hours: 4,
    approve: ["CSEN 702", "CSEN 703", "CSEN 704"],
    intro: "Graduating this year. I can help with the semester-7 core courses and their projects.",
  },
  // Flow step 8: tutors in more courses, so the demand and supply table shows every state
  {
    studentId: "64-60107",
    fullName: "Omar Khattab",
    best: ["MATH 401", "MATH 501", "MATH 203"],
    state: "approved",
    hours: 4,
    approve: ["MATH 401", "MATH 501", "MATH 203"],
    intro: "I can help with probability and statistics, mostly by solving exam problems together.",
  },
  {
    studentId: "64-60108",
    fullName: "Lina Farouk",
    best: ["ELCT 401", "PHYS 202", "MATH 401"],
    state: "approved",
    hours: 3,
    approve: ["ELCT 401", "PHYS 202"],
    apply: ["MATH 401"],
    intro: "Electronics and physics made simple: circuits, labs and exam practice.",
  },
  {
    studentId: "64-60109",
    fullName: "Tarek Mansy",
    best: ["CSEN 601", "CSEN 602", "CSEN 605", "CSEN 702"],
    state: "approved",
    hours: 5,
    maxHours: 4,
    approve: ["CSEN 601", "CSEN 602", "CSEN 605", "CSEN 702"],
    intro: "Computer systems and operating systems. I like drawing things out on paper first.",
  },
  {
    studentId: "64-60110",
    fullName: "Farida Nour",
    best: ["DMET 602", "CSEN 701"],
    state: "approved",
    hours: 2,
    approve: ["DMET 602"],
    apply: ["CSEN 701"],
    intro: "Graphics and media: I can help with the assignments and the project.",
  },
  {
    studentId: "64-60111",
    fullName: "Adham Gaber",
    best: ["MATH 301", "CSEN 403"],
    state: "pending",
    hours: 3,
    apply: ["MATH 301", "CSEN 403"],
    intro: "Discrete maths and algorithms, with lots of practice questions.",
  },
];

const emailFor = (fullName) => `${fullName.toLowerCase().replace(/\s+/g, ".")}@student.guc.edu.eg`;

async function demoUsers() {
  return User.find({ studentId: { $regex: `^${ID_PREFIX}` } }).select("_id studentId").lean();
}

async function removeDemoData() {
  const users = await demoUsers();
  const ids = users.map((u) => u._id);

  // Give back the seats held by the demo timetables
  const schedules = await StudentSchedule.find({ student: { $in: ids } }).select("slots").lean();
  for (const schedule of schedules) {
    await Slot.updateMany({ _id: { $in: schedule.slots }, assignedCount: { $gt: 0 } }, { $inc: { assignedCount: -1 } });
  }
  await StudentSchedule.deleteMany({ student: { $in: ids } });

  const results = await Promise.all([
    TutoringSession.deleteMany({ $or: [{ tutor: { $in: ids } }, { learner: { $in: ids } }] }),
    TutorProfile.deleteMany({ student: { $in: ids } }),
    // Every tutor is a demo tutor, so every assignment belongs to the demo (or to testing it)
    TutoringAssignment.deleteMany({}),
    TutorInvitation.deleteMany({}),
    // The demo students' own notifications, and tutoring notifications the demo sent to learners
    Notification.deleteMany({ $or: [{ recipient: { $in: ids } }, { type: { $regex: "^tutor" } }] }),
    AcademicRecord.deleteMany({ student: { $in: ids } }),
  ]);
  await User.deleteMany({ _id: { $in: ids } });
  console.log(
    `Removed ${ids.length} demo students, ${results[5].deletedCount} transcript rows, ` +
      `${results[1].deletedCount} tutor profiles, ${results[0].deletedCount} sessions.`
  );
}

async function passwordHash() {
  const source = await User.findOne({ studentId: PASSWORD_FROM }).select("password").lean();
  return source?.password ?? bcrypt.hash(process.env.SEED_PASSWORD || "Eval@12345", 10);
}

// Copies the template transcript: A+/A in `best`, A- to B in every fourth course
// (also tutorable) and B-/C+ elsewhere, which keeps the GPA around 2.2
function transcriptFor(student, tutor, templateRecords, index) {
  return templateRecords
    .filter((r) => r.status === "passed")
    .map((r, i) => {
      const [grade] = tutor.best.includes(r.courseCode)
        ? GRADES[(index + i) % 2]
        : (index + i) % 4 === 0
          ? GRADES[2 + ((index + i) % 3)]
          : GRADES[5 + ((index + i) % 2)];
      return {
        student: student._id,
        course: r.course,
        courseCode: r.courseCode,
        academicYear: r.academicYear,
        season: r.season,
        semester: r.semester,
        status: "passed",
        grade,
        gradePoints: gradePoints[grade],
        creditHours: r.creditHours,
      };
    });
}

const gpaOf = (records) => {
  const hours = records.reduce((s, r) => s + r.creditHours, 0);
  return Number((records.reduce((s, r) => s + r.gradePoints * r.creditHours, 0) / hours).toFixed(2));
};

async function addDemoData() {
  const existing = await demoUsers();
  if (existing.length) {
    throw new Error(`Demo students already exist (${existing.length}). Run with --reset to recreate them.`);
  }

  const clash = await User.find({ email: { $in: TUTORS.map((t) => emailFor(t.fullName)) } }).select("email").lean();
  if (clash.length) throw new Error(`E-mail already in use: ${clash.map((u) => u.email).join(", ")}`);

  const template = await User.findOne({ studentId: TEMPLATE_STUDENT }).lean();
  if (!template) throw new Error(`Template student ${TEMPLATE_STUDENT} not found.`);
  const templateRecords = await AcademicRecord.find({ student: template._id }).lean();
  const coordinator = await User.findOne({ role: "coordinator", active: true }).select("_id fullName").lean();
  if (!coordinator) throw new Error("No active coordinator found.");

  const password = await passwordHash();
  const created = [];

  for (const [index, tutor] of TUTORS.entries()) {
    const student = await User.create({
      fullName: tutor.fullName,
      email: emailFor(tutor.fullName),
      password,
      role: "student",
      active: true,
      inAdvisingSystem: false,
      studentType: "normal",
      studentId: tutor.studentId,
      faculty: "MET",
      major: "CS",
      currentSemester: 9,
      studyGroup: "9th semester",
      enrollmentStatus: "active",
      academicStanding: "Good Academic Standing",
    });

    const records = transcriptFor(student, tutor, templateRecords, index);
    await AcademicRecord.insertMany(records);
    const gpa = gpaOf(records);
    await User.updateOne({ _id: student._id }, { $set: { gpa } });
    const gradeOf = new Map(records.map((r) => [r.courseCode, r.grade]));

    if (tutor.state !== "none") {
      const codes = [...(tutor.apply ?? []), ...(tutor.approve ?? []), ...Object.keys(tutor.reject ?? {})];
      const courses = await Course.find({ code: { $in: codes } }).select("_id code").lean();
      const idOf = new Map(courses.map((c) => [c.code, c._id]));
      const appliedAt = new Date(Date.now() - (6 - index) * 24 * 60 * 60 * 1000);
      const decidedAt = new Date(appliedAt.getTime() + 24 * 60 * 60 * 1000);

      const entry = (code, status, note) => {
        if (!idOf.has(code) || !gradeOf.has(code)) throw new Error(`${tutor.fullName}: ${code} missing from courses or transcript.`);
        return {
          course: idOf.get(code),
          courseCode: code,
          grade: gradeOf.get(code),
          status,
          appliedAt,
          ...(status === "Pending" ? {} : { decidedAt, decidedBy: coordinator._id }),
          ...(note ? { note } : {}),
        };
      };

      await TutorProfile.create({
        student: student._id,
        intro: tutor.intro,
        requestedHours: tutor.hours,
        ...(tutor.state === "approved" ? { maxHours: tutor.maxHours ?? tutor.hours } : {}),
        courses: [
          ...(tutor.apply ?? []).map((code) => entry(code, "Pending")),
          ...(tutor.approve ?? []).map((code) => entry(code, "Approved")),
          ...Object.entries(tutor.reject ?? {}).map(([code, note]) => entry(code, "Rejected", note)),
        ],
      });
    }

    created.push({ ...tutor, email: student.email, gpa });
  }

  await addTimetable("64-60104", 1, 1);
  // Past sessions first, so the new bookings respect the tutors' weekly limits
  await addPastSessions();
  await addSessions();
  await addAssignments();
  await addImpactDemo(password);

  console.log("\nDemo tutors (password: same as 64-60051):");
  for (const t of created) {
    console.log(`  ${t.studentId}  ${t.fullName.padEnd(14)} ${t.email.padEnd(40)} GPA ${t.gpa}  ${t.state}`);
  }
}

/*
 * A real semester-9 timetable for one demo tutor, so the free times in step 5 are
 * limited by both students' classes. It takes one seat in each of the template's
 * slots, like a normal group assignment, and gives them back on --remove.
 */
async function addTimetable(studentId, groupNumber, tutorialNumber) {
  const term = await findCurrentTerm();
  const student = await User.findOne({ studentId }).select("_id fullName").lean();
  const template = term
    ? await ScheduleTemplate.findOne({ term: term._id, major: "CS", semester: 9, groupNumber, tutorialNumber }).lean()
    : null;
  if (!template) {
    console.warn(`No CS semester-9 group ${groupNumber}/${tutorialNumber} template this term: ${studentId} has no timetable.`);
    return;
  }

  const taken = [];
  for (const slotId of template.slots) {
    const result = await Slot.updateOne(
      { _id: slotId, $expr: { $lt: ["$assignedCount", "$maxCapacity"] } },
      { $inc: { assignedCount: 1 } }
    );
    if (!result.modifiedCount) {
      await Slot.updateMany({ _id: { $in: taken } }, { $inc: { assignedCount: -1 } });
      console.warn(`Group ${groupNumber}/${tutorialNumber} is full: ${student.fullName} has no timetable.`);
      return;
    }
    taken.push(slotId);
  }

  const slots = await Slot.find({ _id: { $in: template.slots } }).select("course").lean();
  await StudentSchedule.create({
    student: student._id,
    term: term._id,
    studentType: "normal",
    template: template._id,
    courses: [...new Set(slots.map((s) => String(s.course)))],
    slots: template.slots,
    status: "Schedule Assigned",
    processedAt: new Date(),
  });
  console.log(`${student.fullName} has the semester-9 group ${groupNumber}/${tutorialNumber} timetable.`);
}

/*
 * Sessions that already happened (flow steps 6 and 7). Past times cannot be booked
 * through the booking rules, so these are written directly. Dates are relative to
 * today (Fridays skipped) so the 48-hour confirmation window and the 14-day
 * rating window still apply.
 */
const PERIOD_TIMES = [
  ["08:15", "09:45"],
  ["10:00", "11:30"],
  ["11:45", "13:15"],
  ["13:45", "15:15"],
  ["15:45", "17:15"],
];

function pastDay(daysAgo) {
  const date = new Date(`${cairoDateString(new Date())}T12:00:00Z`);
  date.setUTCDate(date.getUTCDate() - daysAgo);
  if (date.getUTCDay() === 5) date.setUTCDate(date.getUTCDate() - 1); // no sessions on Friday
  return date.toISOString().slice(0, 10);
}

const atTime = (date, time) => {
  const [h, m] = time.split(":").map(Number);
  return new Date(parseCairoDate(date).getTime() + (h * 60 + m) * 60 * 1000);
};

async function addPastSessions() {
  const users = await User.find({ studentId: { $regex: "^64-60" } }).select("_id studentId").lean();
  const idOf = new Map(users.map((u) => [u.studentId, u._id]));
  const courses = await Course.find({ code: { $in: ["CSEN 301", "CSEN 403", "MATH 301", "MATH 203", "CSEN 703"] } }).select("_id code").lean();
  const courseOf = new Map(courses.map((c) => [c.code, c._id]));
  const HOUR = 60 * 60 * 1000;

  const session = (tutor, learner, code, daysAgo, period, topic, extra = {}) => {
    if (!idOf.has(learner)) return null;
    const date = pastDay(daysAgo);
    const [start, end] = PERIOD_TIMES[period - 1];
    const endsAt = atTime(date, end);
    const done = ["Completed", "No-show"].includes(extra.status);
    return {
      tutor: idOf.get(tutor),
      learner: idOf.get(learner),
      course: courseOf.get(code),
      courseCode: code,
      topic,
      date,
      period,
      startsAt: atTime(date, start),
      endsAt,
      status: "Accepted",
      respondedAt: new Date(endsAt.getTime() - 3 * 24 * HOUR),
      ...(done ? { completedAt: new Date(endsAt.getTime() + 20 * HOUR), confirmRequestSentAt: endsAt, reminderSentAt: endsAt } : {}),
      ...extra,
    };
  };
  const rated = (rating, ratingComment, daysAgo) => ({
    status: "Completed",
    tutorConfirmation: "held",
    learnerConfirmation: "held",
    rating,
    ratingComment,
    ratedAt: new Date(Date.now() - (daysAgo - 1) * 24 * HOUR),
  });

  const rows = [
    // Karim's earlier sessions: his record, hours and good ratings
    session("64-60104", "64-60029", "CSEN 301", 28, 2, "Stacks and queues", rated(5, "Very patient, we solved three past exams.", 28)),
    session("64-60104", "64-60030", "CSEN 403", 21, 3, "Normalization", rated(4, "Helpful, a bit fast at the end.", 21)),
    session("64-60104", "64-60033", "CSEN 301", 14, 2, "Binary search trees", rated(5, "", 14)),
    // Mazen's first session of the 3 his advisor assigned
    session("64-60104", "64-60026", "CSEN 301", 9, 3, "Recursion basics", rated(4, "Good examples.", 9)),

    // Salma's earlier sessions: two low ratings (one more low rating flags her)
    session("64-60105", "64-60031", "MATH 301", 17, 4, "Truth tables", rated(2, "She arrived late and we only covered half the sheet.", 17)),
    session("64-60105", "64-60032", "MATH 203", 10, 3, "Integration by parts", rated(3, "Okay, but hard to follow.", 10)),
    // Completed, waiting for Rana's rating
    session("64-60105", "64-60027", "MATH 301", 5, 2, "Proof by contradiction", { status: "Completed", tutorConfirmation: "held", learnerConfirmation: "held" }),

    // Yesterday: nobody has confirmed yet (Youssef and Karim)
    session("64-60104", "64-60007", "CSEN 403", 1, 3, "SQL joins for the quiz"),
    // Yesterday: Salma confirmed, waiting for Hady
    session("64-60105", "64-60028", "MATH 203", 1, 2, "Limits and continuity", { tutorConfirmation: "held" }),
    // Yesterday: Amir and Menna, nobody confirmed. Menna already missed one session,
    // so reporting her absent again tells the coordinator.
    session("64-60106", "64-60048", "CSEN 703", 1, 4, "Scheduling algorithms"),
    session("64-60106", "64-60048", "CSEN 703", 8, 1, "Deadlocks", { status: "No-show", tutorConfirmation: "absent", noShowBy: idOf.get("64-60048") }),
  ].filter(Boolean);

  await TutoringSession.insertMany(rows);
  console.log(`Added ${rows.length} past tutoring sessions (completed, waiting for confirmation, a no-show).`);
}

/*
 * Sessions in different states, booked through the real booking rules so they land
 * on free times. Youssef Adel (64-60007, failed CSEN 301) is left without sessions
 * for booking during the test.
 */
async function addSessions() {
  const student = (studentId) => User.findOne({ studentId }).select("_id fullName role studentId").lean();
  const firstFree = async (learner, tutor, courseCode, afterDays = 0) => {
    const { days } = await getTutorAvailability(learner, tutor._id, courseCode);
    for (const day of days.slice(afterDays)) {
      const period = day.periods.find((p) => p.free);
      if (period) return { date: day.date, period: period.period };
    }
    throw new Error(`No free time for ${learner.fullName} with ${tutor.fullName}.`);
  };
  const book = async (learnerId, tutorId, courseCode, topic, afterDays) => {
    const [learner, tutor] = await Promise.all([student(learnerId), student(tutorId)]);
    if (!learner) return null;
    const time = await firstFree(learner, tutor, courseCode, afterDays);
    const session = await bookSession(learner, { tutorId: tutor._id, courseCode, topic, ...time });
    return { session, tutor };
  };

  // Waiting for Karim's answer
  await book("64-60026", "64-60104", "CSEN 301", "Linked lists and the quiz 2 questions", 2);
  // Waiting for Salma's answer
  await book("64-60027", "64-60105", "MATH 301", "Proof by induction, I keep getting lost in the steps", 3);
  // Accepted for tomorrow: the reminder job notifies both sides
  const accepted = await book("64-60047", "64-60106", "CSEN 702", "Going over the project milestones", 1);
  if (accepted) await respondToSession(accepted.tutor, accepted.session.id, { decision: "accept", note: "See you in the library, 2nd floor." });
  // Declined by Amir
  const declined = await book("64-60048", "64-60106", "CSEN 703", "Midterm revision", 4);
  if (declined) await respondToSession(declined.tutor, declined.session.id, { decision: "decline", note: "I have a lab that day, please pick another time." });

  console.log("Added tutoring sessions: 2 waiting for an answer, 1 accepted for tomorrow, 1 declined.");
}

/*
 * Tutoring assigned by the students' real advisors (flow step 4). Written directly
 * so they can start in the past; sessions created after that count as progress.
 */
async function addAssignments() {
  const DAY = 24 * 60 * 60 * 1000;
  const rows = [];
  const add = async (studentId, courseCode, targetSessions, createdDaysAgo, dueInDays, note) => {
    const student = await User.findOne({ studentId }).select("_id assignedAdvisor").lean();
    const course = await Course.findOne({ code: courseCode }).select("_id").lean();
    if (!student?.assignedAdvisor || !course) return;
    const createdAt = new Date(Date.now() - createdDaysAgo * DAY);
    rows.push({
      student: student._id,
      advisor: student.assignedAdvisor,
      course: course._id,
      courseCode,
      targetSessions,
      note,
      dueDate: new Date(Date.now() + dueInDays * DAY),
      active: true,
      createdAt,
      updatedAt: createdAt,
    });
  };

  // Mazen (advisor Sara Ahmed): 1 of 3 done, 1 more requested
  await add("64-60026", "CSEN 301", 3, 12, 20, "You failed CSEN 301 last term. Please work through the past exams with a tutor.");
  // Hady (advisor Karim Adel): the due date already passed; his last session still needs his confirmation
  await add("64-60028", "MATH 203", 2, 10, -1, "Two sessions on limits before the quiz.");
  // Menna (advisor Mohamed Hassan): already missed one session
  await add("64-60048", "CSEN 703", 3, 12, 14, "");
  // More courses, so advisor assignments show up across the demand and supply table
  await add("64-20012", "MATH 401", 2, 6, 18, "Get help with the probability chapters before the midterm.");
  await add("64-20020", "CSEN 601", 3, 4, 25, "");
  await add("64-20011", "ELCT 401", 2, 8, 12, "Focus on the lab circuits you found hard.");
  await add("64-20023", "DMET 602", 1, 3, 21, "");
  await add("64-12351", "CSEN 403", 2, 5, 16, "Practise sorting and graph questions with a tutor.");
  await add("64-20015", "MATH 301", 2, 7, 10, "");

  // A raw insert keeps the past createdAt (Mongoose would set it to now)
  if (rows.length) await TutoringAssignment.collection.insertMany(rows);
  console.log(`Added ${rows.length} tutoring assignments from advisors.`);
}

/*
 * Impact demo (flow step 8). Real students have no graded retakes yet, so these demo
 * learners (64-60150 to 64-60161) failed CSEN 301 or MATH 301 in Winter 2025/2026 and
 * retook it in Spring 2026. Half of them had tutoring sessions between the two
 * attempts. Illustrative data: removed with the rest of the demo.
 */
const IMPACT_LEARNERS = [
  // [studentId, fullName, course, tutored, retake grade]
  ["64-60150", "Omar Fathy", "CSEN 301", true, "B"],
  ["64-60151", "Laila Mansour", "CSEN 301", true, "C+"],
  ["64-60152", "Tarek Saad", "CSEN 301", true, "F"],
  ["64-60153", "Dalia Nabil", "MATH 301", true, "B-"],
  ["64-60154", "Hassan Gaber", "MATH 301", true, "C"],
  ["64-60155", "Rawya Farid", "MATH 301", true, "C+"],
  ["64-60156", "Sherif Amin", "CSEN 301", false, "D"],
  ["64-60157", "Mai Lotfy", "CSEN 301", false, "F"],
  ["64-60158", "Adham Reda", "CSEN 301", false, "C"],
  ["64-60159", "Nevine Ragheb", "MATH 301", false, "F"],
  ["64-60160", "Khaled Sobhy", "MATH 301", false, "D+"],
  ["64-60161", "Farida Helmy", "MATH 301", false, "F"],
];
const RETAKE_POINTS = { B: 2.0, "B-": 2.3, "C+": 2.7, C: 3.0, "D+": 3.7, D: 4.0, F: 5.0 };

async function addImpactDemo(password) {
  const clash = await User.find({ email: { $in: IMPACT_LEARNERS.map(([, name]) => emailFor(name)) } }).select("email").lean();
  if (clash.length) throw new Error(`E-mail already in use: ${clash.map((u) => u.email).join(", ")}`);
  const courses = await Course.find({ code: { $in: ["CSEN 301", "MATH 301"] } }).select("_id code creditHours").lean();
  const courseOf = new Map(courses.map((c) => [c.code, c]));
  const tutorOf = {
    "CSEN 301": (await User.findOne({ studentId: "64-60104" }).select("_id").lean())._id,
    "MATH 301": (await User.findOne({ studentId: "64-60105" }).select("_id").lean())._id,
  };
  const sessionDates = ["2026-03-08", "2026-03-15", "2026-03-22"];

  for (const [index, [studentId, fullName, code, tutored, grade]] of IMPACT_LEARNERS.entries()) {
    const course = courseOf.get(code);
    const student = await User.create({
      fullName,
      email: emailFor(fullName),
      password,
      role: "student",
      active: true,
      inAdvisingSystem: false,
      studentType: "normal",
      studentId,
      faculty: "MET",
      major: "CS",
      currentSemester: 5,
      studyGroup: "5th semester",
      enrollmentStatus: "active",
      academicStanding: "Good Academic Standing",
      gpa: 3.1,
    });
    const record = (season, semester, g) => ({
      student: student._id,
      course: course._id,
      courseCode: code,
      academicYear: "2025/2026",
      season,
      semester,
      status: g === "F" ? "failed" : "passed",
      grade: g,
      gradePoints: RETAKE_POINTS[g],
      creditHours: course.creditHours ?? 4,
    });
    await AcademicRecord.insertMany([record("Winter", 3, "F"), record("Spring", 4, grade)]);

    if (tutored) {
      // Two or three completed sessions during the retake term (left unrated)
      const dates = sessionDates.slice(0, 2 + (index % 2));
      await TutoringSession.insertMany(
        dates.map((date, i) => {
          const startsAt = atTime(date, PERIOD_TIMES[2 + (i % 2)][0]);
          const endsAt = atTime(date, PERIOD_TIMES[2 + (i % 2)][1]);
          return {
            tutor: tutorOf[code],
            learner: student._id,
            course: course._id,
            courseCode: code,
            topic: "Retake preparation",
            date,
            period: 3 + (i % 2),
            startsAt,
            endsAt,
            status: "Completed",
            tutorConfirmation: "held",
            learnerConfirmation: "held",
            completedAt: endsAt,
            respondedAt: startsAt,
            reminderSentAt: startsAt,
            confirmRequestSentAt: endsAt,
          };
        })
      );
    }
  }
  console.log(`Added ${IMPACT_LEARNERS.length} demo learners with retakes (half tutored) for the impact comparison.`);
}

async function main() {
  await mongoose.connect(process.env.MONGO_URI, { serverSelectionTimeoutMS: 20000 });
  console.log(`Database: ${mongoose.connection.name}`);
  try {
    const args = process.argv.slice(2);
    if (args.includes("--remove") || args.includes("--reset")) await removeDemoData();
    if (!args.includes("--remove")) await addDemoData();
  } finally {
    await mongoose.disconnect();
  }
}

main().catch((error) => {
  console.error(error.message);
  process.exitCode = 1;
});
