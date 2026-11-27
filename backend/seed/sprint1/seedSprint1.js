import "dotenv/config";
import { pathToFileURL } from "node:url";
import mongoose from "mongoose";
import bcrypt from "bcryptjs";

import User from "../../models/User.js";
import Course from "../../models/Course.js";
import AcademicRecord from "../../models/AcademicRecord.js";
import AcademicTerm from "../../models/AcademicTerm.js";
import CourseOffering from "../../models/CourseOffering.js";
import Slot from "../../models/Slot.js";
import ScheduleTemplate from "../../models/ScheduleTemplate.js";
import StudentSchedule from "../../models/StudentSchedule.js";
import WalletTransaction from "../../models/WalletTransaction.js";
import Notification from "../../models/Notification.js";
import { parseCairoDate } from "../../utils/cairoTime.js";

/*
|--------------------------------------------------------------------------
| Seeds the database with the data required by the "Evaluation DB" sheet,
| plus the extra data needed to demo Sprint 1 (normal students, advisor
| assignments, academic history, one term of schedules and a wallet).
| Safe to run repeatedly: users, courses, the term, offerings, slots and
| templates are upserted, seeded students' academic records are
| regenerated, and student schedules, wallet history and the Requirement 5
| notification fixtures are only created when missing so changes made
| through the app are kept.
|--------------------------------------------------------------------------
*/

const DEMO_PASSWORD = "Eval@12345";

// The term the seeded students are currently enrolled in
const CURRENT_TERM = { season: "Winter", year: 2026 };

/*
|--------------------------------------------------------------------------
| 1. STAFF
|--------------------------------------------------------------------------
*/

const advisors = [
  { fullName: "Sara Ahmed", email: "sara.ahmed@guc.edu.eg" },
  { fullName: "Mohamed Hassan", email: "mohamed.hassan@guc.edu.eg" },
  { fullName: "Nadia Ali", email: "nadia.ali@guc.edu.eg" },
  { fullName: "Karim Adel", email: "karim.adel@guc.edu.eg" },
  { fullName: "Dina Samir", email: "dina.samir@guc.edu.eg" },
  {fullName: "Mariam Bolbol", email:"mariam.bolbol@student.guc.edu.eg"
  },
];

const staff = [
  {
    fullName: "Project Coordinator",
    email: "coordinator@guc.edu.eg",
    role: "coordinator"
  },
  {
    fullName: "System Administrator",
    email: "admin@guc.edu.eg",
    role: "administrator"
  }
];

/*
|--------------------------------------------------------------------------
| 2. STUDENTS
|--------------------------------------------------------------------------
|
| advisor:    index into `advisors`, or null for "not assigned yet"
| failed:     courses failed in an earlier semester (mandatory candidates)
| unattended: courses not attended in an earlier semester
|
*/

const advisingStudents = [
  {
    studentId: "64-12345",
    fullName: "Ahmed Ali",
    gpa: 3.20,
    major: "CS",
    academicStanding: "Good Academic Standing",
    studyGroup: "3rd semester",
    enrollmentStatus: "active",
    advisingReason: "failedCourses",
    advisor: 0,
    // More than two failed courses in one season (Spring)
    failed: ["ENGD 301", "ELCT 201", "DE 202"],
    unattended: []
  },
  {
    studentId: "64-12346",
    fullName: "Mariam Hassan",
    gpa: 3.50,
    major: "DMET",
    academicStanding: "Good Academic Standing",
    studyGroup: "3rd semester",
    enrollmentStatus: "active",
    advisingReason: "failedCourses",
    advisor: 1,
    failed: ["CHEMp 102", "CHEMt 102", "EDPT 201"],
    unattended: []
  },
  {
    studentId: "64-12347",
    fullName: "Omar Mohamed",
    gpa: 2.80,
    major: "CS",
    academicStanding: "Good Academic Standing",
    studyGroup: "4th semester",
    enrollmentStatus: "active",
    advisingReason: "unattendedCourses",
    advisor: 2,
    failed: [],
    unattended: ["PHYSp 301"]
  },
  {
    studentId: "64-12348",
    fullName: "Nour Ibrahim",
    gpa: 3.75,
    major: "DMET",
    academicStanding: "Probation",
    studyGroup: "4th semester",
    enrollmentStatus: "active",
    advisingReason: "probation",
    advisor: 3,
    failed: ["EDPT 201", "PHYSt 301"],
    unattended: []
  },
  {
    studentId: "64-12349",
    fullName: "Youssef Samir",
    gpa: 2.50,
    major: "CS",
    academicStanding: "Good Academic Standing",
    studyGroup: "5th semester",
    enrollmentStatus: "active",
    advisingReason: "transfer",
    advisor: 4,
    failed: [],
    unattended: []
  },
  {
    studentId: "64-12350",
    fullName: "Salma Adel",
    gpa: 3.90,
    major: "DMET",
    academicStanding: "Probation",
    studyGroup: "5th semester",
    enrollmentStatus: "active",
    advisingReason: "probation",
    advisor: 0,
    failed: ["MATH 401", "ELCT 401"],
    unattended: []
  },
  {
    studentId: "64-12351",
    fullName: "Kareem Mostafa",
    gpa: 2.95,
    major: "CS",
    academicStanding: "Good Academic Standing",
    studyGroup: "6th semester",
    enrollmentStatus: "active",
    advisingReason: "failedCourses",
    advisor: 1,
    // More than two failed courses in one season (Spring)
    failed: ["MATH 401", "ELCT 401", "CSEN 403"],
    unattended: []
  },
  {
    studentId: "64-12352",
    fullName: "Farah Tarek",
    gpa: 3.10,
    major: "DMET",
    academicStanding: "Good Academic Standing",
    studyGroup: "6th semester",
    enrollmentStatus: "inactive",
    advisingReason: "unattendedCourses",
    advisor: 2,
    failed: [],
    unattended: ["MATH 501", "CSEN 605"]
  },
  {
    studentId: "64-12353",
    fullName: "Adam Hany",
    gpa: 2.70,
    major: "CS",
    academicStanding: "Good Academic Standing",
    studyGroup: "7th semester",
    enrollmentStatus: "active",
    advisingReason: "transfer",
    // Left unassigned so assigning an advisor can be demoed
    advisor: null,
    failed: [],
    unattended: []
  },
  {
    studentId: "64-12354",
    fullName: "Laila Amr",
    gpa: 3.80,
    major: "DMET",
    academicStanding: "Probation",
    studyGroup: "7th semester",
    enrollmentStatus: "active",
    advisingReason: "probation",
    advisor: 3,
    failed: ["DMET 602", "DE 404"],
    unattended: []
  },
  {
    studentId: "64-11233",
    fullName: "Nada Ahmed",
    gpa: 2.4,
    major: "CS",
    academicStanding: "Good Academic Standing",
    studyGroup: "9th semester",
    enrollmentStatus: "active",
    advisingReason: "unattendedCourses",
    advisor: 4,
    failed: ["DMET 602", "DE 404"],
    unattended: []
  }
];

