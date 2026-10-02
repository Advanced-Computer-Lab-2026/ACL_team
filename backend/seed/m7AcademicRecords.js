import mongoose from "mongoose";
import User from "../models/User.js";
import Course from "../models/Course.js";
import AcademicRecord from "../models/AcademicRecord.js";

/**
 * seedM7AdditionalRecords
 * Adds specific a-priori academic records to a few advising students to cover
 * evaluation edge cases that the generic seed.js logic doesn't handle:
 * 1. Failing a course then passing it in a Makeup season.
 * 2. Ensuring bachelor-project eligibility (all English courses done).
 */
async function seedM7AdditionalRecords() {
  console.log("Seeding additional M7 academic records for evaluation cases...");

  // Case A: Recovery Path (Failed -> Passed in First Makeup)
  // Student: Ahmed Ali (64-12345) - failed ENGD 301 in 2nd semester
  const ahmed = await User.findOne({ studentId: "64-12345" });
  const engd301 = await Course.findOne({ code: "ENGD 301" });

  if (ahmed && engd301) {
    // Check if the makeup record already exists to keep it idempotent
    const exists = await AcademicRecord.findOne({
      student: ahmed._id,
      course: engd301._id,
      season: "First Makeup",
    });

    if (!exists) {
      await AcademicRecord.create({
        student: ahmed._id,
        course: engd301._id,
        courseCode: "ENGD 301",
        academicYear: "2025/2026",
        season: "First Makeup",
        semester: 2,
        status: "passed",
        grade: "B",
        gradePoints: 2.0,
        creditHours: engd301.creditHours,
      });
      console.log(`  Added First Makeup pass for Ahmed Ali (ENGD 301)`);
    }
  }

  // Case B: Second Makeup (Only if student has 1 or 2 failed courses)
  // Student: Nour Ibrahim (64-12348) - failed EDPT 201 and PHYSt 301
  const nour = await User.findOne({ studentId: "64-12348" });
  const edpt201 = await Course.findOne({ code: "EDPT 201" });

  if (nour && edpt201) {
    const exists = await AcademicRecord.findOne({
      student: nour._id,
      course: edpt201._id,
      season: "Second Makeup",
    });

    if (!exists) {
      await AcademicRecord.create({
        student: nour._id,
        course: edpt201._id,
        courseCode: "EDPT 201",
        academicYear: "2025/2026",
        season: "Second Makeup",
        semester: 1,
        status: "passed",
        grade: "C+",
        gradePoints: 2.7,
        creditHours: edpt201.creditHours,
      });
      console.log(`  Added Second Makeup pass for Nour Ibrahim (EDPT 201)`);
    }
  }

  // Case C: Bachelor Project Eligibility (Ensure all English courses done)
  // Student: Youssef Samir (64-12349)
  const youssef = await User.findOne({ studentId: "64-12349" });
  const englishCourses = ["AS 102", "SM 101", "CPS 402", "RPW 401"];

  if (youssef) {
    for (const code of englishCourses) {
      const course = await Course.findOne({ code });
      if (!course) continue;

      const exists = await AcademicRecord.findOne({
        student: youssef._id,
        course: course._id,
        status: "passed",
      });

      if (!exists) {
        await AcademicRecord.create({
          student: youssef._id,
          course: course._id,
          courseCode: code,
          academicYear: "2025/2026",
          season: "Winter", // Simplification for seed
          semester: course.recommendedSemester || 1,
          status: "passed",
          grade: "A",
          gradePoints: 1.0,
          creditHours: course.creditHours,
        });
      }
    }
    console.log(`  Ensured English courses are completed for Youssef Samir`);
  }

  console.log("M7 additional records seeding complete.");
}

export default seedM7AdditionalRecords;
