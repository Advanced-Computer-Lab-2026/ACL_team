import "dotenv/config";
import mongoose from "mongoose";
import bcrypt from "bcryptjs";

import User from "./models/User.js";
import Course from "./models/Course.js";
import AcademicRecord from "./models/AcademicRecord.js";

/*
|--------------------------------------------------------------------------
| Seeds the database with the data required by the "Evaluation DB" sheet,
| plus the extra data needed to demo Sprint 1 (normal students, advisor
| assignments, academic history). Safe to run repeatedly: users and courses
| are upserted, and seeded students' academic records are regenerated.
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
  { fullName: "Dina Samir", email: "dina.samir@guc.edu.eg" }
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
  }
];

// Same major and semester so the whole-schedule swap can be demoed
const normalStudents = [
  {
    studentId: "64-12355",
    fullName: "Hana Khaled",
    gpa: 1.85,
    major: "CS",
    academicStanding: "Good Academic Standing",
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
    academicStanding: "Good Academic Standing",
    studyGroup: "5th semester",
    enrollmentStatus: "active",
    failed: [],
    unattended: []
  }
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

  // English courses (2 hours each). The sheet says semesters 1-4 without
  // specifics, so the semester follows the first digit of the code.
  { code: "AS 102", name: "English for Academic Purposes", in: [["both", 1]], hours: [2, 0, 0], prerequisites: [] },
  { code: "SM 101", name: "Scientific Methods", in: [["both", 1]], hours: [2, 0, 0], prerequisites: [] },
  { code: "CPS 402", name: "Communication and Presentation Skills", in: [["both", 4]], hours: [2, 0, 0], prerequisites: [] },
  { code: "RPW 401", name: "Research Paper Writing", in: [["both", 4]], hours: [2, 0, 0], prerequisites: [] },

  // German courses (4 hours each, humanities)
  { code: "DE 101", name: "German 1", in: [["both", 1]], hours: [2, 2, 0], prerequisites: [], courseType: "huma" },
  { code: "DE 202", name: "German 2", in: [["both", 2]], hours: [2, 2, 0], prerequisites: [], courseType: "huma" },
  { code: "DE 303", name: "German 3", in: [["both", 3]], hours: [2, 2, 0], prerequisites: [], courseType: "huma" },
  { code: "DE 404", name: "German 4", in: [["both", 4]], hours: [2, 2, 0], prerequisites: [], courseType: "huma" }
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
    courseType: course.courseType || "core",
    faculty: "MET",
    major: majors.size === 2 ? "both" : [...majors][0],
    recommendedSemester: Math.min(...curriculum.map((entry) => entry.semester)),
    curriculum,
    offeringSeason: ["Winter", "Spring"],
    prerequisites: course.prerequisites,
    lectureHours,
    tutorialHours,
    labHours,
    totalHours,
    active: true
  };
}

function studentEmail(studentId) {
  return `${studentId.replace("-", "")}@student.guc.edu.eg`;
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

async function seedDatabase() {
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
            active: true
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
        email: studentEmail(student.studentId),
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
    console.log("");
    console.log("Seeded GPA vs GPA from generated grades:");

    for (const student of allStudents) {
      const doc = studentDocs.find((d) => d.studentId === student.studentId);
      const studentRecords = records.filter((r) => r.student.equals(doc._id));

      console.log(
        `  ${student.studentId} ${student.fullName.padEnd(15)} ${student.gpa.toFixed(2)} vs ${calculateGpa(studentRecords).toFixed(2)}`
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

seedDatabase();