// Same major and semester so the whole-schedule swap can be demoed
const normalStudents = [
  {
    studentId: "64-12355",
    fullName: "Hana Khaled",
    gpa: 1.85,
    major: "CS",

    studyGroup: "5th semester",
    enrollmentStatus: "active",
    failed: [],
    unattended: []
  },
  
  {
    studentId: "64-12356",
    fullName: "Ziad Fathy",
    gpa: 2.30,
    major: "CS",

    studyGroup: "5th semester",
    enrollmentStatus: "active",
    failed: [],
    unattended: []
  },
  {
    studentId: "64-12357",
    fullName: "Omar Farouk",
    gpa: 3.10,
    major: "CS",
    studyGroup: "5th semester",
    enrollmentStatus: "active",
    failed: [],
    unattended: []
  },
  {
    studentId: "64-12358",
    fullName: "Laila Hassan",
    gpa: 3.40,
    major: "CS",
    studyGroup: "5th semester",
    enrollmentStatus: "active",
    failed: [],
    unattended: []
  },
  {
    studentId: "64-11111",
    fullName: "Mariam Ahmed",
    gpa: 1.85,
    major: "CS",

    studyGroup: "1st semester",
    enrollmentStatus: "active",
    failed: [],
    unattended: []
  },
  {
    studentId: "64-12359",
    fullName: "Yassin Ali",
    gpa: 2.90,
    major: "CS",
    studyGroup: "5th semester",
    enrollmentStatus: "active",
    failed: [],
    unattended: []
  },
  {
    studentId: "64-12360",
    fullName: "Mariam Nour",
    gpa: 3.60,
    major: "CS",
    studyGroup: "5th semester",
    enrollmentStatus: "active",
    failed: [],
    unattended: []
  },
  {
    studentId: "64-12361",
    fullName: "Kareem Zaki",
    gpa: 2.70,
    major: "CS",
    studyGroup: "5th semester",
    enrollmentStatus: "active",
    failed: [],
    unattended: []
  },
];

/*
|--------------------------------------------------------------------------
| 3. COURSES (from the "MET and DMET Curriculum" sheet)
|--------------------------------------------------------------------------
|
| in:    where the course sits in each major's curriculum,
|        "both" means the same semester for CS and DMET
| hours: [lecture, tutorial, lab]
|
| The "xxxx" Elective I / II and Seminar rows are placeholders without real
| course codes, so they are not included.
|
*/

