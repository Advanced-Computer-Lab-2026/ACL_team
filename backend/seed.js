import "dotenv/config";
import mongoose from "mongoose";
import bcrypt from "bcryptjs";

import User from "./models/User.js";
import Course from "./models/Course.js";

const DEMO_PASSWORD = "Eval@12345";

/*
|--------------------------------------------------------------------------
| 1. ADVISING STUDENTS
|--------------------------------------------------------------------------
*/

const students = [
  {
    studentId: "64-12345",
    fullName: "Ahmed Ali",
    gpa: 3.20,
    major: "CS",
    academicStanding: "Good Academic Standing",
    studyGroup: "3rd semester",
    enrollmentStatus: "active"
  },
  {
    studentId: "64-12346",
    fullName: "Mariam Hassan",
    gpa: 3.50,
    major: "DMET",
    academicStanding: "Good Academic Standing",
    studyGroup: "3rd semester",
    enrollmentStatus: "active"
  },
  {
    studentId: "64-12347",
    fullName: "Omar Mohamed",
    gpa: 2.80,
    major: "CS",
    academicStanding: "Good Academic Standing",
    studyGroup: "4th semester",
    enrollmentStatus: "active"
  },
  {
    studentId: "64-12348",
    fullName: "Nour Ibrahim",
    gpa: 3.75,
    major: "DMET",
    academicStanding: "Probation",
    studyGroup: "4th semester",
    enrollmentStatus: "active"
  },
  {
    studentId: "64-12349",
    fullName: "Youssef Samir",
    gpa: 2.50,
    major: "CS",
    academicStanding: "Good Academic Standing",
    studyGroup: "5th semester",
    enrollmentStatus: "active"
  },
  {
    studentId: "64-12350",
    fullName: "Salma Adel",
    gpa: 3.90,
    major: "DMET",
    academicStanding: "Probation",
    studyGroup: "5th semester",
    enrollmentStatus: "active"
  },
  {
    studentId: "64-12351",
    fullName: "Kareem Mostafa",
    gpa: 2.95,
    major: "CS",
    academicStanding: "Good Academic Standing",
    studyGroup: "6th semester",
    enrollmentStatus: "active"
  },
  {
    studentId: "64-12352",
    fullName: "Farah Tarek",
    gpa: 3.10,
    major: "DMET",
    academicStanding: "Good Academic Standing",
    studyGroup: "6th semester",
    enrollmentStatus: "inactive"
  },
  {
    studentId: "64-12353",
    fullName: "Adam Hany",
    gpa: 2.70,
    major: "CS",
    academicStanding: "Good Academic Standing",
    studyGroup: "7th semester",
    enrollmentStatus: "active"
  },
  {
    studentId: "64-12354",
    fullName: "Laila Amr",
    gpa: 3.80,
    major: "DMET",
    academicStanding: "Probation",
    studyGroup: "7th semester",
    enrollmentStatus: "active"
  }
];

/*
|--------------------------------------------------------------------------
| 2. ADVISORS
|--------------------------------------------------------------------------
*/

const advisors = [
  {
    fullName: "Sara Ahmed",
    email: "sara.ahmed@guc.edu.eg"
  },
  {
    fullName: "Mohamed Hassan",
    email: "mohamed.hassan@guc.edu.eg"
  },
  {
    fullName: "Nadia Ali",
    email: "nadia.ali@guc.edu.eg"
  },
  {
    fullName: "Karim Adel",
    email: "karim.adel@guc.edu.eg"
  },
  {
    fullName: "Dina Samir",
    email: "dina.samir@guc.edu.eg"
  }
];

/*
|--------------------------------------------------------------------------
| 3. COORDINATOR + ADMINISTRATOR
|--------------------------------------------------------------------------
*/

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
| 4. COURSES FROM MET AND DMET CURRICULUM
|--------------------------------------------------------------------------
|
| These are taken from the uploaded "MET and DMET Curriculum" sheet.
|
| The xxxx Elective I / II rows are NOT included because they are
| placeholders rather than actual named courses.
|
*/

