import User from "../../models/User.js";
import Course from "../../models/Course.js";
import AcademicTerm from "../../models/AcademicTerm.js";
import CourseOffering from "../../models/CourseOffering.js";
import Slot from "../../models/Slot.js";
import ScheduleTemplate from "../../models/ScheduleTemplate.js";
import StudentSchedule from "../../models/StudentSchedule.js";

const DAY_MS = 24 * 60 * 60 * 1000;

const COURSES = [
  ["CSEN 501", "Data Base I"],
  ["CSEN 503", "Introduction to Communication Networks"],
  ["MATH 501", "Mathematics V (Discrete Math)"],
];

// [course, type, day, start, end]; Tuesday and Wednesday stay free
const GROUP_WEEKS = {
  1: [
    ["CSEN 501", "Lecture", "Saturday", "08:15", "10:15"],
    ["CSEN 501", "Tutorial", "Saturday", "10:30", "12:30"],
    ["CSEN 501", "Lab", "Sunday", "13:00", "15:00"],
    ["CSEN 503", "Lecture", "Monday", "08:15", "10:15"],
    ["CSEN 503", "Tutorial", "Monday", "10:30", "12:30"],
    ["MATH 501", "Lecture", "Thursday", "08:15", "12:15"],
    ["MATH 501", "Tutorial", "Thursday", "13:00", "15:00"],
  ],
  2: [
    ["CSEN 501", "Lecture", "Sunday", "10:15", "12:15"],
    ["CSEN 501", "Tutorial", "Sunday", "12:30", "14:30"],
    ["CSEN 501", "Lab", "Monday", "15:00", "17:00"],
    ["CSEN 503", "Lecture", "Tuesday", "10:15", "12:15"],
    ["CSEN 503", "Tutorial", "Tuesday", "12:30", "14:30"],
    ["MATH 501", "Lecture", "Wednesday", "10:15", "14:15"],
    ["MATH 501", "Tutorial", "Wednesday", "15:00", "17:00"],
  ],
};

const ROOMS = { Lecture: "H1", Tutorial: "C3.101", Lab: "C7.201" };

function studentUser(studentId, fullName, studentType, extra = {}) {
  return {
    fullName,
    email: `${studentId.replace("-", "")}@student.guc.edu.eg`,
    password: "not-used-in-tests",
    role: "student",
    studentType,
    studentId,
    major: "CS",
    currentSemester: 5,
    ...extra,
  };
}