const curriculumCourses = [
  // 1st semester
  { code: "CSEN 102", name: "Introduction to Computer Science", in: [["both", 1]], hours: [2, 2, 2], prerequisites: [] },
  { code: "MATH 103", name: "Maths", in: [["both", 1]], hours: [4, 4, 0], prerequisites: [] },
  { code: "CHEMp 102", name: "Chemistry", in: [["both", 1]], hours: [0, 0, 2], prerequisites: [] },
  { code: "CHEMt 102", name: "Chemistry", in: [["both", 1]], hours: [2, 2, 0], prerequisites: [] },
  { code: "PHYS 101", name: "Physics", in: [["both", 1]], hours: [3, 2, 0], prerequisites: [] },
  { code: "EDPT 201", name: "Production Technology", in: [["both", 1]], hours: [1, 2, 0], prerequisites: [] },

  // 2nd semester
  { code: "MATH 203", name: "Mathematics I", in: [["both", 2]], hours: [4, 4, 0], prerequisites: ["MATH 103"] },
  { code: "PHYS 202", name: "Physics II", in: [["both", 2]], hours: [3, 2, 0], prerequisites: ["PHYS 101"] },
  { code: "CSEN 202", name: "Introduction to Computer Programming", in: [["both", 2]], hours: [2, 2, 2], prerequisites: ["CSEN 102"] },
  { code: "ENGD 301", name: "Engineering Drawing & Design", in: [["both", 2]], hours: [1, 2, 0], prerequisites: [] },
  { code: "ELCT 201", name: "Digital Logic Design", in: [["both", 2]], hours: [2, 2, 0], prerequisites: [] },

  // 3rd semester
  { code: "MATH 301", name: "Mathematics III", in: [["both", 3]], hours: [4, 4, 0], prerequisites: ["MATH 103", "MATH 203"] },
  { code: "PHYSp 301", name: "Physics III (p)", in: [["both", 3]], hours: [0, 0, 2], prerequisites: [] },
  { code: "PHYSt 301", name: "Physics III (t)", in: [["both", 3]], hours: [3, 2, 0], prerequisites: ["PHYS 101", "PHYS 202"] },
  { code: "ELCT 301", name: "Electric Circuits I", in: [["both", 3]], hours: [2, 2, 2], prerequisites: [] },
  { code: "CSEN 301", name: "Data Structures and Algorithms", in: [["both", 3]], hours: [2, 2, 2], prerequisites: ["CSEN 102", "CSEN 202"] },

  // 4th semester
  { code: "MATH 401", name: "Mathematics IV Probability and Statistics", in: [["both", 4]], hours: [2, 2, 0], prerequisites: ["MATH 103", "MATH 203", "MATH 301"] },
  { code: "CSEN 403", name: "Concepts of Programming Languages", in: [["both", 4]], hours: [2, 2, 0], prerequisites: ["CSEN 202"] },
  { code: "CSIS 402", name: "Computer Organization and System Programming", in: [["both", 4]], hours: [2, 2, 0], prerequisites: ["ELCT 201"] },
  { code: "CSEN 401", name: "Computer Programming Lab", in: [["both", 4]], hours: [2, 0, 2], prerequisites: ["CSEN 202", "CSEN 301"] },
  { code: "ELCT 401", name: "Electric Circuits II", in: [["both", 4]], hours: [2, 2, 2], prerequisites: ["ELCT 301"] },
  { code: "COMM 401", name: "Signal and System Theory", in: [["both", 4]], hours: [2, 2, 2], prerequisites: ["MATH 103"] },

  // 5th semester
  { code: "MATH 501", name: "Mathematics V (Discrete Math)", in: [["both", 5]], hours: [2, 2, 0], prerequisites: [] },
  { code: "DMET 501", name: "Introduction to Media Engineering", in: [["both", 5]], hours: [2, 2, 0], prerequisites: ["CSEN 202"] },
  { code: "CSEN 501", name: "Data Base I", in: [["both", 5]], hours: [2, 2, 2], prerequisites: [] },
  { code: "CSEN 503", name: "Introduction to Communication Networks", in: [["both", 5]], hours: [2, 2, 0], prerequisites: ["CSEN 301"] },
  { code: "CSEN 605", name: "Digital System Design", in: [["both", 5]], hours: [2, 2, 0], prerequisites: [] },
  { code: "CSEN 502", name: "Theory of Computation", in: [["CS", 5]], hours: [4, 2, 0], prerequisites: ["CSEN 202"] },
  // DMET takes it in semester 5, CS in semester 7
  { code: "DMET 502", name: "Computer Graphics", in: [["DMET", 5], ["CS", 7]], hours: [2, 2, 2], prerequisites: ["CSEN 202", "CSEN 301"] },

  // 6th semester
  { code: "CSEN 601", name: "Computer System Architecture", in: [["both", 6]], hours: [2, 2, 2], prerequisites: ["ELCT 201", "CSIS 402"] },
  { code: "CSEN 602", name: "Operating Systems", in: [["both", 6]], hours: [2, 2, 0], prerequisites: ["CSEN 301"] },
  { code: "MNGT 601", name: "Introduction to Management", in: [["both", 6]], hours: [2, 0, 0], prerequisites: [], courseType: "huma" },
  { code: "DMET 602", name: "Network and Media lab", in: [["both", 6]], hours: [2, 0, 2], prerequisites: ["CSEN 503"] },
  { code: "CSEN 603", name: "Software Engineering", in: [["CS", 6]], hours: [2, 0, 2], prerequisites: [] },
  { code: "CSEN 604", name: "Data Bases II", in: [["CS", 6]], hours: [2, 0, 2], prerequisites: ["CSEN 501"] },
  { code: "DMET 601", name: "Web Technologies and Usability", in: [["DMET", 6]], hours: [2, 0, 2], prerequisites: ["CSEN 202"] },
  { code: "DMET 603", name: "Digital Signal Processing", in: [["DMET", 6]], hours: [2, 2, 0], prerequisites: ["COMM 401"] },

  // 7th semester
  { code: "CSEN 701", name: "Embedded System Architecture", in: [["both", 7]], hours: [3, 2, 0], prerequisites: [] },
  { code: "CSEN 703", name: "Analysis and Design of Algorithms", in: [["CS", 7]], hours: [2, 2, 0], prerequisites: [] },
  { code: "CSEN 702", name: "Microprocessors", in: [["CS", 7]], hours: [3, 2, 0], prerequisites: ["CSEN 601"] },
  { code: "CSEN 704", name: "Advanced Computer Lab", in: [["CS", 7]], hours: [0, 0, 4], prerequisites: [] },
  { code: "DMET 702", name: "Visualization and Animation", in: [["DMET", 7]], hours: [3, 2, 2], prerequisites: ["CSEN 202", "CSEN 301", "DMET 502"] },
  { code: "DMET 703", name: "Video and Audio Technology", in: [["DMET", 7]], hours: [2, 2, 0], prerequisites: ["DMET 603"] },
  { code: "DMET 704", name: "Multimedia & Networking", in: [["DMET", 7]], hours: [2, 2, 0], prerequisites: ["CSEN 503"] },
  { code: "DMET 706", name: "Advanced Media Lab", in: [["DMET", 7]], hours: [0, 0, 4], prerequisites: [] },

  // 9th semester (8th is the bachelor project)
  { code: "DMET 901", name: "Computer Vision", in: [["both", 9]], hours: [2, 2, 0], prerequisites: ["DMET 502"] },
  { code: "CSEN 901", name: "Artificial Intelligence", in: [["CS", 9]], hours: [2, 2, 0], prerequisites: ["CSEN 301"] },
  { code: "CSEN 903", name: "Advanced Computer Lab", in: [["CS", 9]], hours: [0, 0, 4], prerequisites: [] },
  { code: "DMET 902", name: "Advanced Video Processing", in: [["DMET", 9]], hours: [2, 2, 0], prerequisites: ["DMET 603", "DMET 703"] },
  { code: "DMET 904", name: "Advanced Media Lab", in: [["DMET", 9]], hours: [0, 0, 4], prerequisites: [] },

  // 10th semester
  { code: "HUMA 1001", name: "Project Management", in: [["both", 10]], hours: [2, 2, 0], prerequisites: [], courseType: "huma" },
  { code: "CSEN 1001", name: "Computer and Network Security", in: [["CS", 10]], hours: [2, 2, 0], prerequisites: [] },
  { code: "CSEN 1002", name: "Advanced Computer Lab", in: [["CS", 10]], hours: [0, 0, 4], prerequisites: [] },
  { code: "CSEN 1003", name: "Compiler", in: [["CS", 10]], hours: [2, 2, 0], prerequisites: ["CSEN 502"] },
  { code: "DMET 1001", name: "Image Processing", in: [["DMET", 10]], hours: [2, 2, 0], prerequisites: ["DMET 603"] },
  { code: "DMET 1002", name: "Advanced Media Lab", in: [["DMET", 10]], hours: [0, 0, 4], prerequisites: [] },
  { code: "DMET 1003", name: "Audio and Acoustics", in: [["DMET", 10]], hours: [2, 2, 0], prerequisites: ["DMET 603", "COMM 401"] },

  // English courses (2 hours each, tutorial only). The sheet only says "usually
  // assigned from semesters 1-4", so these are an exception to the course codes:
  // one English course per semester, AS in semester 1, SM in 2, CPS in 3 and RPW in 4.
  { code: "AS 102", name: "English for Academic Purposes", in: [["both", 1]], hours: [0, 2, 0], prerequisites: [] },
  { code: "SM 101", name: "Scientific Methods", in: [["both", 2]], hours: [0, 2, 0], prerequisites: [] },
  { code: "CPS 402", name: "Communication and Presentation Skills", in: [["both", 3]], hours: [0, 2, 0], prerequisites: [] },
  { code: "RPW 401", name: "Research Paper Writing", in: [["both", 4]], hours: [0, 2, 0], prerequisites: [] },

  // German courses (4 hours each, humanities)
  { code: "DE 101", name: "German 1", in: [["both", 1]], hours: [0, 4, 0], prerequisites: [], courseType: "huma" },
  { code: "DE 202", name: "German 2", in: [["both", 2]], hours: [0, 4, 0], prerequisites: [], courseType: "huma" },
  { code: "DE 303", name: "German 3", in: [["both", 3]], hours: [0, 4, 0], prerequisites: [], courseType: "huma" },
  { code: "DE 404", name: "German 4", in: [["both", 4]], hours: [0, 4, 0], prerequisites: [], courseType: "huma" }
];

/*
|--------------------------------------------------------------------------
| 4. TEN EXISTING ELECTIVES
|--------------------------------------------------------------------------
|
| The curriculum only has "Elective I / II" placeholders in semesters 9 and
| 10 (2 lecture + 2 tutorial hours), so these are evaluation records with
| the same hours.
|
*/

const electives = [
  { code: "ELEC 001", name: "Web Application Development" },
  { code: "ELEC 002", name: "Mobile Application Development" },
  { code: "ELEC 003", name: "Machine Learning" },
  { code: "ELEC 004", name: "Cloud Computing" },
  { code: "ELEC 005", name: "Game Development" },
  { code: "ELEC 006", name: "Computer Graphics Applications" },
  { code: "ELEC 007", name: "Digital Media Production" },
  { code: "ELEC 008", name: "Network Security" },
  { code: "ELEC 009", name: "Data Mining" },
  { code: "ELEC 010", name: "Human Computer Interaction" }
].map((elective) => ({
  ...elective,
  in: [["both", 9]],
  hours: [2, 2, 0],
  prerequisites: [],
  courseType: "elective"
}));


/*
|--------------------------------------------------------------------------
| 5. Academic Term
|--------------------------------------------------------------------------
|*/