const curriculumCourses = [
  {
    code: "CSEN 102",
    name: "Introduction to Computer Science",
    semester: 1,
    lectureHours: 2,
    tutorialHours: 2,
    labHours: 2,
    prerequisites: []
  },

  {
    code: "MATH 103",
    name: "Maths",
    semester: 1,
    lectureHours: 4,
    tutorialHours: 4,
    labHours: 0,
    prerequisites: []
  },

  {
    code: "CHEMp 102",
    name: "Chemistry",
    semester: 1,
    lectureHours: 0,
    tutorialHours: 0,
    labHours: 2,
    prerequisites: []
  },

  {
    code: "CHEMt 102",
    name: "Chemistry",
    semester: 1,
    lectureHours: 2,
    tutorialHours: 2,
    labHours: 0,
    prerequisites: []
  },

  {
    code: "PHYS 101",
    name: "Physics",
    semester: 1,
    lectureHours: 3,
    tutorialHours: 2,
    labHours: 0,
    prerequisites: []
  },

  {
    code: "EDPT 201",
    name: "Production Technology",
    semester: 1,
    lectureHours: 1,
    tutorialHours: 2,
    labHours: 0,
    prerequisites: []
  },

  {
    code: "MATH 203",
    name: "Mathematics I",
    semester: 2,
    lectureHours: 4,
    tutorialHours: 4,
    labHours: 0,
    prerequisites: ["MATH 103"]
  },

  {
    code: "PHYS 202",
    name: "Physics II",
    semester: 2,
    lectureHours: 3,
    tutorialHours: 2,
    labHours: 0,
    prerequisites: ["PHYS 101"]
  },

  {
    code: "CSEN 202",
    name: "Introduction to Computer Programming",
    semester: 2,
    lectureHours: 2,
    tutorialHours: 2,
    labHours: 2,
    prerequisites: ["CSEN 102"]
  },

  {
    code: "ENGD 301",
    name: "Engineering Drawing & Design",
    semester: 2,
    lectureHours: 1,
    tutorialHours: 2,
    labHours: 0,
    prerequisites: []
  },

  {
    code: "ELCT 201",
    name: "Digital Logic Design",
    semester: 2,
    lectureHours: 2,
    tutorialHours: 2,
    labHours: 0,
    prerequisites: []
  },

  {
    code: "MATH 301",
    name: "Mathematics III",
    semester: 3,
    lectureHours: 4,
    tutorialHours: 4,
    labHours: 0,
    prerequisites: ["MATH 103", "MATH 203"]
  },

  {
    code: "PHYSp 301",
    name: "Physics III (p)",
    semester: 3,
    lectureHours: 0,
    tutorialHours: 0,
    labHours: 2,
    prerequisites: []
  },

  {
    code: "PHYSt 301",
    name: "Physics III (t)",
    semester: 3,
    lectureHours: 3,
    tutorialHours: 2,
    labHours: 0,
    prerequisites: ["PHYS 101", "PHYS 202"]
  },

  {
    code: "ELCT 301",
    name: "Electric Circuits I",
    semester: 3,
    lectureHours: 2,
    tutorialHours: 2,
    labHours: 2,
    prerequisites: []
  },

  {
    code: "CSEN 301",
    name: "Data Structures and Algorithms",
    semester: 3,
    lectureHours: 2,
    tutorialHours: 2,
    labHours: 2,
    prerequisites: ["CSEN 102", "CSEN 202"]
  },

  {
    code: "MATH 401",
    name: "Mathematics IV Probability and Statistics",
    semester: 4,
    lectureHours: 2,
    tutorialHours: 2,
    labHours: 0,
    prerequisites: ["MATH 103", "MATH 203", "MATH 301"]
  },

  {
    code: "CSEN 403",
    name: "Concepts of Programming Languages",
    semester: 4,
    lectureHours: 2,
    tutorialHours: 2,
    labHours: 0,
    prerequisites: ["CSEN 202"]
  },

  {
    code: "CSIS 402",
    name: "Computer Organization and System Programming",
    semester: 4,
    lectureHours: 2,
    tutorialHours: 2,
    labHours: 0,
    prerequisites: ["ELCT 201"]
  },

  {
    code: "CSEN 401",
    name: "Computer Programming Lab",
    semester: 4,
    lectureHours: 2,
    tutorialHours: 0,
    labHours: 2,
    prerequisites: ["CSEN 202", "CSEN 301"]
  },

  {
    code: "ELCT 401",
    name: "Electric Circuits II",
    semester: 4,
    lectureHours: 2,
    tutorialHours: 2,
    labHours: 2,
    prerequisites: ["ELCT 301"]
  },

  {
    code: "COMM 401",
    name: "Signal and System Theory",
    semester: 4,
    lectureHours: 2,
    tutorialHours: 2,
    labHours: 2,
    prerequisites: ["MATH 103"]
  },

  {
    code: "MATH 501",
    name: "Mathematics V (Discrete Math)",
    semester: 5,
    lectureHours: 2,
    tutorialHours: 2,
    labHours: 0,
    prerequisites: []
  },

  {
    code: "DMET 501",
    name: "Introduction to Media Engineering",
    semester: 5,
    lectureHours: 2,
    tutorialHours: 2,
    labHours: 0,
    prerequisites: ["CSEN 202"]
  },

  {
    code: "CSEN 501",
    name: "Data Base I",
    semester: 5,
    lectureHours: 2,
    tutorialHours: 2,
    labHours: 2,
    prerequisites: []
  },

  {
    code: "CSEN 503",
    name: "Introduction to Communication Networks",
    semester: 5,
    lectureHours: 2,
    tutorialHours: 2,
    labHours: 0,
    prerequisites: ["CSEN 301"]
  },

  {
    code: "CSEN 605",
    name: "Digital System Design",
    semester: 5,
    lectureHours: 2,
    tutorialHours: 2,
    labHours: 0,
    prerequisites: []
  },

  {
    code: "CSEN 502",
    name: "Theory of Computation",
    semester: 5,
    lectureHours: 4,
    tutorialHours: 2,
    labHours: 0,
    prerequisites: ["CSEN 202"]
  },

  {
    code: "DMET 502",
    name: "Computer Graphics",
    semester: 5,
    lectureHours: 2,
    tutorialHours: 2,
    labHours: 2,
    prerequisites: ["CSEN 202", "CSEN 301"]
  },

  {
    code: "CSEN 601",
    name: "Computer System Architecture",
    semester: 6,
    lectureHours: 2,
    tutorialHours: 2,
    labHours: 2,
    prerequisites: ["ELCT 201", "CSIS 402"]
  },

  {
    code: "CSEN 602",
    name: "Operating Systems",
    semester: 6,
    lectureHours: 2,
    tutorialHours: 2,
    labHours: 0,
    prerequisites: ["CSEN 301"]
  },

  {
    code: "MNGT 601",
    name: "Introduction to Management",
    semester: 6,
    lectureHours: 2,
    tutorialHours: 0,
    labHours: 0,
    prerequisites: []
  },

  {
    code: "DMET 602",
    name: "Network and Media lab",
    semester: 6,
    lectureHours: 2,
    tutorialHours: 0,
    labHours: 2,
    prerequisites: ["CSEN 503"]
  },

  {
    code: "CSEN 603",
    name: "Software Engineering",
    semester: 6,
    lectureHours: 2,
    tutorialHours: 0,
    labHours: 2,
    prerequisites: []
  },

  {
    code: "CSEN 604",
    name: "Data Bases II",
    semester: 6,
    lectureHours: 2,
    tutorialHours: 0,
    labHours: 2,
    prerequisites: ["CSEN 501"]
  },

  {
    code: "DMET 601",
    name: "Web Technologies and Usability",
    semester: 6,
    lectureHours: 2,
    tutorialHours: 0,
    labHours: 2,
    prerequisites: ["CSEN 202"]
  },

  {
    code: "DMET 603",
    name: "Digital Signal Processing",
    semester: 6,
    lectureHours: 2,
    tutorialHours: 2,
    labHours: 0,
    prerequisites: ["COMM 401"]
  },

  {
    code: "CSEN 701",
    name: "Embedded System Architecture",
    semester: 7,
    lectureHours: 3,
    tutorialHours: 2,
    labHours: 0,
    prerequisites: []
  },

  {
    code: "CSEN 703",
    name: "Analysis and Design of Algorithms",
    semester: 7,
    lectureHours: 2,
    tutorialHours: 2,
    labHours: 0,
    prerequisites: []
  },

  {
    code: "CSEN 702",
    name: "Microprocessors",
    semester: 7,
    lectureHours: 3,
    tutorialHours: 2,
    labHours: 0,
    prerequisites: ["CSEN 601"]
  },

  {
    code: "CSEN 704",
    name: "Advanced Computer Lab",
    semester: 7,
    lectureHours: 0,
    tutorialHours: 0,
    labHours: 4,
    prerequisites: []
  },

  {
    code: "DMET 702",
    name: "Visualization and Animation",
    semester: 7,
    lectureHours: 3,
    tutorialHours: 2,
    labHours: 2,
    prerequisites: ["CSEN 202", "CSEN 301", "DMET 502"]
  },

  {
    code: "DMET 703",
    name: "Video and Audio Technology",
    semester: 7,
    lectureHours: 2,
    tutorialHours: 2,
    labHours: 0,
    prerequisites: ["DMET 603"]
  },

  {
    code: "DMET 704",
    name: "Multimedia & Networking",
    semester: 7,
    lectureHours: 2,
    tutorialHours: 2,
    labHours: 0,
    prerequisites: ["CSEN 503"]
  },

  {
    code: "DMET 706",
    name: "Advanced Media Lab",
    semester: 7,
    lectureHours: 0,
    tutorialHours: 0,
    labHours: 4,
    prerequisites: []
  },

  {
    code: "DMET 901",
    name: "Computer Vision",
    semester: 9,
    lectureHours: 2,
    tutorialHours: 2,
    labHours: 0,
    prerequisites: ["DMET 502"]
  },

  {
    code: "CSEN 901",
    name: "Artificial Intelligence",
    semester: 9,
    lectureHours: 2,
    tutorialHours: 2,
    labHours: 0,
    prerequisites: ["CSEN 301"]
  },

  {
    code: "CSEN 903",
    name: "Advanced Computer Lab",
    semester: 9,
    lectureHours: 0,
    tutorialHours: 0,
    labHours: 4,
    prerequisites: []
  },

  {
    code: "DMET 902",
    name: "Advanced Video Processing",
    semester: 9,
    lectureHours: 2,
    tutorialHours: 2,
    labHours: 0,
    prerequisites: ["DMET 603", "DMET 703"]
  },

  {
    code: "DMET 904",
    name: "Advanced Media Lab",
    semester: 9,
    lectureHours: 0,
    tutorialHours: 0,
    labHours: 4,
    prerequisites: []
  },

  {
    code: "HUMA 1001",
    name: "Project Management",
    semester: 10,
    lectureHours: 2,
    tutorialHours: 2,
    labHours: 0,
    prerequisites: []
  },

  {
    code: "CSEN 1001",
    name: "Computer and Network Security",
    semester: 10,
    lectureHours: 2,
    tutorialHours: 2,
    labHours: 0,
    prerequisites: []
  },

  {
    code: "CSEN 1002",
    name: "Advanced Computer Lab",
    semester: 10,
    lectureHours: 0,
    tutorialHours: 0,
    labHours: 4,
    prerequisites: []
  },

  {
    code: "CSEN 1003",
    name: "Compiler",
    semester: 10,
    lectureHours: 2,
    tutorialHours: 2,
    labHours: 0,
    prerequisites: ["CSEN 502"]
  },

  {
    code: "DMET 1001",
    name: "Image Processing",
    semester: 10,
    lectureHours: 2,
    tutorialHours: 2,
    labHours: 0,
    prerequisites: ["DMET 603"]
  },

  {
    code: "DMET 1002",
    name: "Advanced Media Lab",
    semester: 10,
    lectureHours: 0,
    tutorialHours: 0,
    labHours: 4,
    prerequisites: []
  },

  {
    code: "DMET 1003",
    name: "Audio and Acoustics",
    semester: 10,
    lectureHours: 2,
    tutorialHours: 2,
    labHours: 0,
    prerequisites: ["DMET 603", "COMM 401"]
  }
];

