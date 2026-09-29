import { after, afterEach, before, beforeEach, test } from "node:test";
import assert from "node:assert/strict";
import { once } from "node:events";
import express from "express";
import mongoose from "mongoose";
import { MongoMemoryServer } from "mongodb-memory-server";

import User from "../models/User.js";
import Course from "../models/Course.js";
import AcademicTerm from "../models/AcademicTerm.js";
import StudentSchedule, {
  ADVISING_STUDENT_STATUSES,
  NORMAL_STUDENT_STATUSES,
} from "../models/StudentSchedule.js";
import registeredCoursesRoutes from "../routes/registeredCoursesRoutes.js";
import {
  VISIBLE_ADVISING_STATUSES,
  getRegisteredCourses,
  isRegisteredScheduleVisible,
} from "../services/registeredCoursesService.js";

let memoryServer;

before(async () => {
  memoryServer = await MongoMemoryServer.create();
  await mongoose.connect(memoryServer.getUri());
});

after(async () => {
  await mongoose.disconnect();
  await memoryServer.stop();
});

afterEach(async () => {
  const collections = mongoose.connection.collections;

  for (const collection of Object.values(collections)) {
    await collection.deleteMany({});
  }
});

const DAY = 24 * 60 * 60 * 1000;

function termDates(now = new Date()) {
  return {
    termStart: new Date(now.getTime() - DAY),
    termEnd: new Date(now.getTime() + DAY),
    teachingStart: new Date(now.getTime() - DAY),
    teachingEnd: new Date(now.getTime() + DAY),
    advisingDeadline: new Date(now.getTime() + DAY),
    swapDeadline: new Date(now.getTime() + DAY),
  };
}

async function createTerm(overrides = {}) {
  return AcademicTerm.create({
    academicYear: "2026/2027",
    season: "Winter",
    ...termDates(),
    ...overrides,
  });
}

async function createStudent(studentType, email) {
  return User.create({
    fullName: "Test Student",
    email,
    password: "test-password",
    role: "student",
    studentType,
    studentId: email.slice(0, 8),
  });
}

async function createCourse(code, creditHours) {
  return Course.create({
    code,
    name: `${code} name`,
    creditHours,
  });
}

async function createSchedule({ student, term, studentType, status, courses }) {
  return StudentSchedule.create({
    student: student._id,
    term: term._id,
    studentType,
    status,
    courses: courses.map((course) => course._id),
  });
}

function returnedTotal(body) {
  return body.courses.reduce((total, course) => total + course.creditHours, 0);
}

test("a normal schedule is visible for every normal status", () => {
  for (const status of NORMAL_STUDENT_STATUSES) {
    assert.equal(
      isRegisteredScheduleVisible({ studentType: "normal", status }),
      true
    );
  }
});

test("an advising schedule is visible only after it is ready for review", () => {
  for (const status of VISIBLE_ADVISING_STATUSES) {
    assert.equal(
      isRegisteredScheduleVisible({ studentType: "advising", status }),
      true
    );
  }

  const hidden = ADVISING_STUDENT_STATUSES.filter(
    (status) => !VISIBLE_ADVISING_STATUSES.includes(status)
  );

  assert.deepEqual(hidden.sort(), ["Draft", "Not Started", "Reopened"]);

  for (const status of hidden) {
    assert.equal(
      isRegisteredScheduleVisible({ studentType: "advising", status }),
      false
    );
  }
});

test("a normal student with an assigned schedule sees those courses", async () => {
  const now = new Date("2026-11-01T12:00:00Z");
  const term = await createTerm(termDates(now));
  const student = await createStudent("normal", "hana@student.guc.edu.eg");
  const maths = await createCourse("MATH 501", 4);
  const database = await createCourse("CSEN 501", 6);
  await createSchedule({
    student,
    term,
    studentType: "normal",
    status: "Schedule Assigned",
    courses: [database, maths],
  });

  const result = await getRegisteredCourses(student._id, now);

  assert.deepEqual(
    result.courses.map((course) => course.code),
    ["CSEN 501", "MATH 501"]
  );
  assert.equal(result.totalCreditHours, 10);
  assert.deepEqual(result.term, {
    academicYear: "2026/2027",
    season: "Winter",
  });
});