// Inserts a current term (running today) and an earlier term, two CS
// semester 5 groups, one account per role and schedules in several statuses.
export async function createScheduleFixtures(now = new Date()) {
  const [currentTerm, pastTerm] = await AcademicTerm.create([
    {
      academicYear: "2026/2027",
      season: "Winter",
      termStart: new Date(now.getTime() - 10 * DAY_MS),
      termEnd: new Date(now.getTime() + 120 * DAY_MS),
      teachingStart: new Date(now.getTime() - 5 * DAY_MS),
      teachingEnd: new Date(now.getTime() + 100 * DAY_MS),
      advisingDeadline: new Date(now.getTime() + 15 * DAY_MS),
      swapDeadline: new Date(now.getTime() + 20 * DAY_MS),
    },
    {
      academicYear: "2025/2026",
      season: "Spring",
      termStart: new Date(now.getTime() - 250 * DAY_MS),
      termEnd: new Date(now.getTime() - 100 * DAY_MS),
      teachingStart: new Date(now.getTime() - 240 * DAY_MS),
      teachingEnd: new Date(now.getTime() - 110 * DAY_MS),
      advisingDeadline: new Date(now.getTime() - 230 * DAY_MS),
      swapDeadline: new Date(now.getTime() - 225 * DAY_MS),
    },
  ]);

  const courses = await Course.create(
    COURSES.map(([code, name]) => ({ code, name, creditHours: 4 }))
  );
  const courseByCode = new Map(courses.map((course) => [course.code, course]));

  const offeringByCode = new Map();
  for (const course of courses) {
    offeringByCode.set(
      course.code,
      await CourseOffering.create({
        course: course._id,
        term: currentTerm._id,
        published: true,
      })
    );
  }

  const slotIdsByGroup = {};
  for (const [groupNumber, week] of Object.entries(GROUP_WEEKS)) {
    const slots = await Slot.create(
      week.map(([code, type, day, startTime, endTime]) => ({
        offering: offeringByCode.get(code)._id,
        course: courseByCode.get(code)._id,
        term: currentTerm._id,
        type,
        groupNumber: Number(groupNumber),
        day,
        startTime,
        endTime,
        room: ROOMS[type],
        maxCapacity: 25,
      }))
    );
    slotIdsByGroup[groupNumber] = slots.map((slot) => slot._id);
  }

  const templates = {};
  for (const groupNumber of [1, 2]) {
    templates[groupNumber] = await ScheduleTemplate.create({
      term: currentTerm._id,
      major: "CS",
      semester: 5,
      groupNumber,
      slots: slotIdsByGroup[groupNumber],
      published: true,
    });
  }

  const staffPassword = "not-used-in-tests";
  const [advisor, removedAdvisor, coordinator, administrator] = await User.create([
    { fullName: "Dina Samir", email: "dina.samir@guc.edu.eg", password: staffPassword, role: "advisor", inAdvisingSystem: true },
    { fullName: "Removed Advisor", email: "removed.advisor@guc.edu.eg", password: staffPassword, role: "advisor", inAdvisingSystem: false },
    { fullName: "Project Coordinator", email: "coordinator@guc.edu.eg", password: staffPassword, role: "coordinator" },
    { fullName: "System Administrator", email: "admin@guc.edu.eg", password: staffPassword, role: "administrator" },
  ]);

  const students = {};
  for (const [key, user] of Object.entries({
    hana: studentUser("64-12355", "Hana Khaled", "normal"),
    ziad: studentUser("64-12356", "Ziad Fathy", "normal"),
    youssef: studentUser("64-12349", "Youssef Samir", "advising", { assignedAdvisor: advisor._id }),
    salma: studentUser("64-12350", "Salma Adel", "advising"),
    omar: studentUser("64-12347", "Omar Mohamed", "advising"),
    nour: studentUser("64-12348", "Nour Ibrahim", "advising"),
    adam: studentUser("64-12353", "Adam Hany", "advising"),
    laila: studentUser("64-12354", "Laila Amr", "advising"),
    ahmed: studentUser("64-12345", "Ahmed Ali", "advising"),
    farah: studentUser("64-12352", "Farah Tarek", "advising", { active: false }),
  })) {
    students[key] = await User.create(user);
  }

  const allCourseIds = courses.map((course) => course._id);
  const schedule = (student, fields) => ({
    student: student._id,
    term: currentTerm._id,
    courses: allCourseIds,
    ...fields,
  });

  await StudentSchedule.create([
    schedule(students.hana, { studentType: "normal", template: templates[1]._id, slots: slotIdsByGroup[1], status: "Schedule Assigned" }),
    // Same student, earlier term: must never be returned as the current schedule
    { student: students.hana._id, term: pastTerm._id, studentType: "normal", courses: [], slots: [], status: "Swap Completed" },
    schedule(students.youssef, { studentType: "advising", slots: slotIdsByGroup[2], status: "Processed", processedAt: now, processedBy: coordinator._id }),
    schedule(students.salma, { studentType: "advising", slots: [], status: "Draft" }),
    schedule(students.omar, { studentType: "advising", slots: slotIdsByGroup[1], status: "Ready for Student Review" }),
    schedule(students.nour, { studentType: "advising", slots: slotIdsByGroup[2], status: "Pending Approval" }),
    schedule(students.laila, { studentType: "advising", slots: slotIdsByGroup[1], status: "Reopened", version: 2 }),
    schedule(students.adam, { studentType: "advising", courses: [], slots: [], status: "Not Started" }),
  ]);

  return {
    currentTerm,
    pastTerm,
    staff: { advisor, removedAdvisor, coordinator, administrator },
    students,
  };
}