const academicTerms=[
  {
    "academicYear": 2026/2027,
    "season": "Winter",
    "termStart": "2026-09-20",
    "termEnd": "2027-01-15",
    "teachingStart": "2026-09-27",
    "teachingEnd": "2026-12-31",
    "advisingDeadline": "2026-10-20",
    "swapDeadline": "2026-10-10"
  },
  {
    "academicYear": 2026/2027,
    "season": "Spring",
    "termStart": "2027-02-07",
    "termEnd": "2027-06-10",
    "teachingStart": "2027-02-14",
    "teachingEnd": "2027-05-27",
    "advisingDeadline": "2027-03-01",
    "swapDeadline": "2027-02-21"
  }
]
 



/*
|--------------------------------------------------------------------------
| 5. CURRENT TERM SCHEDULES
|--------------------------------------------------------------------------
|
| One term with published CS semester 5 offerings and two standard groups
| that have the same courses on different days/times, so assigning a group,
| viewing a weekly schedule and viewing swap destinations can be demoed.
|
*/

const SCHEDULE_TERM = {
  academicYear: "2026/2027",
  season: "Winter",
  // Calendar days in Cairo: starts at 00:00 Cairo, ends and deadlines at the end of that day
  termStart: parseCairoDate("2026-09-20"),
  termEnd: parseCairoDate("2027-01-31", { endOfDay: true }),
  teachingStart: parseCairoDate("2026-10-04"),
  teachingEnd: parseCairoDate("2027-01-14", { endOfDay: true }),
  advisingDeadline: parseCairoDate("2026-10-15", { endOfDay: true }),
  swapDeadline: parseCairoDate("2026-10-20", { endOfDay: true })
};

/*
|--------------------------------------------------------------------------
| 6.Academic Term
|--------------------------------------------------------------------------
|*/

[
  {
    "academicYear": 2026/2027,
    "season": "Winter",
    "termStart": "2026-09-20",
    "termEnd": "2027-01-15",
    "teachingStart": "2026-09-27",
    "teachingEnd": "2026-12-31",
    "advisingDeadline": "2026-10-20",
    "swapDeadline": "2026-10-10"
  },
  {
    "academicYear": 2026/2027,
    "season": "Spring",
    "termStart": "2027-02-07",
    "termEnd": "2027-06-10",
    "teachingStart": "2027-02-14",
    "teachingEnd": "2027-05-27",
    "advisingDeadline": "2027-03-01",
    "swapDeadline": "2027-02-21"
  }
]


const SEMESTER_5_CS_COURSES = [
  "MATH 501",
  "DMET 501",
  "CSEN 501",
  "CSEN 503",
  "CSEN 605",
  "CSEN 502"
];

const SLOT_CAPACITY = { Lecture: 4, Tutorial: 2, Lab: 2 };

// Group 1's week: [course, type, day, start, end]
const GROUP_1_WEEK = [
  ["MATH 501", "Lecture", "Saturday", "08:15", "10:15"],
  ["MATH 501", "Tutorial", "Saturday", "10:30", "12:30"],
  ["DMET 501", "Lecture", "Sunday", "08:15", "10:15"],
  ["DMET 501", "Tutorial", "Sunday", "10:30", "12:30"],
  ["CSEN 501", "Lecture", "Monday", "08:15", "10:15"],
  ["CSEN 501", "Tutorial", "Monday", "10:30", "12:30"],
  ["CSEN 501", "Lab", "Monday", "13:00", "15:00"],
  // Slot allows one lecture per group, so CSEN 502's 4 lecture hours are one meeting
  ["CSEN 502", "Lecture", "Tuesday", "08:15", "12:15"],
  ["CSEN 502", "Tutorial", "Tuesday", "13:00", "15:00"],
  ["CSEN 503", "Lecture", "Wednesday", "08:15", "10:15"],
  ["CSEN 503", "Tutorial", "Wednesday", "10:30", "12:30"],
  ["CSEN 605", "Lecture", "Thursday", "08:15", "10:15"],
  ["CSEN 605", "Tutorial", "Thursday", "10:30", "12:30"]
];

// Group 2 meets two hours later in different rooms, so the groups never share a room
const GROUP_2_SHIFT_MINUTES = 120;

const ROOMS = {
  1: { Lecture: "H1", Tutorial: "C3.101", Lab: "C7.201" },
  2: { Lecture: "H2", Tutorial: "C3.102", Lab: "C7.202" }
};

/*
| Student schedules, created only when the student has none for the term.
| Ziad Fathy (64-12356) is left unassigned so assigning a group can be demoed.
|
| group:      standard group whose template (normal) or slots (advising) are used
| processedBy: email of the staff member who processed the schedule
*/
const STUDENT_SCHEDULES = [
  {
    studentId: "64-12355",
    studentType: "normal",
    group: 1,
    courses: SEMESTER_5_CS_COURSES,
    status: "Schedule Assigned",
    processedBy: "coordinator@guc.edu.eg"
  },
  {
    studentId: "64-12349",
    studentType: "advising",
    group: 2,
    courses: SEMESTER_5_CS_COURSES,
    status: "Processed",
    processedBy: "dina.samir@guc.edu.eg"
  },
  {
    // Incomplete draft: courses chosen, no slots yet, hidden from the student
    studentId: "64-12350",
    studentType: "advising",
    group: null,
    courses: ["MATH 501", "DMET 501", "CSEN 501", "CSEN 503", "CSEN 605"],
    status: "Draft",
    processedBy: null
  }
];

