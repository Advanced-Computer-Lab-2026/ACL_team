/*
 * Writes the academic foundation only after the safety gate accepts the
 * resolved database. This checkpoint does not open a connection of its own.
 */

import bcrypt from "bcryptjs";

import { SeedSafetyError, assertLiveDatabase, buildPlan } from "./safety.js";
import { buildFoundation } from "./fixtures/foundation.js";

function schemaUser(user, passwordHash) {
  const document = {
    fullName: user.fullName,
    email: user.email,
    password: passwordHash,
    role: user.role,
    active: user.active,
    inAdvisingSystem: user.inAdvisingSystem,
    faculty: user.faculty,
  };

  if (user.role === "student") {
    Object.assign(document, {
      studentType: user.studentType,
      studentId: user.studentId,
      major: user.major,
      currentSemester: user.currentSemester,
      studyGroup: user.studyGroup,
      enrollmentStatus: user.enrollmentStatus,
      consecutiveProbationSemesters: user.consecutiveProbationSemesters ?? 0,
    });

    if (typeof user.gpa === "number") document.gpa = user.gpa;
    if (user.academicStanding) document.academicStanding = user.academicStanding;
    if (user.advisingReason) document.advisingReason = user.advisingReason;
  }

  return document;
}

function schemaCourse(course) {
  return {
    code: course.code,
    name: course.name,
    creditHours: course.creditHours,
    totalHours: course.totalHours,
    lectureHours: course.lectureHours,
    tutorialHours: course.tutorialHours,
    labHours: course.labHours,
    courseType: course.courseType,
    faculty: course.faculty,
    major: course.major,
    recommendedSemester: course.recommendedSemester,
    curriculum: course.curriculum,
    offeringSeason: course.offeringSeason,
    prerequisites: course.prerequisites,
    active: course.active,
  };
}

function schemaTerm(term) {
  return {
    academicYear: term.academicYear,
    season: term.season,
    termStart: term.termStart,
    termEnd: term.termEnd,
    teachingStart: term.teachingStart,
    teachingEnd: term.teachingEnd,
    advisingDeadline: term.advisingDeadline,
    swapDeadline: term.swapDeadline,
  };
}

export async function writeAcademicFoundation(options = {}, deps = {}) {
  const env = deps.env ?? {};
  const plan = buildPlan({
    mode: options.mode ?? "init",
    databaseName: options.databaseName,
    scenario: options.scenario,
    yes: options.yes,
    mongoUri: options.mongoUri,
  }, env);

  const foundation = buildFoundation({
    evaluationEnd: options.evaluationEnd ?? env.UNIFIED_SEED_EVALUATION_END,
  });

  if (plan.mode === "dry-run") {
    return {
      mode: plan.mode,
      databaseName: plan.databaseName,
      wrote: false,
      dropped: false,
      counts: foundation.counts,
    };
  }

  if (typeof options.password !== "string" || options.password.length < 8) {
    throw new SeedSafetyError("A development password of at least 8 characters is required. It is hashed before it is stored.");
  }

  if (typeof deps.connect !== "function" || typeof deps.insert !== "function") {
    throw new SeedSafetyError("This checkpoint does not open a database connection.");
  }

  const passwordHash = await bcrypt.hash(options.password, 10);
  let connection;

  try {
    connection = await deps.connect(plan.uri);
    const actual = typeof connection.databaseName === "function"
      ? connection.databaseName()
      : connection.databaseName;

    assertLiveDatabase(actual, plan.databaseName);

    const collections = await connection.listCollections();

    if (collections.length > 0) {
      throw new SeedSafetyError("Refusing to initialize a database that already contains collections.");
    }

    const users = foundation.people.users.map((user) => schemaUser(user, passwordHash));
    const courses = foundation.courses.map(schemaCourse);
    const terms = foundation.terms.map(schemaTerm);
    const advisorIds = new Map();

    await deps.insert(connection, {
      users,
      courses,
      terms,
      records: foundation.records,
      assignments: foundation.people.students
        .filter((student) => student.assignedAdvisorEmail)
        .map((student) => ({
          studentId: student.studentId,
          advisorEmail: student.assignedAdvisorEmail,
          assignedByEmail: student.advisorHistory[0].assignedByEmail,
          assignedAt: student.advisorHistory[0].assignedAt,
        })),
      linkAssignments(createdUsers) {
        for (const user of createdUsers) {
          if (user.role === "advisor" || user.role === "coordinator") advisorIds.set(user.email, user.id);
        }

        return foundation.people.students
          .filter((student) => student.assignedAdvisorEmail)
          .map((student) => ({
            studentId: student.studentId,
            assignedAdvisor: advisorIds.get(student.assignedAdvisorEmail),
            advisorHistory: [{
              advisor: advisorIds.get(student.assignedAdvisorEmail),
              assignedBy: advisorIds.get(student.advisorHistory[0].assignedByEmail),
              assignedAt: new Date(`${student.advisorHistory[0].assignedAt}T00:00:00.000Z`),
            }],
          }));
      },
    });

    return {
      mode: plan.mode,
      databaseName: plan.databaseName,
      wrote: true,
      dropped: false,
      counts: foundation.counts,
    };
  } finally {
    await connection?.close?.();
  }
}
