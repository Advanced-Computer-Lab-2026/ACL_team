/*
 * In-memory academic foundation. Database writes go through writeFoundation,
 * which refuses every database except the approved development names.
 */

import { buildCatalogue } from "./courses.js";
import { DELAYED_RESUMPTION, recordOrder, buildRecords, unresolvedFailures } from "./records.js";
import { buildStakeholders } from "./stakeholders.js";
import { DEFAULT_EVALUATION_END, buildTerms } from "./terms.js";
import { transcriptGpa } from "./grades.js";

function assert(condition, message) {
  if (!condition) throw new Error(message);
}

function hasCycle(catalogue) {
  const byCode = new Map(catalogue.map((course) => [course.code, course]));
  const state = new Map();

  function visit(code, trail) {
    const seen = state.get(code);

    if (seen === "open") return true;
    if (seen === "done") return false;

    state.set(code, "open");

    for (const prerequisite of byCode.get(code)?.prerequisites ?? []) {
      if (!byCode.has(prerequisite) || visit(prerequisite, [...trail, code])) return true;
    }

    state.set(code, "done");
    return false;
  }

  return catalogue.some((course) => visit(course.code, []));
}

export function buildFoundation({ evaluationEnd = DEFAULT_EVALUATION_END } = {}) {
  const courses = buildCatalogue();
  const terms = buildTerms({ evaluationEnd });
  const people = buildStakeholders();
  const records = buildRecords(courses, people.students);
  const byCode = new Map(courses.map((course) => [course.code, course]));
  const students = new Map(people.students.map((student) => [student.studentId, student]));

  assert(new Set(courses.map((course) => course.code)).size === 75, "The catalogue must contain 75 unique course codes.");
  assert(courses.filter((course) => course.origin === "workbook").length === 65, "The workbook contributes 65 courses.");
  assert(courses.filter((course) => course.origin === "synthetic").length === 10, "The catalogue has 10 synthetic electives.");
  assert(courses.filter((course) => course.code === "DMET 502").length === 1, "DMET 502 must be one course.");
  assert(!hasCycle(courses), "Prerequisite links must not form a cycle.");

  for (const course of courses) {
    assert(course.creditHours === course.lectureHours + course.tutorialHours + course.labHours, `${course.code} credit hours do not match its components.`);
    assert(course.totalHours === course.creditHours, `${course.code} total hours do not match its credit hours.`);

    for (const prerequisite of course.prerequisites) {
      assert(byCode.has(prerequisite), `${course.code} requires missing course ${prerequisite}.`);
    }
  }

  const graphics = byCode.get("DMET 502");

  assert(graphics.curriculum.length === 2, "DMET 502 needs one curriculum row per major.");
  assert(graphics.curriculum.some((entry) => entry.major === "DMET" && entry.semester === 5), "DMET 502 is a DMET semester-5 course.");
  assert(graphics.curriculum.some((entry) => entry.major === "CS" && entry.semester === 7), "DMET 502 is a CS semester-7 course.");
  assert(graphics.recommendedSemester === 5, "DMET 502 recommended semester is the earlier curriculum semester.");

  assert(people.users.length === 28, "The foundation has 28 users.");
  assert(people.students.filter((student) => student.studentType === "advising").length === 10, "The foundation has 10 advising students.");
  assert(people.students.filter((student) => student.studentType === "normal").length === 11, "The foundation has 11 normal students.");
  assert(people.advisors.length === 5, "The foundation has 5 advisors.");
  assert(new Set(people.users.map((user) => user.email)).size === 28, "Emails must be unique.");
  assert(new Set(people.students.map((student) => student.studentId)).size === 21, "Student IDs must be unique.");
  assert(people.users.every((user) => user.password === undefined), "Fixtures must not carry passwords.");
  assert(people.users.every((user) => user.walletBalance === undefined), "Fixtures must not carry wallet balances.");

  const farah = students.get("64-12352");
  const adam = students.get("64-12353");
  const youssef = students.get("64-12349");

  assert(farah.active === false && farah.enrollmentStatus === "inactive", "Farah is inactive.");
  assert(adam.assignedAdvisorEmail === null && adam.advisorHistory.length === 0, "Adam starts unassigned.");
  assert(terms.length === 5, "The calendar has 5 terms.");

  for (const student of people.students) {
    if (student.assignedAdvisorEmail) {
      const advisor = people.advisors.find((person) => person.email === student.assignedAdvisorEmail);

      assert(advisor?.inAdvisingSystem === true, `${student.studentId} is assigned to an advisor outside the advising system.`);
      assert(student.advisorHistory.length === 1 && student.advisorHistory[0].open === true, `${student.studentId} needs one open advisor-history row.`);
      assert(student.advisorHistory[0].advisorEmail === student.assignedAdvisorEmail, `${student.studentId} advisor history does not match the pointer.`);
      assert(!student.advisorHistory[0].unassignedAt, `${student.studentId} has a closed open assignment.`);
    } else {
      assert(student.advisorHistory.length === 0, `${student.studentId} has history without an advisor.`);
    }

    const own = records.filter((record) => record.studentId === student.studentId);
    const calculated = transcriptGpa(own);

    if (student.gpa == null) {
      assert(calculated === null, `${student.studentId} should have no calculated GPA.`);
    } else {
      assert(calculated === student.gpa, `${student.studentId} stored GPA does not match the transcript.`);
      const probation = student.gpa >= 3.7;

      assert(
        (student.academicStanding === "Probation") === probation,
        `${student.studentId} standing does not match the 3.70 rule.`
      );
    }

    assert(own.every((record) => record.status !== "inProgress" || student.active), "An inactive student has an in-progress course.");

    for (const record of own) {
      const course = byCode.get(record.courseCode);

      assert(course, `${record.courseCode} is not in the catalogue.`);
      assert(
        course.curriculum.some((entry) => entry.major === student.major),
        `${record.courseCode} is not in the ${student.major} curriculum.`
      );
      assert(record.creditHours === course.creditHours, `${record.courseCode} record hours differ from the catalogue.`);

      if (record.status === "passed" || record.status === "inProgress") {
        for (const prerequisite of course.prerequisites) {
          const earlier = own.some((candidate) =>
            candidate.courseCode === prerequisite
            && candidate.status === "passed"
            && recordOrder(candidate) < recordOrder(record)
          );

          assert(earlier, `${student.studentId} takes ${record.courseCode} before passing ${prerequisite}.`);
        }
      }
    }
  }

  assert(
    unresolvedFailures(records.filter((record) => record.studentId === youssef.studentId)).join() === "CHEMt 102",
    "Youssef must have exactly one unresolved failure, CHEMt 102."
  );
  assert(
    unresolvedFailures(records.filter((record) => record.studentId === adam.studentId)).join() === "CSEN 704",
    "Adam must have exactly one unresolved failure, CSEN 704."
  );
  assert(
    records.some((record) => record.studentId === adam.studentId && record.courseCode === "DE 101" && record.season === "First Makeup" && record.status === "passed"),
    "Adam needs a passed makeup attempt for DE 101."
  );

  const completed = new Set(["passed", "failed", "unattended"]);
  const openWinterCompleted = records.filter(
    (record) => record.academicYear === "2026/2027" && record.season === "Winter" && completed.has(record.status)
  );

  assert(openWinterCompleted.length === 0, "A completed record is dated in the open Winter 2026/2027.");

  for (const studentId of DELAYED_RESUMPTION.studentIds) {
    const own = records.filter((record) => record.studentId === studentId);
    const student = students.get(studentId);

    assert(student.currentSemester % 2 === 0, `${studentId} is not an even-semester profile.`);
    assert(
      own.some((record) => record.academicYear === "2025/2026" && record.season === "Winter" && completed.has(record.status)),
      `${studentId} has no completed Winter 2025/2026 history.`
    );
    assert(
      own.every((record) => record.academicYear !== "2026/2027" || record.season !== "Winter"),
      `${studentId} is enrolled in the open winter.`
    );
    assert(
      own.filter((record) => record.status === "inProgress").every(
        (record) => record.season === "Spring" && record.academicYear === "2026/2027"
      ),
      `${studentId} has an in-progress row outside Spring 2026/2027.`
    );
  }

  const counts = {
    courses: courses.length,
    users: people.users.length,
    terms: terms.length,
    records: records.length,
    recordsByStudent: Object.fromEntries(
      people.students.map((student) => [
        student.studentId,
        records.filter((record) => record.studentId === student.studentId).length,
      ])
    ),
  };

  return { courses, terms, people, records, counts, evaluationEnd };
}