// Requirement 5 demo inbox. Permanent welcome/onboarding copy for one
// existing account of each stakeholder role. Mariam Hassan also has two
// extra notes so her inbox can show unread and already-read messages.
// Inserted once per recipient + title. A later seed run does not update
// these rows, so a read flag set in the app is kept, and a notification
// the app already created with the same recipient and title is left as-is.
// Recipients are resolved by studentId or email, never by ObjectId.
const NOTIFICATION_FIXTURES = [
  {
    studentId: "64-12355",
    title: "Welcome to the Scheduling System",
    message: "Your normal student account is ready. Use Schedule to see the weekly timetable in this demo. This message does not register you for courses or change a group.",
    type: "welcome",
    link: "/",
    read: false,
    createdAt: new Date("2026-10-01T09:00:00.000Z")
  },
  {
    studentId: "64-12346",
    title: "Where to review your profile",
    message: "Profile shows the name, student ID, major, and academic standing already stored for your demo account. Opening it does not change those details.",
    type: "welcome",
    link: "/profile",
    read: true,
    readAt: new Date("2026-10-01T10:00:00.000Z"),
    createdAt: new Date("2026-10-01T09:00:00.000Z")
  },
  {
    studentId: "64-12346",
    title: "How to use notifications",
    message: "Open a message to mark it as read. Read messages stay in the list. Marking a message as read does not change your academic record.",
    type: "welcome",
    link: "/notifications",
    read: false,
    createdAt: new Date("2026-10-02T09:00:00.000Z")
  },
  {
    studentId: "64-12346",
    title: "Welcome to the Scheduling System",
    message: "Your advising student account is ready. Messages for you will appear in this inbox. This welcome does not submit preferences, assign an advisor, or publish a schedule.",
    type: "welcome",
    link: "/notifications",
    read: false,
    createdAt: new Date("2026-10-03T09:00:00.000Z")
  },
  {
    email: "sara.ahmed@guc.edu.eg",
    title: "Welcome to the Scheduling System",
    message: "Your advisor account is ready. Advising Students opens the list available in this demo. This welcome does not assign or remove a student.",
    type: "welcome",
    link: "/advisor/students",
    read: false,
    createdAt: new Date("2026-10-01T09:00:00.000Z")
  },
  {
    email: "coordinator@guc.edu.eg",
    title: "Welcome to the Scheduling System",
    message: "Your coordinator account is ready. Student Directory lists the demo students. This welcome does not import accounts or change a schedule.",
    type: "welcome",
    link: "/students",
    read: false,
    createdAt: new Date("2026-10-01T09:00:00.000Z")
  },
  {
    email: "admin@guc.edu.eg",
    title: "Welcome to the Scheduling System",
    message: "Your administrator account is ready. Course Catalogue and Academic Terms are available in this demo. This welcome does not create a course or change a term.",
    type: "welcome",
    link: "/course-catalogue",
    read: false,
    createdAt: new Date("2026-10-01T09:00:00.000Z")
  },
  // Unread test notifications, one per role, to check Req 5 end to end: they show
  // in the inbox as unread, and opening one marks it read.
  {
    studentId: "64-12355",
    title: "Test notification (unread)",
    message: "This is an unread test notification. Open it and it should be marked as read and stay in your list.",
    type: "test",
    link: "/notifications",
    read: false,
    createdAt: new Date("2026-10-10T09:00:00.000Z")
  },
  {
    studentId: "64-12346",
    title: "Test notification (unread)",
    message: "This is an unread test notification. Open it and it should be marked as read and stay in your list.",
    type: "test",
    link: "/notifications",
    read: false,
    createdAt: new Date("2026-10-10T09:00:00.000Z")
  },
  {
    email: "sara.ahmed@guc.edu.eg",
    title: "Test notification (unread)",
    message: "This is an unread test notification. Open it and it should be marked as read and stay in your list.",
    type: "test",
    link: "/notifications",
    read: false,
    createdAt: new Date("2026-10-10T09:00:00.000Z")
  },
  {
    email: "coordinator@guc.edu.eg",
    title: "Test notification (unread)",
    message: "This is an unread test notification. Open it and it should be marked as read and stay in your list.",
    type: "test",
    link: "/notifications",
    read: false,
    createdAt: new Date("2026-10-10T09:00:00.000Z")
  },
  {
    email: "admin@guc.edu.eg",
    title: "Test notification (unread)",
    message: "This is an unread test notification. Open it and it should be marked as read and stay in your list.",
    type: "test",
    link: "/notifications",
    read: false,
    createdAt: new Date("2026-10-10T09:00:00.000Z")
  }
];

// Instructors are plain names: CourseOffering.instructors is [String].
// Keyed by course code, covering every course in seed.js.
const INSTRUCTORS_BY_COURSE = {
  // 1st semester
  "CSEN 102": ["Dr. Karim Adel"],
  "MATH 103": ["Dr. Ahmed Hassan"],
  "CHEMp 102": ["Dr. Nermine Adel"],
  "CHEMt 102": ["Dr. Nermine Adel"],
  "PHYS 101": ["Dr. Tamer Fouad"],
  "EDPT 201": ["Dr. Ayman Zaki"],
  "AS 102": ["Ms. Nadine Farouk"],
  "DE 101": ["Ms. Anna Becker"],

  // 2nd semester
  "SM 101": ["Ms. Jessica Miller"],
  "MATH 203": ["Dr. Hala Mansour"],
  "PHYS 202": ["Dr. Rania Said"],
  "CSEN 202": ["Dr. Salma Nabil"],
  "ENGD 301": ["Dr. Heba Ramzy"],
  "ELCT 201": ["Dr. Khaled Morsi"],
  "DE 202": ["Mr. Lukas Weber"],

  // 3rd semester
  "CPS 402": ["Ms. Nadine Farouk"],
  "MATH 301": ["Dr. Ahmed Hassan"],
  "PHYSp 301": ["Dr. Tamer Fouad"],
  "PHYSt 301": ["Dr. Rania Said"],
  "ELCT 301": ["Dr. Ayman Zaki"],
  "CSEN 301": ["Dr. Omar Fathy"],
  "DE 303": ["Ms. Anna Becker"],

  // 4th semester
  "MATH 401": ["Dr. Hala Mansour"],
  "CSEN 403": ["Dr. Laila Samir", "Dr. Youssef Hany"],
  "CSIS 402": ["Dr. Heba Ramzy"],
  "CSEN 401": ["Dr. Youssef Hany"],
  "ELCT 401": ["Dr. Khaled Morsi"],
  "COMM 401": ["Dr. Ayman Zaki"],
  "RPW 401": ["Ms. Jessica Miller"],
  "DE 404": ["Mr. Lukas Weber"],

  // 5th semester
  "MATH 501": ["Dr. Ahmed Hassan"],
  "DMET 501": ["Dr. Mona Khaled"],
  "CSEN 501": ["Dr. Karim Adel", "Dr. Salma Nabil"],
  "CSEN 503": ["Dr. Omar Fathy"],
  "CSEN 605": ["Dr. Laila Samir"],
  "CSEN 502": ["Dr. Youssef Hany"],
  "DMET 502": ["Dr. Mona Khaled"],

  // 6th semester
  "CSEN 601": ["Dr. Hesham Gamal"],
  "CSEN 602": ["Dr. Dalia Wael"],
  "MNGT 601": ["Dr. Amr Salah"],
  "DMET 602": ["Dr. Sherif Tarek"],
  "CSEN 603": ["Dr. Mostafa Reda", "Dr. Karim Adel"],
  "CSEN 604": ["Dr. Karim Adel"],
  "DMET 601": ["Dr. Yasmine Anwar"],
  "DMET 603": ["Dr. Walid Nasser", "Dr. Mona Khaled"],

  // 7th semester
  "CSEN 701": ["Dr. Salma Nabil"],
  "CSEN 703": ["Dr. Omar Fathy"],
  "CSEN 702": ["Dr. Laila Samir", "Dr. Youssef Hany"],
  "CSEN 704": ["Dr. Youssef Hany"],
  "DMET 702": ["Dr. Mona Khaled"],
  "DMET 703": ["Dr. Sherif Tarek"],
  "DMET 704": ["Dr. Yasmine Anwar"],
  "DMET 706": ["Dr. Walid Nasser", "Dr. Mona Khaled"],

  // 9th semester
  "DMET 901": ["Dr. Mona Khaled"],
  "CSEN 901": ["Dr. Hesham Gamal"],
  "CSEN 903": ["Dr. Dalia Wael"],
  "DMET 902": ["Dr. Sherif Tarek"],
  "DMET 904": ["Dr. Yasmine Anwar"],

  // 10th semester
  "HUMA 1001": ["Dr. Amr Salah"],
  "CSEN 1001": ["Dr. Mostafa Reda", "Dr. Karim Adel"],
  "CSEN 1002": ["Dr. Karim Adel"],
  "CSEN 1003": ["Dr. Salma Nabil"],
  "DMET 1001": ["Dr. Walid Nasser", "Dr. Mona Khaled"],
  "DMET 1002": ["Dr. Mona Khaled"],
  "DMET 1003": ["Dr. Sherif Tarek"],

  // Electives
  "ELEC 001": ["Dr. Sameh Lotfy"],
  "ELEC 002": ["Dr. Reem Ashraf"],
  "ELEC 003": ["Dr. Hossam Eid"],
  "ELEC 004": ["Dr. Marwa Ismail", "Dr. Tarek Gaber"],
  "ELEC 005": ["Dr. Tarek Gaber"],
  "ELEC 006": ["Dr. Sameh Lotfy"],
  "ELEC 007": ["Dr. Reem Ashraf"],
  "ELEC 008": ["Dr. Hossam Eid", "Dr. Marwa Ismail"],
  "ELEC 009": ["Dr. Marwa Ismail"],
  "ELEC 010": ["Dr. Tarek Gaber"],
};