/*
|--------------------------------------------------------------------------
| 5. TEN EXISTING ELECTIVES
|--------------------------------------------------------------------------
|
| The curriculum sheet only contains "Elective I / Elective II"
| placeholders and does not provide 10 elective names.
|
| Therefore these are separate evaluation records.
|
*/

const electives = [
  {
    code: "ELEC 001",
    name: "Web Application Development"
  },
  {
    code: "ELEC 002",
    name: "Mobile Application Development"
  },
  {
    code: "ELEC 003",
    name: "Machine Learning"
  },
  {
    code: "ELEC 004",
    name: "Cloud Computing"
  },
  {
    code: "ELEC 005",
    name: "Game Development"
  },
  {
    code: "ELEC 006",
    name: "Computer Graphics Applications"
  },
  {
    code: "ELEC 007",
    name: "Digital Media Production"
  },
  {
    code: "ELEC 008",
    name: "Network Security"
  },
  {
    code: "ELEC 009",
    name: "Data Mining"
  },
  {
    code: "ELEC 010",
    name: "Human Computer Interaction"
  }
];

/*
|--------------------------------------------------------------------------
| HELPER FUNCTIONS
|--------------------------------------------------------------------------
*/

function getMajorFromCode(code) {
  if (code.startsWith("DMET")) {
    return "DMET";
  }

  if (
    code.startsWith("CSEN") ||
    code.startsWith("CSIS")
  ) {
    return "CS";
  }

  return "both";
}

