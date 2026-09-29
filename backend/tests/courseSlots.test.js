import { after, afterEach, before, test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { once } from "node:events";
import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import express from "express";
import mongoose from "mongoose";
import { MongoMemoryServer } from "mongodb-memory-server";

import User from "../models/User.js";
import Course from "../models/Course.js";
import CourseOffering from "../models/CourseOffering.js";
import AcademicTerm from "../models/AcademicTerm.js";
import Slot from "../models/Slot.js";
import StudentSchedule, {
  ADVISING_STUDENT_STATUSES,
  NORMAL_STUDENT_STATUSES,
} from "../models/StudentSchedule.js";
import courseSlotRoutes from "../routes/courseSlotRoutes.js";
import {
  VISIBLE_ADVISING_STATUSES,
  getAssignedCourseSlots,
  isCourseSlotScheduleVisible,
} from "../services/courseSlotService.js";

let memoryServer;
let server;

const originalEnv = {
  NODE_ENV: process.env.NODE_ENV,
  DEV_USER_EMAIL: process.env.DEV_USER_EMAIL,
};

before(async () => {
  memoryServer = await MongoMemoryServer.create();
  await mongoose.connect(memoryServer.getUri());
});

after(async () => {
  if (server) {
    server.close();
    await once(server, "close");
  }

  await mongoose.disconnect();
  await memoryServer.stop();
});

afterEach(async () => {
  if (server) {
    server.close();
    await once(server, "close");
    server = null;
  }

  process.env.NODE_ENV = originalEnv.NODE_ENV;
  if (originalEnv.DEV_USER_EMAIL === undefined) {
    delete process.env.DEV_USER_EMAIL;
  } else {
    process.env.DEV_USER_EMAIL = originalEnv.DEV_USER_EMAIL;
  }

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

async function createStudent(studentType, email) {
  return User.create({
    fullName: email,
    email,
    password: "hashed-password",
    role: "student",
    studentType,
    studentId: email.split("@")[0],
    active: true,
  });
}

async function createTerm(dates = termDates()) {
  return AcademicTerm.create({
    academicYear: "2026/2027",
    season: "Winter",
    ...dates,
  });
}

async function createCourse({
  code,
  name,
  lectureHours,
  tutorialHours,
  labHours,
}) {
  const creditHours = lectureHours + tutorialHours + labHours;

  return Course.create({
    code,
    name,
    creditHours,
    lectureHours,
    tutorialHours,
    labHours,
    totalHours: creditHours,
  });
}

async function createSlot({
  offering,
  course,
  term,
  type,
  groupNumber,
  day,
  startTime,
  endTime,
  room,
}) {
  return Slot.create({
    offering: offering._id,
    course: course._id,
    term: term._id,
    type,
    groupNumber,
    day,
    startTime,
    endTime,
    room,
    maxCapacity: 30,
  });
}

async function createSchedule({
  student,
  term,
  studentType,
  status,
  courses,
  slots,
}) {
  return StudentSchedule.create({
    student: student._id,
    term: term._id,
    studentType,
    status,
    courses: courses.map((course) => course._id),
    slots: slots.map((slot) => slot._id),
  });
}

function listen(app) {
  server = app.listen(0);
  return once(server, "listening");
}

async function request(path) {
  const port = server.address().port;
  const response = await fetch(`http://127.0.0.1:${port}${path}`);
  const body = await response.json();
  return { status: response.status, body };
}

function appWithUser(user) {
  const app = express();
  app.use(express.json());

  if (user) {
    app.use((req, _res, next) => {
      req.user = user;
      next();
    });
  }

  app.use("/api/registered-courses", courseSlotRoutes);
  return app;
}

test("the service registers Course so populate works on its own", () => {
  const serviceUrl = pathToFileURL(
    join(dirname(fileURLToPath(import.meta.url)), "../services/courseSlotService.js")
  ).href;

  execFileSync(
    process.execPath,
    [
      "--input-type=module",
      "-e",
      `import ${JSON.stringify(serviceUrl)};
       import mongoose from "mongoose";
       if (!mongoose.modelNames().includes("Course")) process.exit(1);`,
    ],
    { cwd: join(dirname(fileURLToPath(import.meta.url)), "..") }
  );
});

test("a normal schedule is visible for every normal status", () => {
  for (const status of NORMAL_STUDENT_STATUSES) {
    assert.equal(
      isCourseSlotScheduleVisible({ studentType: "normal", status }),
      true
    );
  }
});

test("an advising schedule is visible only from review through processed", () => {
  for (const status of VISIBLE_ADVISING_STATUSES) {
    assert.equal(
      isCourseSlotScheduleVisible({ studentType: "advising", status }),
      true
    );
  }

  const hidden = ADVISING_STUDENT_STATUSES.filter(
    (status) => !VISIBLE_ADVISING_STATUSES.includes(status)
  );

  assert.deepEqual(hidden, ["Not Started", "Draft", "Reopened"]);

  for (const status of hidden) {
    assert.equal(
      isCourseSlotScheduleVisible({ studentType: "advising", status }),
      false
    );
  }
});

test("returns only the slots assigned on that student's schedule", async () => {
  const now = new Date();
  const term = await createTerm(termDates(now));
  const student = await createStudent("normal", "hana@student.guc.edu.eg");
  const course = await createCourse({
    code: "CSEN 501",
    name: "Data Base I",
    lectureHours: 2,
    tutorialHours: 2,
    labHours: 2,
  });
  const otherCourse = await createCourse({
    code: "MATH 501",
    name: "Mathematics V (Discrete Math)",
    lectureHours: 2,
    tutorialHours: 2,
    labHours: 0,
  });
  const offering = await CourseOffering.create({
    course: course._id,
    term: term._id,
    published: true,
  });
  const otherOffering = await CourseOffering.create({
    course: otherCourse._id,
    term: term._id,
    published: true,
  });

  const assignedLecture = await createSlot({
    offering,
    course,
    term,
    type: "Lecture",
    groupNumber: 1,
    day: "Monday",
    startTime: "08:15",
    endTime: "10:15",
    room: "H1",
  });
  const assignedTutorial = await createSlot({
    offering,
    course,
    term,
    type: "Tutorial",
    groupNumber: 1,
    day: "Monday",
    startTime: "10:30",
    endTime: "12:30",
    room: "C3.101",
  });
  const assignedLab = await createSlot({
    offering,
    course,
    term,
    type: "Lab",
    groupNumber: 1,
    day: "Monday",
    startTime: "13:00",
    endTime: "15:00",
    room: "C7.201",
  });
  const otherGroupLecture = await createSlot({
    offering,
    course,
    term,
    type: "Lecture",
    groupNumber: 2,
    day: "Monday",
    startTime: "10:15",
    endTime: "12:15",
    room: "H2",
  });
  const otherCourseSlot = await createSlot({
    offering: otherOffering,
    course: otherCourse,
    term,
    type: "Lecture",
    groupNumber: 1,
    day: "Saturday",
    startTime: "08:15",
    endTime: "10:15",
    room: "H9",
  });

  await createSchedule({
    student,
    term,
    studentType: "normal",
    status: "Schedule Assigned",
    courses: [course, otherCourse],
    slots: [assignedLecture, assignedTutorial, assignedLab, otherCourseSlot],
  });

  const details = await getAssignedCourseSlots(student._id, course._id, now);
  const rooms = Object.values(details.components)
    .flatMap((component) => component.slots)
    .map((slot) => slot.room);

  assert.equal(details.course.code, "CSEN 501");
  assert.deepEqual(
    details.components.Lecture.slots.map((slot) => slot.groupNumber),
    [1]
  );
  assert.equal(details.components.Lecture.slots[0].room, "H1");
  assert.equal(details.components.Tutorial.expected, true);
  assert.equal(details.components.Lab.slots[0].room, "C7.201");
  assert.equal(rooms.includes("H2"), false);
  assert.equal(rooms.includes("H9"), false);
  assert.equal(
    await Slot.countDocuments({ _id: otherGroupLecture._id, room: "H2" }),
    1
  );
});

test("returns every assigned meeting of a component, ordered across the week", async () => {
  const now = new Date();
  const term = await createTerm(termDates(now));
  const student = await createStudent("normal", "two@student.guc.edu.eg");
  const course = await createCourse({
    code: "CSEN 502",
    name: "Theory of Computation",
    lectureHours: 4,
    tutorialHours: 2,
    labHours: 0,
  });
  const offering = await CourseOffering.create({
    course: course._id,
    term: term._id,
    published: true,
  });
  const laterLecture = await createSlot({
    offering,
    course,
    term,
    type: "Lecture",
    groupNumber: 2,
    day: "Tuesday",
    startTime: "13:00",
    endTime: "15:00",
    room: "H2",
  });
  const earlierLecture = await createSlot({
    offering,
    course,
    term,
    type: "Lecture",
    groupNumber: 1,
    day: "Saturday",
    startTime: "08:15",
    endTime: "12:15",
    room: "H1",
  });

  await createSchedule({
    student,
    term,
    studentType: "normal",
    status: "Swap Completed",
    courses: [course],
    slots: [laterLecture, earlierLecture],
  });

  const details = await getAssignedCourseSlots(student._id, course._id, now);

  assert.deepEqual(
    details.components.Lecture.slots.map((slot) => slot.room),
    ["H1", "H2"]
  );
  assert.equal(details.components.Lab.expected, false);
  assert.deepEqual(details.components.Lab.slots, []);
  assert.equal(details.components.Tutorial.expected, true);
  assert.deepEqual(details.components.Tutorial.slots, []);
});

test("a hidden advising draft is not a registered course", async () => {
  const now = new Date();
  const term = await createTerm(termDates(now));
  const student = await createStudent("advising", "draft@student.guc.edu.eg");
  const course = await createCourse({
    code: "CSEN 503",
    name: "Introduction to Communication Networks",
    lectureHours: 2,
    tutorialHours: 2,
    labHours: 0,
  });
  const offering = await CourseOffering.create({
    course: course._id,
    term: term._id,
    published: true,
  });
  const lecture = await createSlot({
    offering,
    course,
    term,
    type: "Lecture",
    groupNumber: 1,
    day: "Wednesday",
    startTime: "08:15",
    endTime: "10:15",
    room: "H1",
  });

  await createSchedule({
    student,
    term,
    studentType: "advising",
    status: "Draft",
    courses: [course],
    slots: [lecture],
  });

  await assert.rejects(
    () => getAssignedCourseSlots(student._id, course._id, now),
    (error) =>
      error.code === "COURSE_NOT_REGISTERED" && error.status === 404
  );
});

test("a course id outside the student's schedule is rejected", async () => {
  const now = new Date();
  const term = await createTerm(termDates(now));
  const student = await createStudent("normal", "owner@student.guc.edu.eg");
  const registered = await createCourse({
    code: "DMET 501",
    name: "Introduction to Media Engineering",
    lectureHours: 2,
    tutorialHours: 2,
    labHours: 0,
  });
  const stranger = await createCourse({
    code: "CSEN 605",
    name: "Digital System Design",
    lectureHours: 2,
    tutorialHours: 2,
    labHours: 0,
  });
  const offering = await CourseOffering.create({
    course: stranger._id,
    term: term._id,
    published: true,
  });
  const strangerSlot = await createSlot({
    offering,
    course: stranger,
    term,
    type: "Lecture",
    groupNumber: 2,
    day: "Thursday",
    startTime: "08:15",
    endTime: "10:15",
    room: "SECRET",
  });

  await createSchedule({
    student,
    term,
    studentType: "normal",
    status: "Schedule Assigned",
    courses: [registered],
    slots: [],
  });

  await assert.rejects(
    () => getAssignedCourseSlots(student._id, stranger._id, now),
    (error) => error.code === "COURSE_NOT_REGISTERED"
  );
  assert.ok(await Slot.exists({ _id: strangerSlot._id, room: "SECRET" }));
});

test("no current term is reported separately from a missing registration", async () => {
  const student = await createStudent("normal", "noterm@student.guc.edu.eg");
  const course = await createCourse({
    code: "MATH 401",
    name: "Mathematics IV",
    lectureHours: 2,
    tutorialHours: 2,
    labHours: 0,
  });

  await assert.rejects(
    () => getAssignedCourseSlots(student._id, course._id, new Date()),
    (error) => error.code === "NO_CURRENT_TERM" && error.status === 404
  );
});

test("an invalid course id is rejected before lookup", async () => {
  await assert.rejects(
    () => getAssignedCourseSlots(new mongoose.Types.ObjectId(), "not-a-course"),
    (error) => error.code === "INVALID_COURSE_ID" && error.status === 400
  );
});

test("GET returns the assigned slots for the signed-in student", async () => {
  const term = await createTerm();
  const student = await createStudent("advising", "ready@student.guc.edu.eg");
  const course = await createCourse({
    code: "CSEN 501",
    name: "Data Base I",
    lectureHours: 2,
    tutorialHours: 2,
    labHours: 2,
  });
  const offering = await CourseOffering.create({
    course: course._id,
    term: term._id,
    published: true,
  });
  const lecture = await createSlot({
    offering,
    course,
    term,
    type: "Lecture",
    groupNumber: 2,
    day: "Sunday",
    startTime: "10:15",
    endTime: "12:15",
    room: "H2",
  });

  await createSchedule({
    student,
    term,
    studentType: "advising",
    status: "Processed",
    courses: [course],
    slots: [lecture],
  });

  await listen(appWithUser(student));
  const response = await request(
    `/api/registered-courses/${course._id}/slots`
  );

  assert.equal(response.status, 200);
  assert.equal(response.body.course.code, "CSEN 501");
  assert.equal(response.body.term.season, "Winter");
  assert.equal(response.body.components.Lecture.slots[0].room, "H2");
  assert.equal(response.body.components.Tutorial.expected, true);
  assert.deepEqual(response.body.components.Tutorial.slots, []);
  assert.equal(response.body.components.Lab.expected, true);
  assert.deepEqual(response.body.components.Lab.slots, []);
});

test("a missing registration responds with 404 and no slot details", async () => {
  const term = await createTerm();
  const student = await createStudent("normal", "missing@student.guc.edu.eg");
  const course = await createCourse({
    code: "CSEN 605",
    name: "Digital System Design",
    lectureHours: 2,
    tutorialHours: 2,
    labHours: 0,
  });

  await createSchedule({
    student,
    term,
    studentType: "normal",
    status: "Schedule Assigned",
    courses: [],
    slots: [],
  });

  await listen(appWithUser(student));
  const response = await request(
    `/api/registered-courses/${course._id}/slots`
  );

  assert.equal(response.status, 404);
  assert.equal(response.body.code, "COURSE_NOT_REGISTERED");
  assert.equal(response.body.components, undefined);
});

test("unauthenticated and non-student callers are rejected", async () => {
  const courseId = new mongoose.Types.ObjectId();

  await listen(appWithUser(null));
  const unauthenticated = await request(
    `/api/registered-courses/${courseId}/slots`
  );
  assert.equal(unauthenticated.status, 401);
  assert.equal(unauthenticated.body.code, "UNAUTHENTICATED");

  server.close();
  await once(server, "close");
  server = null;

  const advisor = await User.create({
    fullName: "Advisor",
    email: "advisor@guc.edu.eg",
    password: "hashed-password",
    role: "advisor",
    active: true,
  });

  await listen(appWithUser(advisor));
  const forbidden = await request(
    `/api/registered-courses/${courseId}/slots`
  );
  assert.equal(forbidden.status, 403);
  assert.equal(forbidden.body.code, "FORBIDDEN");
});

test("an invalid course id responds with 400", async () => {
  const student = await createStudent("normal", "badid@student.guc.edu.eg");

  await listen(appWithUser(student));
  const response = await request("/api/registered-courses/not-a-course/slots");

  assert.equal(response.status, 400);
  assert.equal(response.body.code, "INVALID_COURSE_ID");
});

test("DEV_USER_EMAIL does not replace an existing req.user", async () => {
  const term = await createTerm();
  const signedIn = await createStudent("normal", "signedin@student.guc.edu.eg");
  const other = await createStudent("normal", "other@student.guc.edu.eg");
  const course = await createCourse({
    code: "MATH 501",
    name: "Mathematics V (Discrete Math)",
    lectureHours: 2,
    tutorialHours: 2,
    labHours: 0,
  });
  const offering = await CourseOffering.create({
    course: course._id,
    term: term._id,
    published: true,
  });
  const otherSlot = await createSlot({
    offering,
    course,
    term,
    type: "Lecture",
    groupNumber: 2,
    day: "Saturday",
    startTime: "10:15",
    endTime: "12:15",
    room: "OTHER",
  });
  const ownSlot = await createSlot({
    offering,
    course,
    term,
    type: "Lecture",
    groupNumber: 1,
    day: "Saturday",
    startTime: "08:15",
    endTime: "10:15",
    room: "OWN",
  });

  await createSchedule({
    student: signedIn,
    term,
    studentType: "normal",
    status: "Schedule Assigned",
    courses: [course],
    slots: [ownSlot],
  });
  await createSchedule({
    student: other,
    term,
    studentType: "normal",
    status: "Schedule Assigned",
    courses: [course],
    slots: [otherSlot],
  });

  process.env.NODE_ENV = "development";
  process.env.DEV_USER_EMAIL = other.email;

  await listen(appWithUser(signedIn));
  const response = await request(
    `/api/registered-courses/${course._id}/slots`
  );

  assert.equal(response.status, 200);
  assert.equal(response.body.components.Lecture.slots[0].room, "OWN");
  assert.equal(response.body.components.Lab.expected, false);
});

test("DEV_USER_EMAIL loads the student when req.user is unset", async () => {
  const term = await createTerm();
  const student = await createStudent("normal", "dev@student.guc.edu.eg");
  const course = await createCourse({
    code: "DMET 501",
    name: "Introduction to Media Engineering",
    lectureHours: 2,
    tutorialHours: 0,
    labHours: 0,
  });
  const offering = await CourseOffering.create({
    course: course._id,
    term: term._id,
    published: true,
  });
  const lecture = await createSlot({
    offering,
    course,
    term,
    type: "Lecture",
    groupNumber: 1,
    day: "Sunday",
    startTime: "08:15",
    endTime: "10:15",
    room: "H1",
  });

  await createSchedule({
    student,
    term,
    studentType: "normal",
    status: "Schedule Assigned",
    courses: [course],
    slots: [lecture],
  });

  process.env.NODE_ENV = "development";
  process.env.DEV_USER_EMAIL = "dev@student.guc.edu.eg";

  await listen(appWithUser(null));
  const response = await request(
    `/api/registered-courses/${course._id}/slots`
  );

  assert.equal(response.status, 200);
  assert.equal(response.body.components.Lecture.slots[0].room, "H1");
  assert.equal(response.body.components.Tutorial.expected, false);
  assert.deepEqual(response.body.components.Tutorial.slots, []);
});

test("DEV_USER_EMAIL is ignored in production", async () => {
  const student = await createStudent("normal", "prod@student.guc.edu.eg");
  process.env.NODE_ENV = "production";
  process.env.DEV_USER_EMAIL = student.email;

  await listen(appWithUser(null));
  const response = await request(
    `/api/registered-courses/${new mongoose.Types.ObjectId()}/slots`
  );

  assert.equal(response.status, 401);
});