// Ahmed Ali's wallet history, oldest first; created only if he has none
const WALLET_HISTORY = {
  studentId: "64-12345",
  transactions: [
    {
      type: "credit",
      amount: 2400,
      description: "Refund of cancelled extra-hours payment",
      createdAt: new Date("2026-09-10T10:00:00Z")
    },
    {
      type: "debit",
      amount: 800,
      description: "Extra-hours payment from wallet",
      createdAt: new Date("2026-09-25T10:00:00Z")
    }
  ]
};

/*
|--------------------------------------------------------------------------
| HELPERS
|--------------------------------------------------------------------------
*/

// GUC grading scale (lower is better)
const PASSING_GRADES = [
  ["A+", 0.7], ["A", 1.0], ["A-", 1.3],
  ["B+", 1.7], ["B", 2.0], ["B-", 2.3],
  ["C+", 2.7], ["C", 3.0], ["C-", 3.3],
  ["D+", 3.7], ["D", 4.0]
];
const FAIL_POINTS = 5.0;

function toCourseDocument(course) {
  const [lectureHours, tutorialHours, labHours] = course.hours;
  const totalHours = lectureHours + tutorialHours + labHours;

  const curriculum = course.in.flatMap(([major, semester]) =>
    major === "both"
      ? [{ major: "CS", semester }, { major: "DMET", semester }]
      : [{ major, semester }]
  );

  const majors = new Set(curriculum.map((entry) => entry.major));

  return {
    code: course.code,
    name: course.name,
    creditHours: totalHours,
    lectureHours,
    tutorialHours,
    labHours,
    totalHours,
    courseType: course.courseType || "core",
    faculty: "MET",
    major: majors.size === 2 ? "both" : [...majors][0],
    recommendedSemester: Math.min(...curriculum.map((entry) => entry.semester)),
    curriculum,
    offeringSeason: ["Winter", "Spring"],
    prerequisites: course.prerequisites,
    possibleInstructors: INSTRUCTORS_BY_COURSE[course.code] || [],
    active: true
  };
}

// Students log in with a GUC email built from their name (first.last), like
// advisors do. The student ID stays a separate field and is not used to log in.
function studentEmail(fullName) {
  const [first, ...rest] = fullName.trim().toLowerCase().split(/\s+/);
  const last = rest[rest.length - 1] ?? "";

  return `${[first, last].filter(Boolean).join(".")}@student.guc.edu.eg`;
}

function shiftTime(time, minutes) {
  const [hours, mins] = time.split(":").map(Number);
  const total = hours * 60 + mins + minutes;
  const pad = (value) => String(value).padStart(2, "0");

  return `${pad(Math.floor(total / 60))}:${pad(total % 60)}`;
}

function groupWeek(groupNumber) {
  const shift = (groupNumber - 1) * GROUP_2_SHIFT_MINUTES;

  return GROUP_1_WEEK.map(([code, type, day, start, end]) => ({
    code,
    type,
    day,
    startTime: shiftTime(start, shift),
    endTime: shiftTime(end, shift),
    room: ROOMS[groupNumber][type]
  }));
}

async function seedCurrentTermSchedules(coursesByCode) {
  const term = await AcademicTerm.findOneAndUpdate(
    { academicYear: SCHEDULE_TERM.academicYear, season: SCHEDULE_TERM.season },
    { $set: SCHEDULE_TERM },
    { upsert: true, returnDocument: "after", runValidators: true }
  );

  // Offerings, eligible for every major whose curriculum has the course in semester 5
  const offeringsByCode = new Map();

  for (const code of SEMESTER_5_CS_COURSES) {
    const course = coursesByCode.get(code);
    const eligibleGroups = course.curriculum
      .filter((entry) => entry.semester === 5)
      .map((entry) => ({ major: entry.major, semester: entry.semester }));

    offeringsByCode.set(
      code,
      await CourseOffering.findOneAndUpdate(
        { course: course._id, term: term._id },
      { $set: { eligibleGroups, published: true, instructors: INSTRUCTORS_BY_COURSE[code] ?? [] } },
        { upsert: true, returnDocument: "after", runValidators: true }
      )
    );
  }

  // Slots and one published CS semester 5 template per group
  const slotIdsByGroup = new Map();

  for (const groupNumber of [1, 2]) {
    const slotIds = [];

    for (const meeting of groupWeek(groupNumber)) {
      const offering = offeringsByCode.get(meeting.code);
      const slot = await Slot.findOneAndUpdate(
        { offering: offering._id, type: meeting.type, groupNumber },
        {
          $set: {
            course: offering.course,
            term: term._id,
            day: meeting.day,
            startTime: meeting.startTime,
            endTime: meeting.endTime,
            room: meeting.room,
            maxCapacity: SLOT_CAPACITY[meeting.type]
          }
        },
        { upsert: true, returnDocument: "after", runValidators: true }
      );

      slotIds.push(slot._id);
    }

    slotIdsByGroup.set(groupNumber, slotIds);
  }

  const templatesByGroup = new Map();

  for (const [groupNumber, slotIds] of slotIdsByGroup) {
    templatesByGroup.set(
      groupNumber,
      await ScheduleTemplate.findOneAndUpdate(
        { term: term._id, major: "CS", semester: 5, groupNumber },
        { $set: { slots: slotIds, published: true } },
        { upsert: true, returnDocument: "after", runValidators: true }
      )
    );
  }

  // Student schedules: only inserted, so a group assigned through the app is kept
  for (const schedule of STUDENT_SCHEDULES) {
    const student = await User.findOne({ studentId: schedule.studentId });
    const processedBy = schedule.processedBy
      ? await User.findOne({ email: schedule.processedBy })
      : null;

    const fields = {
      student: student._id,
      term: term._id,
      studentType: schedule.studentType,
      courses: schedule.courses.map((code) => coursesByCode.get(code)._id),
      slots: schedule.group ? slotIdsByGroup.get(schedule.group) : [],
      status: schedule.status
    };

    if (schedule.studentType === "normal") {
      fields.template = templatesByGroup.get(schedule.group)._id;
    }

    if (processedBy) {
      fields.processedAt = SCHEDULE_TERM.termStart;
      fields.processedBy = processedBy._id;
    }

    await StudentSchedule.updateOne(
      { student: student._id, term: term._id },
      { $setOnInsert: fields },
      { upsert: true, runValidators: true }
    );
  }

  // assignedCount always matches the schedules that hold each slot in the term
  const counts = await StudentSchedule.aggregate([
    { $match: { term: term._id } },
    { $unwind: "$slots" },
    { $group: { _id: "$slots", count: { $sum: 1 } } }
  ]);
  const countBySlot = new Map(counts.map((entry) => [String(entry._id), entry.count]));
  const termSlots = await Slot.find({ term: term._id }, { _id: 1 });

  await Slot.bulkWrite(
    termSlots.map((slot) => ({
      updateOne: {
        filter: { _id: slot._id },
        update: { $set: { assignedCount: countBySlot.get(String(slot._id)) || 0 } }
      }
    }))
  );

  return term;
}