function calculateCreditHours(course) {
  /*
   * The curriculum note says:
   * 2 hours = 1 lecture/tutorial/lab.
   *
   * So:
   * (lecture + tutorial + lab) / 2
   */

  return Math.max(
    1,
    Math.round(
      (
        course.lectureHours +
        course.tutorialHours +
        course.labHours
      ) / 2
    )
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
      throw new Error(
        "MONGO_URI is missing from your .env file"
      );
    }

    await mongoose.connect(process.env.MONGO_URI);

    console.log("=================================");
    console.log("MongoDB connected successfully");
    console.log("=================================");

    /*
    |--------------------------------------------------------------------------
    | PASSWORD
    |--------------------------------------------------------------------------
    */

    const hashedPassword = await bcrypt.hash(
      DEMO_PASSWORD,
      10
    );

    /*
    |--------------------------------------------------------------------------
    | CREATE 10 ADVISING STUDENTS
    |--------------------------------------------------------------------------
    */

    for (const student of students) {
      const email =
        `${student.studentId.replace("-", "")}` +
        "@student.guc.edu.eg";

      await User.findOneAndUpdate(
        {
          studentId: student.studentId
        },
        {
          $set: {
            fullName: student.fullName,
            email,
            password: hashedPassword,

            role: "advisingStudent",

            studentType: "advising",

            studentId: student.studentId,

            faculty: "MET",

            major: student.major,

            gpa: student.gpa,

            academicStanding:
              student.academicStanding,

            studyGroup:
              student.studyGroup,

            enrollmentStatus:
              student.enrollmentStatus,

            active:
              student.enrollmentStatus === "active"
          }
        },
        {
          upsert: true,
          returnDocument: "after",
          runValidators: true
        }
      );
    }

    console.log(
      "10 advising students created/updated"
    );

    /*
    |--------------------------------------------------------------------------
    | CREATE 5 ADVISORS
    |--------------------------------------------------------------------------
    */

    for (const advisor of advisors) {
      await User.findOneAndUpdate(
        {
          email: advisor.email
        },
        {
          $set: {
            fullName: advisor.fullName,
            email: advisor.email,
            password: hashedPassword,
            role: "advisor",
            active: true
          }
        },
        {
          upsert: true,
          returnDocument: "after",
          runValidators: true
        }
      );
    }

    console.log(
      "5 advisors created/updated"
    );

    /*
    |--------------------------------------------------------------------------
    | CREATE COORDINATOR + ADMINISTRATOR
    |--------------------------------------------------------------------------
    */

    for (const account of staff) {
      await User.findOneAndUpdate(
        {
          email: account.email
        },
        {
          $set: {
            fullName: account.fullName,
            email: account.email,
            password: hashedPassword,
            role: account.role,
            active: true
          }
        },
        {
          upsert: true,
          returnDocument: "after",
          runValidators: true
        }
      );
    }

    console.log(
      "Coordinator and administrator created/updated"
    );

    /*
    |--------------------------------------------------------------------------
    | CREATE CURRICULUM COURSES
    |--------------------------------------------------------------------------
    */

    for (const course of curriculumCourses) {
      const existingCourse =
        await Course.findOne({
          code: course.code
        });

      const creditHours =
        calculateCreditHours(course);

      const major =
        getMajorFromCode(course.code);

      if (!existingCourse) {
        await Course.create({
          code: course.code,

          name: course.name,

          creditHours,

          courseType: "core",

          faculty: "MET",

          major,

          recommendedSemester:
            course.semester,

          offeringSeason: [
            "Winter",
            "Spring"
          ],

          prerequisites:
            course.prerequisites,

          lectureHours:
            course.lectureHours,

          tutorialHours:
            course.tutorialHours,

          labHours:
            course.labHours,

          totalHours:
            course.lectureHours +
            course.tutorialHours +
            course.labHours,

          active: true
        });
      } else {
        await Course.findOneAndUpdate(
          {
            code: course.code
          },
          {
            $set: {
              name: course.name,

              creditHours,

              courseType: "core",

              faculty: "MET",

              major,

              recommendedSemester:
                course.semester,

              offeringSeason: [
                "Winter",
                "Spring"
              ],

              prerequisites:
                course.prerequisites,

              lectureHours:
                course.lectureHours,

              tutorialHours:
                course.tutorialHours,

              labHours:
                course.labHours,

              totalHours:
                course.lectureHours +
                course.tutorialHours +
                course.labHours,

              active: true
            }
          },
          {
            returnDocument: "after",
            runValidators: true
          }
        );
      }
    }

    console.log(
      `${curriculumCourses.length} curriculum courses created/updated`
    );

    /*
    |--------------------------------------------------------------------------
    | CREATE 10 ELECTIVES
    |--------------------------------------------------------------------------
    */

    for (const elective of electives) {
      await Course.findOneAndUpdate(
        {
          code: elective.code
        },
        {
          $set: {
            code: elective.code,

            name: elective.name,

            creditHours: 3,

            courseType: "elective",

            faculty: "MET",

            major: "both",

            recommendedSemester: 7,

            offeringSeason: [
              "Winter",
              "Spring"
            ],

            prerequisites: [],

            lectureHours: 2,

            tutorialHours: 2,

            labHours: 2,

            totalHours: 6,

            active: true
          }
        },
        {
          upsert: true,
          returnDocument: "after",
          runValidators: true
        }
      );
    }

    console.log(
      "10 electives created/updated"
    );

    /*
    |--------------------------------------------------------------------------
    | FINAL COUNTS
    |--------------------------------------------------------------------------
    */

    const studentCount =
      await User.countDocuments({
        role: "advisingStudent"
      });

    const advisorCount =
      await User.countDocuments({
        role: "advisor"
      });

    const coordinatorCount =
      await User.countDocuments({
        role: "coordinator"
      });

    const adminCount =
      await User.countDocuments({
        role: "administrator"
      });

    const courseCount =
      await Course.countDocuments();

    const electiveCount =
      await Course.countDocuments({
        courseType: "elective"
      });

    console.log("");
    console.log("=================================");
    console.log("DATABASE SEED COMPLETE");
    console.log("=================================");
    console.log(
      "Advising students:",
      studentCount
    );
    console.log(
      "Advisors:",
      advisorCount
    );
    console.log(
      "Coordinators:",
      coordinatorCount
    );
    console.log(
      "Administrators:",
      adminCount
    );
    console.log(
      "Total courses:",
      courseCount
    );
    console.log(
      "Electives:",
      electiveCount
    );
    console.log("=================================");
    console.log(
      "Demo password:",
      DEMO_PASSWORD
    );
    console.log("=================================");
  } catch (error) {
    console.error("");
    console.error("SEEDING FAILED");
    console.error(error);
  } finally {
    await mongoose.disconnect();
    console.log("MongoDB disconnected");
  }
}

seedDatabase();
