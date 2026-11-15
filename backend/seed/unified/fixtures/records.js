/*
 * Transcript rows use studentId and courseCode. A writer resolves those to
 * ObjectIds. Years and seasons are labels. They are not AcademicTerm ids,
 * because AcademicRecord does not reference AcademicTerm.
 *
 * Odd semesters sit in Winter and even semesters sit in Spring. The walk
 * starts at Winter 2026/2027 or Spring 2026/2027 and steps backward, which
 * is the same calendar step the original seed uses. Summer is not a
 * transcript season.
 */

import { coursesFor } from "./courses.js";
import { FAIL_GRADE, assignPassingGrades, transcriptGpa } from "./grades.js";

const SEASON_ORDER = ["Winter", "Spring", "Summer", "First Makeup", "Second Makeup"];

export function recordOrder(record) {
  const startYear = parseInt(String(record.academicYear).split("/")[0], 10) || 0;

  return startYear * 10 + SEASON_ORDER.indexOf(record.season);
}

/*
 * Even-semester students keep their approved semester numbers. They finished
 * the previous odd semester in Winter 2025/2026, missed Spring 2025/2026, and
 * are not enrolled in the open Winter 2026/2027. Spring 2026/2027 is the
 * term where they resume. The missed spring is a synthetic delay, not a
 * completed attempt.
 */
export const DELAYED_RESUMPTION = Object.freeze({
  studentIds: Object.freeze(["64-12347", "64-12348", "64-12351", "64-12352"]),
  lastCompletedOddTerm: "2025/2026:Winter",
  missedTerm: "2025/2026:Spring",
  openTermWithoutEnrollment: "2026/2027:Winter",
  resumeTerm: "2026/2027:Spring",
  note: "Synthetic delay. Semester numbers, failures, GPA and standing stay as approved. The gap is the missed Spring 2025/2026.",
});

function enrollmentAnchor(semester) {
  return semester % 2 === 1
    ? { season: "Winter", year: 2026 }
    : { season: "Spring", year: 2027 };
}

function termForSemester(student, semester) {
  const steps = student.currentSemester - semester;

  if (student.currentSemester % 2 === 1) {
    return termStepsBack(enrollmentAnchor(student.currentSemester), steps);
  }

  if (steps === 0) {
    return { season: "Spring", academicYear: "2026/2027" };
  }

  return termStepsBack({ season: "Winter", year: 2025 }, steps - 1);
}

function termStepsBack(anchor, steps) {
  let { season, year } = anchor;

  for (let step = 0; step < steps; step += 1) {
    if (season === "Winter") {
      season = "Spring";
    } else {
      season = "Winter";
      year -= 1;
    }
  }

  return {
    season,
    academicYear: season === "Winter" ? `${year}/${year + 1}` : `${year - 1}/${year}`,
  };
}

function row(student, course, term, semester, status, grade = {}) {
  return {
    studentId: student.studentId,
    courseCode: course.code,
    academicYear: term.academicYear,
    season: status === "passed" && grade.season ? grade.season : term.season,
    semester,
    status,
    creditHours: course.creditHours,
    ...(grade.grade ? { grade: grade.grade, gradePoints: grade.gradePoints } : {}),
  };
}

function buildSkeleton(student, catalogue) {
  const makeup = new Set(student.makeup.map((item) => item.code));
  const failed = new Set(student.failed);
  const unattended = new Set(student.unattended);
  const currentCourses = student.inProgress === "current"
    ? null
    : new Set(student.inProgress);
  const records = [];

  for (let semester = 1; semester <= student.recordThroughSemester; semester += 1) {
    const term = termForSemester(student, semester);

    for (const course of coursesFor(catalogue, student.major, semester)) {
      if (makeup.has(course.code)) {
        if (term.season !== "Winter") {
          throw new Error(`${student.studentId}: ${course.code} makeup must come from a Winter semester.`);
        }

        records.push(row(student, course, term, semester, "failed", FAIL_GRADE));
        records.push(row(student, course, term, semester, "passed", { season: "First Makeup" }));
        continue;
      }

      if (semester === student.currentSemester) {
        const taking = currentCourses === null || currentCourses.has(course.code);
        const representedBySchedule = student.representedBySchedule === "current"
          || (student.representedBySchedule ?? []).includes(course.code);

        if (taking && !representedBySchedule) {
          records.push(row(student, course, term, semester, "inProgress"));
          continue;
        }

        if (taking && representedBySchedule) continue;
      }

      if (failed.has(course.code)) {
        records.push(row(student, course, term, semester, "failed", FAIL_GRADE));
      } else if (unattended.has(course.code)) {
        records.push(row(student, course, term, semester, "unattended"));
      } else if (semester !== student.currentSemester) {
        records.push(row(student, course, term, semester, "passed"));
      }
    }
  }

  return records;
}

export function buildRecords(catalogue, students) {
  return students.flatMap((student) => {
    const records = buildSkeleton(student, catalogue);
    const passed = records.filter((record) => record.status === "passed");
    const failed = records.filter((record) => record.status === "failed");
    const failedHours = failed.reduce((sum, record) => sum + record.creditHours, 0);
    const failedPoints = failed.reduce((sum, record) => sum + record.gradePoints * record.creditHours, 0);

    if (student.gpa == null) {
      if (passed.length || failed.length) {
        throw new Error(`${student.studentId} has graded records but no target GPA.`);
      }

      return records;
    }

    let grades;

    try {
      grades = assignPassingGrades(
        passed.map((record) => ({ code: record.courseCode, creditHours: record.creditHours })),
        failedHours,
        failedPoints,
        student.gpa
      );
    } catch (error) {
      throw new Error(`${student.studentId}: ${error.message}`);
    }

    for (const record of passed) {
      const grade = grades.get(record.courseCode);

      record.grade = grade.grade;
      record.gradePoints = grade.gradePoints;
    }

    const actual = transcriptGpa(records);

    if (actual !== student.gpa) {
      throw new Error(`${student.studentId} GPA calculated as ${actual}, target ${student.gpa}.`);
    }

    return records;
  });
}

export function unresolvedFailures(records) {
  const passed = new Set(
    records.filter((record) => record.status === "passed").map((record) => record.courseCode)
  );

  return [...new Set(
    records
      .filter((record) => record.status === "failed" && !passed.has(record.courseCode))
      .map((record) => record.courseCode)
  )].sort();
}