test("a processed advising schedule is visible and a draft is not", async () => {
  const now = new Date("2026-11-01T12:00:00Z");
  const term = await createTerm(termDates(now));
  const processedStudent = await createStudent(
    "advising",
    "youssef@student.guc.edu.eg"
  );
  const draftStudent = await createStudent(
    "advising",
    "salma@student.guc.edu.eg"
  );
  const course = await createCourse("DMET 501", 4);

  await createSchedule({
    student: processedStudent,
    term,
    studentType: "advising",
    status: "Processed",
    courses: [course],
  });
  await createSchedule({
    student: draftStudent,
    term,
    studentType: "advising",
    status: "Draft",
    courses: [course],
  });

  const processed = await getRegisteredCourses(processedStudent._id, now);
  const draft = await getRegisteredCourses(draftStudent._id, now);

  assert.equal(processed.courses.length, 1);
  assert.equal(processed.totalCreditHours, 4);
  assert.deepEqual(draft.courses, []);
  assert.equal(draft.totalCreditHours, 0);
});

test("ready for review is visible and reopened is hidden", async () => {
  const now = new Date("2026-11-01T12:00:00Z");
  const term = await createTerm(termDates(now));
  const readyStudent = await createStudent(
    "advising",
    "ready@student.guc.edu.eg"
  );
  const reopenedStudent = await createStudent(
    "advising",
    "reopened@student.guc.edu.eg"
  );
  const course = await createCourse("CSEN 503", 4);

  await createSchedule({
    student: readyStudent,
    term,
    studentType: "advising",
    status: "Ready for Student Review",
    courses: [course],
  });
  await createSchedule({
    student: reopenedStudent,
    term,
    studentType: "advising",
    status: "Reopened",
    courses: [course],
  });

  const ready = await getRegisteredCourses(readyStudent._id, now);
  const reopened = await getRegisteredCourses(reopenedStudent._id, now);

  assert.equal(ready.courses[0].code, "CSEN 503");
  assert.deepEqual(reopened.courses, []);
  assert.equal(reopened.totalCreditHours, 0);
});

test("a student with no schedule gets an empty registration", async () => {
  const now = new Date("2026-11-01T12:00:00Z");
  await createTerm(termDates(now));
  const student = await createStudent("normal", "ziad@student.guc.edu.eg");

  const result = await getRegisteredCourses(student._id, now);

  assert.deepEqual(result.courses, []);
  assert.equal(result.totalCreditHours, 0);
});

test("courses belong only to the signed-in student", async () => {
  const now = new Date("2026-11-01T12:00:00Z");
  const term = await createTerm(termDates(now));
  const hana = await createStudent("normal", "owner@student.guc.edu.eg");
  const other = await createStudent("normal", "other@student.guc.edu.eg");
  const hanaCourse = await createCourse("CSEN 605", 4);
  const otherCourse = await createCourse("CSEN 502", 6);

  await createSchedule({
    student: hana,
    term,
    studentType: "normal",
    status: "Swap Completed",
    courses: [hanaCourse],
  });
  await createSchedule({
    student: other,
    term,
    studentType: "normal",
    status: "Schedule Assigned",
    courses: [otherCourse],
  });

  const result = await getRegisteredCourses(hana._id, now);

  assert.deepEqual(
    result.courses.map((course) => course.code),
    ["CSEN 605"]
  );
});

test("duplicate course ids are counted once", async () => {
  const now = new Date("2026-11-01T12:00:00Z");
  const term = await createTerm(termDates(now));
  const student = await createStudent("normal", "dup@student.guc.edu.eg");
  const course = await createCourse("MATH 401", 4);
  await createSchedule({
    student,
    term,
    studentType: "normal",
    status: "Schedule Assigned",
    courses: [course, course],
  });

  const result = await getRegisteredCourses(student._id, now);

  assert.equal(result.courses.length, 1);
  assert.equal(result.totalCreditHours, 4);
});

test("missing a current term returns no registration to query", async () => {
  const student = await createStudent("normal", "noterm@student.guc.edu.eg");

  await assert.rejects(
    () => getRegisteredCourses(student._id, new Date("2026-11-01T12:00:00Z")),
    (error) => error.code === "NO_CURRENT_TERM" && error.status === 404
  );
});

function buildApp(user) {
  const app = express();
  app.use(express.json());

  if (user !== undefined) {
    app.use((req, _res, next) => {
      req.user = user;
      next();
    });
  }

  app.use("/api/me/registered-courses", registeredCoursesRoutes);
  return app;
}