async function seedWalletHistory() {
  const student = await User.findOne({ studentId: WALLET_HISTORY.studentId });

  if (await WalletTransaction.exists({ student: student._id })) {
    return;
  }

  let balance = 0;
  const transactions = WALLET_HISTORY.transactions.map((transaction) => {
    balance += transaction.type === "credit" ? transaction.amount : -transaction.amount;

    return { ...transaction, student: student._id, balanceAfter: balance };
  });

  await WalletTransaction.insertMany(transactions);
  await User.updateOne(
    { _id: student._id },
    { $set: { walletBalance: balance } },
    { runValidators: true }
  );
}

function notificationRecipientFilter(fixture) {
  const hasStudentId = Boolean(fixture.studentId);
  const hasEmail = Boolean(fixture.email);

  if (hasStudentId === hasEmail) {
    throw new Error(
      `Notification "${fixture.title}" must identify its recipient by studentId or email`
    );
  }

  return hasStudentId
    ? { studentId: fixture.studentId }
    : { email: fixture.email };
}

export async function seedNotificationFixtures() {
  let inserted = 0;
  let existing = 0;

  for (const fixture of NOTIFICATION_FIXTURES) {
    const filter = notificationRecipientFilter(fixture);
    const recipient = await User.findOne(filter);

    if (!recipient) {
      throw new Error(
        `Cannot seed notification "${fixture.title}": no user matching ${JSON.stringify(filter)}`
      );
    }

    const doc = {
      recipient: recipient._id,
      title: fixture.title,
      message: fixture.message,
      type: fixture.type,
      read: fixture.read,
      createdAt: fixture.createdAt,
      updatedAt: fixture.createdAt
    };

    if (fixture.link) {
      doc.link = fixture.link;
    }

    if (fixture.readAt) {
      doc.readAt = fixture.readAt;
    }

    // timestamps: false so a later run does not refresh updatedAt on a row
    // that already exists. $setOnInsert is applied only when the row is created.
    const result = await Notification.updateOne(
      { recipient: recipient._id, title: fixture.title },
      { $setOnInsert: doc },
      { upsert: true, timestamps: false, runValidators: true }
    );

    if (result.upsertedCount > 0) inserted += 1;
    else existing += 1;
  }

  return { total: NOTIFICATION_FIXTURES.length, inserted, existing };
}

// Walks back from the current term one regular semester at a time
// (Winter 2026 -> Spring 2026 -> Winter 2025 -> ...)
function termStepsBack(steps) {
  let { season, year } = CURRENT_TERM;

  for (let i = 0; i < steps; i++) {
    if (season === "Winter") {
      season = "Spring";
    } else {
      season = "Winter";
      year -= 1;
    }
  }

  const academicYear =
    season === "Winter" ? `${year}/${year + 1}` : `${year - 1}/${year}`;

  return { season, academicYear };
}

// Picks passing grades that vary from course to course but keep the
// student's overall GPA close to their seeded GPA.
function makeGradePicker(targetGpa, startingPoints, startingHours) {
  const wiggle = [-0.5, 0.4, -0.2, 0.5, -0.3, 0.1];
  let points = startingPoints;
  let hours = startingHours;
  let index = 0;

  return (creditHours) => {
    const currentGpa = hours > 0 ? points / hours : targetGpa;
    const desired = Math.min(
      4.0,
      Math.max(0.7, targetGpa + wiggle[index % wiggle.length] + (targetGpa - currentGpa) * 2)
    );

    const [grade, gradePoints] = PASSING_GRADES.reduce((best, candidate) =>
      Math.abs(candidate[1] - desired) < Math.abs(best[1] - desired)
        ? candidate
        : best
    );

    points += gradePoints * creditHours;
    hours += creditHours;
    index += 1;

    return { grade, gradePoints };
  };
}

function buildAcademicRecords(student, studentDoc, coursesByCode, courseDocs) {
  const coursesInSemester = (semester) =>
    courseDocs.filter((course) =>
      course.curriculum.some(
        (entry) => entry.major === student.major && entry.semester === semester
      )
    );

  // Failed and unattended courses must come from semesters already taken
  for (const code of [...student.failed, ...student.unattended]) {
    const course = coursesByCode.get(code);
    const semester = course?.curriculum.find(
      (entry) => entry.major === student.major
    )?.semester;

    if (!semester || semester >= student.currentSemester) {
      throw new Error(
        `${student.studentId}: ${code} is not a past course for a semester ${student.currentSemester} ${student.major} student`
      );
    }
  }

  const failedHours = student.failed.reduce(
    (sum, code) => sum + coursesByCode.get(code).creditHours,
    0
  );
  const pickGrade = makeGradePicker(
    student.gpa,
    failedHours * FAIL_POINTS,
    failedHours
  );

  const records = [];

  for (let semester = 1; semester <= student.currentSemester; semester++) {
    const term = termStepsBack(student.currentSemester - semester);

    for (const course of coursesInSemester(semester)) {
      const record = {
        student: studentDoc._id,
        course: course._id,
        courseCode: course.code,
        academicYear: term.academicYear,
        season: term.season,
        semester,
        creditHours: course.creditHours
      };

      if (semester === student.currentSemester) {
        record.status = "inProgress";
      } else if (student.failed.includes(course.code)) {
        record.status = "failed";
        record.grade = "F";
        record.gradePoints = FAIL_POINTS;
      } else if (student.unattended.includes(course.code)) {
        record.status = "unattended";
      } else {
        record.status = "passed";
        Object.assign(record, pickGrade(course.creditHours));
      }

      records.push(record);
    }
  }

  return records;
}

function calculateGpa(records) {
  const graded = records.filter((record) => record.gradePoints);
  const hours = graded.reduce((sum, record) => sum + record.creditHours, 0);
  const points = graded.reduce(
    (sum, record) => sum + record.gradePoints * record.creditHours,
    0
  );

  return hours > 0 ? points / hours : null;
}