async function requestRegisteredCourses(user) {
  const server = buildApp(user).listen(0, "127.0.0.1");
  await once(server, "listening");
  const { port } = server.address();

  try {
    const response = await fetch(
      `http://127.0.0.1:${port}/api/me/registered-courses`
    );
    const body = await response.json();
    return { status: response.status, body };
  } finally {
    await new Promise((resolve, reject) => {
      server.close((error) => (error ? reject(error) : resolve()));
    });
  }
}

let savedDevEmail;
let savedNodeEnv;

beforeEach(() => {
  savedDevEmail = process.env.DEV_USER_EMAIL;
  savedNodeEnv = process.env.NODE_ENV;
  delete process.env.DEV_USER_EMAIL;
  process.env.NODE_ENV = "test";
});

afterEach(() => {
  if (savedDevEmail === undefined) {
    delete process.env.DEV_USER_EMAIL;
  } else {
    process.env.DEV_USER_EMAIL = savedDevEmail;
  }

  if (savedNodeEnv === undefined) {
    delete process.env.NODE_ENV;
  } else {
    process.env.NODE_ENV = savedNodeEnv;
  }
});

test("totalCreditHours equals the sum of the returned courses' creditHours", async () => {
  const now = new Date();
  const term = await createTerm(termDates(now));
  const student = await createStudent("advising", "hours@student.guc.edu.eg");
  const first = await createCourse("CSEN 701", 3);
  const second = await createCourse("CSEN 702", 5);

  const schedule = await createSchedule({
    student,
    term,
    studentType: "advising",
    status: "Processed",
    courses: [second, first],
  });

  const firstResponse = await requestRegisteredCourses(student);
  assert.equal(firstResponse.status, 200);
  assert.equal(
    firstResponse.body.totalCreditHours,
    returnedTotal(firstResponse.body)
  );
  assert.equal(firstResponse.body.totalCreditHours, 8);

  await Course.updateOne({ _id: second._id }, { creditHours: 9 });

  const secondResponse = await requestRegisteredCourses(student);
  assert.deepEqual(
    secondResponse.body.courses.map((course) => [course.code, course.creditHours]),
    [
      ["CSEN 701", 3],
      ["CSEN 702", 9],
    ]
  );
  assert.equal(
    secondResponse.body.totalCreditHours,
    returnedTotal(secondResponse.body)
  );
  assert.equal(secondResponse.body.totalCreditHours, 12);

  const stored = await StudentSchedule.findById(schedule._id).lean();
  assert.equal(Object.hasOwn(stored, "totalCreditHours"), false);
});

test("a missing user is rejected and a non-student is forbidden", async () => {
  const unauthenticated = await requestRegisteredCourses(undefined);
  assert.equal(unauthenticated.status, 401);
  assert.equal(unauthenticated.body.code, "UNAUTHENTICATED");

  const advisor = await User.create({
    fullName: "Advisor",
    email: "advisor@guc.edu.eg",
    password: "test-password",
    role: "advisor",
  });
  const forbidden = await requestRegisteredCourses(advisor);
  assert.equal(forbidden.status, 403);
  assert.equal(forbidden.body.code, "FORBIDDEN");
});

test("development DEV_USER_EMAIL resolves the current student", async () => {
  const now = new Date();
  const term = await createTerm(termDates(now));
  const student = await createStudent("normal", "devuser@student.guc.edu.eg");
  const course = await createCourse("HUMA 1001", 4);
  await createSchedule({
    student,
    term,
    studentType: "normal",
    status: "Schedule Assigned",
    courses: [course],
  });

  process.env.DEV_USER_EMAIL = " DevUser@student.guc.edu.eg ";
  process.env.NODE_ENV = "development";

  const response = await requestRegisteredCourses(undefined);
  assert.equal(response.status, 200);
  assert.equal(response.body.courses[0].code, "HUMA 1001");
  assert.equal(response.body.totalCreditHours, returnedTotal(response.body));
});

test("production ignores DEV_USER_EMAIL", async () => {
  await createStudent("normal", "prod@student.guc.edu.eg");
  process.env.DEV_USER_EMAIL = "prod@student.guc.edu.eg";
  process.env.NODE_ENV = "production";

  const response = await requestRegisteredCourses(undefined);
  assert.equal(response.status, 401);
});