async function upsertUser(filter, fields) {
  return User.findOneAndUpdate(
    filter,
    { $set: fields },
    { upsert: true, returnDocument: "after", runValidators: true }
  );
}

/*
|--------------------------------------------------------------------------
| SEED DATABASE
|--------------------------------------------------------------------------
*/

export async function seedDatabase() {
  try {
    if (!process.env.MONGO_URI) {
      throw new Error("MONGO_URI is missing from your .env file");
    }

    await mongoose.connect(process.env.MONGO_URI);

    console.log("=================================");
    console.log("MongoDB connected successfully");
    console.log("=================================");

    // Every course code used as a prerequisite must exist in the catalogue
    const allCourses = [...curriculumCourses, ...electives];
    const knownCodes = new Set(allCourses.map((course) => course.code));

    for (const course of allCourses) {
      for (const prerequisite of course.prerequisites) {
        if (!knownCodes.has(prerequisite)) {
          throw new Error(
            `${course.code} has unknown prerequisite "${prerequisite}"`
          );
        }
      }
    }

    /*
    | Courses
    */

    const courseDocs = [];

    for (const course of allCourses) {
      courseDocs.push(
        await Course.findOneAndUpdate(
          { code: course.code },
          { $set: toCourseDocument(course) },
          { upsert: true, returnDocument: "after", runValidators: true }
        )
      );
    }

    const coursesByCode = new Map(
      courseDocs.map((course) => [course.code, course])
    );

    console.log(`${courseDocs.length} courses created/updated`);

    /*
    | Staff
    */

    const hashedPassword = await bcrypt.hash(DEMO_PASSWORD, 10);

    const advisorDocs = [];

    for (const advisor of advisors) {
      advisorDocs.push(
        await upsertUser(
          { email: advisor.email },
          {
            fullName: advisor.fullName,
            email: advisor.email,
            password: hashedPassword,
            role: "advisor",
            active: true,
            inAdvisingSystem: true
          }
        )
      );
    }

    for (const account of staff) {
      await upsertUser(
        { email: account.email },
        {
          fullName: account.fullName,
          email: account.email,
          password: hashedPassword,
          role: account.role,
          active: true
        }
      );
    }

    console.log(`${advisorDocs.length} advisors, 1 coordinator, 1 administrator created/updated`);

    /*
    | Students and their academic records
    */

    const allStudents = [
      ...advisingStudents.map((student) => ({ ...student, studentType: "advising" })),
      ...normalStudents.map((student) => ({ ...student, studentType: "normal" }))
    ].map((student) => ({
      ...student,
      currentSemester: parseInt(student.studyGroup, 10)
    }));

    const studentDocs = [];
    const records = [];

    for (const student of allStudents) {
      const fields = {
        fullName: student.fullName,
        email: studentEmail(student.fullName),
        password: hashedPassword,
        role: "student",
        studentType: student.studentType,
        studentId: student.studentId,
        faculty: "MET",
        major: student.major,
        currentSemester: student.currentSemester,
        studyGroup: student.studyGroup,
        gpa: student.gpa,
        academicStanding: student.academicStanding,
        enrollmentStatus: student.enrollmentStatus,
        active: student.enrollmentStatus === "active"
      };

      const unset = {};

      if (student.studentType === "advising") {
        fields.advisingReason = student.advisingReason;

        if (student.advisor === null) {
          unset.assignedAdvisor = "";
        } else {
          fields.assignedAdvisor = advisorDocs[student.advisor]._id;
        }
      } else {
        unset.advisingReason = "";
        unset.assignedAdvisor = "";
      }

      const update = { $set: fields };

      if (Object.keys(unset).length > 0) {
        update.$unset = unset;
      }

      const studentDoc = await User.findOneAndUpdate(
        { studentId: student.studentId },
        update,
        { upsert: true, returnDocument: "after", runValidators: true }
      );

      studentDocs.push(studentDoc);
      records.push(
        ...buildAcademicRecords(student, studentDoc, coursesByCode, courseDocs)
      );
    }

    await AcademicRecord.deleteMany({
      student: { $in: studentDocs.map((doc) => doc._id) }
    });
    await AcademicRecord.insertMany(records);

    console.log(
      `${advisingStudents.length} advising + ${normalStudents.length} normal students created/updated`
    );
    console.log(`${records.length} academic records created`);

    /*
    | Current term schedules and wallet history
    */

    const scheduleTerm = await seedCurrentTermSchedules(coursesByCode);
    await seedWalletHistory();
    await seedNotificationFixtures();

    console.log(
      `${scheduleTerm.season} ${scheduleTerm.academicYear} term, offerings, slots, templates and schedules created/updated`
    );

    /*
    | Summary
    */

    console.log("");
    console.log("=================================");
    console.log("DATABASE SEED COMPLETE");
    console.log("=================================");
    console.log("Advising students:", await User.countDocuments({ role: "student", studentType: "advising" }));
    console.log("Normal students:", await User.countDocuments({ role: "student", studentType: "normal" }));
    console.log("Advisors:", await User.countDocuments({ role: "advisor" }));
    console.log("Coordinators:", await User.countDocuments({ role: "coordinator" }));
    console.log("Administrators:", await User.countDocuments({ role: "administrator" }));
    console.log("Total courses:", await Course.countDocuments());
    console.log("Electives:", await Course.countDocuments({ courseType: "elective" }));
    console.log("Academic records:", await AcademicRecord.countDocuments());
    console.log("Academic terms:", await AcademicTerm.countDocuments());
    console.log("Course offerings:", await CourseOffering.countDocuments());
    console.log("Slots:", await Slot.countDocuments());
    console.log("Schedule templates:", await ScheduleTemplate.countDocuments());
    console.log("Student schedules:", await StudentSchedule.countDocuments());
    console.log("Wallet transactions:", await WalletTransaction.countDocuments());
    console.log("Notifications:", await Notification.countDocuments());
    console.log("");
    console.log("Seeded GPA vs GPA from generated grades:");

    for (const student of allStudents) {
      const doc = studentDocs.find((d) => d.studentId === student.studentId);
      const studentRecords = records.filter((r) => r.student.equals(doc._id));
      const calcGpa = calculateGpa(studentRecords);
      const gpaString = calcGpa !== null ? calcGpa.toFixed(2) : "N/A";

      console.log(
        `  ${student.studentId} ${student.fullName.padEnd(15)} ${student.gpa.toFixed(2)} vs ${gpaString}`
      );
    }

    console.log("=================================");
    console.log("Demo password:", DEMO_PASSWORD);
    console.log("=================================");
  } catch (error) {
    console.error("");
    console.error("SEEDING FAILED");
    console.error(error);
    process.exitCode = 1;
  } finally {
    await mongoose.disconnect();
    console.log("MongoDB disconnected");
  }
}

// import.meta.main is the ES-module equivalent of CommonJS require.main === module.
// The path comparison covers Node versions that do not define import.meta.main.
const ranAsScript = import.meta.main === true
  || (process.argv[1] != null
    && import.meta.url === pathToFileURL(process.argv[1]).href);

if (ranAsScript) {
  seedDatabase();
}
