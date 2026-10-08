import { after, before, describe, test } from "node:test";
import assert from "node:assert/strict";
import express from "express";
import mongoose from "mongoose";
import { MongoMemoryServer } from "mongodb-memory-server";

import User from "../models/User.js";
import Course from "../models/Course.js";
import AcademicTerm from "../models/AcademicTerm.js";
import CourseOffering from "../models/CourseOffering.js";
import Slot from "../models/Slot.js";
import ScheduleTemplate from "../models/ScheduleTemplate.js";
import StudentSchedule from "../models/StudentSchedule.js";
import eligibleSwapGroupsRoutes from "../routes/eligibleSwapGroupsRoutes.js";
import { sameCourseCodeSet } from "../services/eligibleSwapGroupsService.js";

const DAY = 24 * 60 * 60 * 1000;

test("course-code equality ignores order and rejects a missing or extra code", () => {
  const subjects = new Set(["MATH 501", "CSEN 501"]);

  assert.equal(sameCourseCodeSet(subjects, new Set(["CSEN 501", "MATH 501"])), true);
  assert.equal(sameCourseCodeSet(subjects, new Set(["CSEN 501"])), false);
  assert.equal(
    sameCourseCodeSet(subjects, new Set(["CSEN 501", "MATH 501", "DMET 501"])),
    false
  );
  assert.equal(sameCourseCodeSet(new Set(), new Set()), true);
});

describe("GET /api/me/eligible-swap-groups", { concurrency: false }, () => {
  let mongo;
  let server;
  let baseUrl;
  let fixtures;

  function buildApp() {
    const app = express();
    app.use(express.json());
    app.use("/api/me/eligible-swap-groups", eligibleSwapGroupsRoutes);
    return app;
  }

  async function getEligible(asEmail) {
    process.env.DEV_USER_EMAIL = asEmail ?? "";
    const response = await fetch(`${baseUrl}/api/me/eligible-swap-groups`);
    return { status: response.status, body: await response.json() };
  }

  before(async () => {
    mongo = await MongoMemoryServer.create();
    await mongoose.connect(mongo.getUri());
    fixtures = await createFixtures();
    server = buildApp().listen(0);
    await new Promise((resolve) => server.once("listening", resolve));
    baseUrl = `http://127.0.0.1:${server.address().port}`;
  });

  after(async () => {
    delete process.env.DEV_USER_EMAIL;
    server?.close();
    await mongoose.disconnect();
    await mongo?.stop();
  });

  test("a normal student sees other published groups with the same course set", async () => {
    const { status, body } = await getEligible(fixtures.hana.email);

    assert.equal(status, 200);
    assert.equal(body.term.label, "Winter 2026/2027");
    assert.equal(body.currentGroup.templateId, String(fixtures.templates.current._id));
    assert.equal(body.currentGroup.groupNumber, 1);
    assert.deepEqual(body.courseCodes, ["CSEN 501", "MATH 501"]);

    const returnedIds = body.groups.map((group) => group.templateId);
    assert.deepEqual(returnedIds, [
      String(fixtures.templates.sameCourses._id),
      String(fixtures.templates.otherMajor._id),
      String(fixtures.templates.full._id),
    ]);
    assert.equal(returnedIds.includes(String(fixtures.templates.current._id)), false);
    assert.equal(returnedIds.includes(String(fixtures.templates.unpublished._id)), false);
    assert.equal(returnedIds.includes(String(fixtures.templates.missingCourse._id)), false);
    assert.equal(returnedIds.includes(String(fixtures.templates.extraCourse._id)), false);
    assert.equal(returnedIds.includes(String(fixtures.templates.otherTerm._id)), false);
  });

  test("the destination timetable is that group's meetings, not the student's", async () => {
    const { body } = await getEligible(fixtures.hana.email);
    const destination = body.groups.find((group) => group.groupNumber === 2 && group.major === "CS");

    assert.ok(destination);
    assert.deepEqual(
      destination.meetings.map((meeting) => meeting.id),
      fixtures.slots.sameCourses.map((slot) => String(slot._id))
    );
    assert.equal(
      destination.meetings.some((meeting) =>
        fixtures.slots.current.some((slot) => String(slot._id) === meeting.id)
      ),
      false
    );
    assert.equal(destination.meetings[0].room, "H2");
    assert.equal(destination.meetings[0].day, "Sunday");
    assert.equal(destination.meetings[0].startTime, "10:15");
    assert.equal(destination.meetings[0].endTime, "12:15");
    assert.equal(destination.meetings[0].courseCode, "CSEN 501");
    assert.equal(destination.meetings[0].courseName, "Data Base I");
    assert.equal(destination.meetings[0].type, "Lecture");
    assert.equal(destination.meetings[0].groupNumber, 2);
    assert.equal(destination.meetings.filter((meeting) => meeting.courseCode === "CSEN 501").length, 2);
  });

  test("a full matching destination is still returned", async () => {
    const { body } = await getEligible(fixtures.hana.email);
    const full = body.groups.find((group) => group.templateId === String(fixtures.templates.full._id));

    assert.ok(full);
    assert.equal(full.groupNumber, 4);
    assert.equal(fixtures.slots.full.assignedCount, fixtures.slots.full.maxCapacity);
  });

  test("an open swap status and a passed swap deadline still return groups", async () => {
    const { status, body } = await getEligible(fixtures.mona.email);

    assert.equal(status, 200);
    assert.equal(body.currentGroup.groupNumber, 1);
    assert.equal(body.groups.length, 3);
    assert.ok(fixtures.term.swapDeadline < new Date());
  });

  test("a student whose course set matches nobody gets an empty list", async () => {
    const { status, body } = await getEligible(fixtures.onlyElective.email);

    assert.equal(status, 200);
    assert.equal(body.currentGroup.groupNumber, 8);
    assert.deepEqual(body.groups, []);
  });

  test("the GET does not write schedules, templates, slots or capacities", async () => {
    const before = await snapshot();
    const { status } = await getEligible(fixtures.hana.email);
    const afterSnapshot = await snapshot();

    assert.equal(status, 200);
    assert.deepEqual(afterSnapshot, before);
  });

  test("an advising student, staff and a signed-out user are rejected", async () => {
    const advising = await getEligible(fixtures.advising.email);
    assert.equal(advising.status, 403);
    assert.equal(advising.body.code, "FORBIDDEN");

    const coordinator = await getEligible(fixtures.coordinator.email);
    assert.equal(coordinator.status, 403);
    assert.equal(coordinator.body.code, "FORBIDDEN");

    const signedOut = await getEligible("");
    assert.equal(signedOut.status, 401);
    assert.equal(signedOut.body.code, "UNAUTHENTICATED");

    const inactive = await getEligible(fixtures.inactive.email);
    assert.equal(inactive.status, 401);
    assert.equal(inactive.body.code, "UNAUTHENTICATED");
  });

  test("a normal student with no assigned schedule gets 404", async () => {
    const { status, body } = await getEligible(fixtures.unassigned.email);

    assert.equal(status, 404);
    assert.equal(body.code, "NO_SCHEDULE");
  });

  test("no current term is reported when today is outside every term", async () => {
    const terms = await AcademicTerm.find().lean();

    await AcademicTerm.updateMany(
      {},
      { $set: { termStart: new Date("2020-01-01"), termEnd: new Date("2020-06-01") } }
    );

    try {
      const { status, body } = await getEligible(fixtures.hana.email);
      assert.equal(status, 404);
      assert.equal(body.code, "NO_CURRENT_TERM");
    } finally {
      for (const term of terms) {
        await AcademicTerm.updateOne(
          { _id: term._id },
          { $set: { termStart: term.termStart, termEnd: term.termEnd } }
        );
      }
    }
  });

  test("an eligible destination keeps every lecture, tutorial and lab", async () => {
    let created;

    try {
      created = await createCompleteDestination(fixtures.term);

      const { status, body } = await getEligible(created.student.email);

      assert.equal(status, 200);
      assert.equal(body.term.label, `${fixtures.term.season} ${fixtures.term.academicYear}`);
      assert.equal(body.currentGroup.templateId, String(created.currentTemplate._id));
      assert.deepEqual(body.courseCodes, ["CSEN 901", "CSEN 902"]);

      assert.equal(body.groups.length, 1);
      const destination = body.groups[0];
      assert.equal(destination.templateId, String(created.destinationTemplate._id));
      assert.notEqual(destination.templateId, body.currentGroup.templateId);
      assert.equal(destination.groupNumber, created.destinationTemplate.groupNumber);

      const meetingIds = destination.meetings.map((meeting) => meeting.id).sort();
      const expectedIds = created.destinationSlots.map((slot) => String(slot._id)).sort();
      assert.deepEqual(meetingIds, expectedIds);
      assert.equal(destination.meetings.length, created.destinationSlots.length);

      for (const type of ["Lecture", "Tutorial", "Lab"]) {
        const stored = created.destinationSlots.filter((slot) => slot.type === type);
        const returned = destination.meetings.filter((meeting) => meeting.type === type);

        assert.ok(stored.length >= 2);
        assert.equal(returned.length, stored.length);
        assert.deepEqual(
          returned.map((meeting) => meeting.id).sort(),
          stored.map((slot) => String(slot._id)).sort()
        );
      }

      const storedGraphicsTutorials = created.destinationSlots.filter(
        (slot) => slot.type === "Tutorial" && String(slot.course) === String(created.graphics._id)
      );
      const returnedGraphicsTutorials = destination.meetings.filter(
        (meeting) => meeting.type === "Tutorial" && meeting.courseCode === "CSEN 901"
      );

      assert.equal(storedGraphicsTutorials.length, 2);
      assert.equal(new Set(storedGraphicsTutorials.map((slot) => slot.groupNumber)).size, 2);
      assert.deepEqual(
        returnedGraphicsTutorials.map((meeting) => meeting.groupNumber).sort((left, right) => left - right),
        storedGraphicsTutorials.map((slot) => slot.groupNumber).sort((left, right) => left - right)
      );
      assert.equal(
        new Set(destination.meetings.filter((meeting) => meeting.type === "Tutorial").map((meeting) => meeting.courseCode)).size,
        2
      );
    } finally {
      await created?.remove();
    }
  });
});

async function snapshot() {
  const [schedules, templates, slots] = await Promise.all([
    StudentSchedule.find().sort({ _id: 1 }).lean(),
    ScheduleTemplate.find().sort({ _id: 1 }).lean(),
    Slot.find().sort({ _id: 1 }).select("assignedCount maxCapacity course offering term").lean(),
  ]);

  return {
    scheduleCount: schedules.length,
    templateCount: templates.length,
    slotCount: slots.length,
    schedules: schedules.map((schedule) => ({
      id: String(schedule._id),
      template: schedule.template ? String(schedule.template) : null,
      status: schedule.status,
      courses: schedule.courses.map(String).sort(),
      slots: schedule.slots.map(String).sort(),
    })),
    templates: templates.map((template) => ({
      id: String(template._id),
      published: template.published,
      slots: template.slots.map(String),
    })),
    slots: slots.map((slot) => ({
      id: String(slot._id),
      assignedCount: slot.assignedCount,
      maxCapacity: slot.maxCapacity,
    })),
  };
}

async function createFixtures(now = new Date()) {
  const [currentTerm, pastTerm] = await AcademicTerm.create([
    {
      academicYear: "2026/2027",
      season: "Winter",
      termStart: new Date(now.getTime() - 10 * DAY),
      termEnd: new Date(now.getTime() + 120 * DAY),
      teachingStart: new Date(now.getTime() - 5 * DAY),
      teachingEnd: new Date(now.getTime() + 100 * DAY),
      advisingDeadline: new Date(now.getTime() + 15 * DAY),
      swapDeadline: new Date(now.getTime() - 2 * DAY),
    },
    {
      academicYear: "2025/2026",
      season: "Spring",
      termStart: new Date(now.getTime() - 250 * DAY),
      termEnd: new Date(now.getTime() - 100 * DAY),
      teachingStart: new Date(now.getTime() - 240 * DAY),
      teachingEnd: new Date(now.getTime() - 110 * DAY),
      advisingDeadline: new Date(now.getTime() - 230 * DAY),
      swapDeadline: new Date(now.getTime() - 225 * DAY),
    },
  ]);

  const [database, maths, networks] = await Course.create([
    { code: "CSEN 501", name: "Data Base I", creditHours: 6 },
    { code: "MATH 501", name: "Mathematics V (Discrete Math)", creditHours: 4 },
    { code: "DMET 501", name: "Introduction to Media Engineering", creditHours: 4 },
  ]);
  const byCode = new Map([
    [database.code, database],
    [maths.code, maths],
    [networks.code, networks],
  ]);

  async function offering(course, term) {
    return CourseOffering.create({
      course: course._id,
      term: term._id,
      published: true,
    });
  }

  const currentOfferings = {
    database: await offering(database, currentTerm),
    maths: await offering(maths, currentTerm),
    networks: await offering(networks, currentTerm),
  };
  const pastOffering = await offering(database, pastTerm);
  const pastMaths = await offering(maths, pastTerm);

  async function meetings(specs, term, offerings) {
    return Slot.create(
      specs.map((spec) => ({
        offering: offerings[spec.course]._id,
        course: byCode.get(spec.code)._id,
        term: term._id,
        type: spec.type,
        groupNumber: spec.groupNumber,
        day: spec.day,
        startTime: spec.startTime,
        endTime: spec.endTime,
        room: spec.room,
        maxCapacity: spec.maxCapacity ?? 25,
        assignedCount: spec.assignedCount ?? 0,
      }))
    );
  }

  const currentSlots = await meetings(
    [
      { course: "database", code: "CSEN 501", type: "Lecture", groupNumber: 1, day: "Saturday", startTime: "08:15", endTime: "10:15", room: "H1" },
      { course: "database", code: "CSEN 501", type: "Tutorial", groupNumber: 1, day: "Saturday", startTime: "10:30", endTime: "12:30", room: "C3.101" },
      { course: "maths", code: "MATH 501", type: "Lecture", groupNumber: 1, day: "Thursday", startTime: "08:15", endTime: "10:15", room: "H1" },
    ],
    currentTerm,
    currentOfferings
  );

  const sameCourseSlots = await meetings(
    [
      { course: "database", code: "CSEN 501", type: "Lecture", groupNumber: 2, day: "Sunday", startTime: "10:15", endTime: "12:15", room: "H2" },
      { course: "database", code: "CSEN 501", type: "Lab", groupNumber: 2, day: "Monday", startTime: "13:00", endTime: "15:00", room: "C7.202" },
      { course: "maths", code: "MATH 501", type: "Tutorial", groupNumber: 2, day: "Wednesday", startTime: "12:30", endTime: "14:30", room: "C3.102" },
    ],
    currentTerm,
    currentOfferings
  );

  const otherMajorSlots = await meetings(
    [
      { course: "maths", code: "MATH 501", type: "Lecture", groupNumber: 9, day: "Tuesday", startTime: "08:15", endTime: "10:15", room: "H3" },
      { course: "database", code: "CSEN 501", type: "Lecture", groupNumber: 9, day: "Tuesday", startTime: "10:30", endTime: "12:30", room: "H3" },
    ],
    currentTerm,
    currentOfferings
  );

  const fullSlots = await meetings(
    [
      {
        course: "database",
        code: "CSEN 501",
        type: "Lecture",
        groupNumber: 4,
        day: "Thursday",
        startTime: "13:00",
        endTime: "15:00",
        room: "H4",
        maxCapacity: 20,
        assignedCount: 20,
      },
      { course: "maths", code: "MATH 501", type: "Lecture", groupNumber: 4, day: "Thursday", startTime: "15:15", endTime: "17:15", room: "H4" },
    ],
    currentTerm,
    currentOfferings
  );

  const missingSlots = await meetings(
    [
      { course: "database", code: "CSEN 501", type: "Lecture", groupNumber: 5, day: "Saturday", startTime: "13:00", endTime: "15:00", room: "H5" },
    ],
    currentTerm,
    currentOfferings
  );

  const extraSlots = await meetings(
    [
      { course: "database", code: "CSEN 501", type: "Lecture", groupNumber: 6, day: "Sunday", startTime: "08:15", endTime: "10:15", room: "H6" },
      { course: "maths", code: "MATH 501", type: "Lecture", groupNumber: 6, day: "Sunday", startTime: "10:30", endTime: "12:30", room: "H6" },
      { course: "networks", code: "DMET 501", type: "Lecture", groupNumber: 6, day: "Sunday", startTime: "13:00", endTime: "15:00", room: "H6" },
    ],
    currentTerm,
    currentOfferings
  );

  const unpublishedSlots = await meetings(
    [
      { course: "database", code: "CSEN 501", type: "Lecture", groupNumber: 3, day: "Monday", startTime: "08:15", endTime: "10:15", room: "H7" },
      { course: "maths", code: "MATH 501", type: "Lecture", groupNumber: 3, day: "Monday", startTime: "10:30", endTime: "12:30", room: "H7" },
    ],
    currentTerm,
    currentOfferings
  );

  const onlyElectiveSlots = await meetings(
    [
      { course: "networks", code: "DMET 501", type: "Lecture", groupNumber: 8, day: "Wednesday", startTime: "08:15", endTime: "10:15", room: "H8" },
    ],
    currentTerm,
    currentOfferings
  );

  const pastSlots = await meetings(
    [
      { course: "database", code: "CSEN 501", type: "Lecture", groupNumber: 2, day: "Sunday", startTime: "10:15", endTime: "12:15", room: "H2" },
      { course: "maths", code: "MATH 501", type: "Lecture", groupNumber: 2, day: "Monday", startTime: "08:15", endTime: "10:15", room: "H2" },
    ],
    pastTerm,
    { database: pastOffering, maths: pastMaths }
  );

  async function template({ term, major, semester, groupNumber, slots, published }) {
    return ScheduleTemplate.create({
      term: term._id,
      major,
      semester,
      groupNumber,
      slots: slots.map((slot) => slot._id),
      published,
    });
  }

  const templates = {
    current: await template({ term: currentTerm, major: "CS", semester: 5, groupNumber: 1, slots: currentSlots, published: true }),
    sameCourses: await template({ term: currentTerm, major: "CS", semester: 5, groupNumber: 2, slots: sameCourseSlots, published: true }),
    otherMajor: await template({ term: currentTerm, major: "DMET", semester: 7, groupNumber: 2, slots: otherMajorSlots, published: true }),
    full: await template({ term: currentTerm, major: "CS", semester: 5, groupNumber: 4, slots: fullSlots, published: true }),
    missingCourse: await template({ term: currentTerm, major: "CS", semester: 5, groupNumber: 5, slots: missingSlots, published: true }),
    extraCourse: await template({ term: currentTerm, major: "CS", semester: 5, groupNumber: 6, slots: extraSlots, published: true }),
    unpublished: await template({ term: currentTerm, major: "CS", semester: 5, groupNumber: 3, slots: unpublishedSlots, published: false }),
    onlyElective: await template({ term: currentTerm, major: "CS", semester: 9, groupNumber: 8, slots: onlyElectiveSlots, published: true }),
    otherTerm: await template({ term: pastTerm, major: "CS", semester: 5, groupNumber: 2, slots: pastSlots, published: true }),
  };

  function student(studentId, fullName, studentType, extra = {}) {
    return {
      fullName,
      email: `${studentId.replace("-", "")}@student.guc.edu.eg`,
      password: "not-used-in-tests",
      role: "student",
      studentType,
      studentId,
      major: "CS",
      currentSemester: 5,
      active: true,
      ...extra,
    };
  }

  const [hana, mona, onlyElective, unassigned, advising, inactive, coordinator] = await User.create([
    student("64-12355", "Hana Khaled", "normal"),
    student("64-12360", "Mona Adel", "normal"),
    student("64-12361", "Nada Hassan", "normal"),
    student("64-12356", "Ziad Fathy", "normal"),
    student("64-12349", "Youssef Samir", "advising"),
    student("64-12362", "Inactive Normal", "normal", { active: false }),
    {
      fullName: "Project Coordinator",
      email: "coordinator@guc.edu.eg",
      password: "not-used-in-tests",
      role: "coordinator",
    },
  ]);

  const sharedCourses = [database._id, maths._id];

  await StudentSchedule.create([
    {
      student: hana._id,
      term: currentTerm._id,
      studentType: "normal",
      template: templates.current._id,
      courses: [maths._id, database._id],
      slots: currentSlots.map((slot) => slot._id),
      status: "Schedule Assigned",
    },
    {
      student: mona._id,
      term: currentTerm._id,
      studentType: "normal",
      template: templates.current._id,
      courses: sharedCourses,
      slots: currentSlots.map((slot) => slot._id),
      status: "Swap Request Open",
    },
    {
      student: onlyElective._id,
      term: currentTerm._id,
      studentType: "normal",
      template: templates.onlyElective._id,
      courses: [networks._id],
      slots: onlyElectiveSlots.map((slot) => slot._id),
      status: "Schedule Assigned",
    },
    {
      student: advising._id,
      term: currentTerm._id,
      studentType: "advising",
      courses: sharedCourses,
      slots: currentSlots.map((slot) => slot._id),
      status: "Processed",
    },
  ]);

  return {
    term: currentTerm,
    hana,
    mona,
    onlyElective,
    unassigned,
    advising,
    inactive,
    coordinator,
    templates,
    slots: {
      current: currentSlots,
      sameCourses: sameCourseSlots,
      full: fullSlots[0],
    },
  };
}

// A destination whose week has several meetings of each type, including two
// tutorials of one course. Those two use different group numbers because a
// slot is unique per offering, type and group number. The course-code set is
// still exactly the student's two subjects. Courses are separate from the
// shared fixtures so this template cannot become eligible for Hana or Mona.
async function createCompleteDestination(term) {
  const created = {
    courses: [],
    offerings: [],
    slots: [],
    templates: [],
    schedules: [],
    users: [],
  };

  async function remove() {
    await StudentSchedule.deleteMany({ _id: { $in: created.schedules } });
    await ScheduleTemplate.deleteMany({ _id: { $in: created.templates } });
    await Slot.deleteMany({ _id: { $in: created.slots } });
    await CourseOffering.deleteMany({ _id: { $in: created.offerings } });
    await Course.deleteMany({ _id: { $in: created.courses } });
    await User.deleteMany({ _id: { $in: created.users } });
  }

  try {
    const [graphics, compilers] = await Course.create([
      { code: "CSEN 901", name: "Computer Graphics II", creditHours: 6 },
      { code: "CSEN 902", name: "Compiler Design", creditHours: 6 },
    ]);
    created.courses.push(graphics._id, compilers._id);

    const [graphicsOffering, compilersOffering] = await CourseOffering.create([
      { course: graphics._id, term: term._id, published: true },
      { course: compilers._id, term: term._id, published: true },
    ]);
    created.offerings.push(graphicsOffering._id, compilersOffering._id);

    const offeringByCode = {
      "CSEN 901": graphicsOffering,
      "CSEN 902": compilersOffering,
    };
    const courseByCode = {
      "CSEN 901": graphics,
      "CSEN 902": compilers,
    };

    const destinationSlots = await Slot.create(
      [
        { code: "CSEN 901", type: "Lecture", groupNumber: 2, day: "Saturday", startTime: "08:15", endTime: "10:15", room: "H12" },
        { code: "CSEN 902", type: "Lecture", groupNumber: 2, day: "Tuesday", startTime: "08:15", endTime: "10:15", room: "H12" },
        { code: "CSEN 901", type: "Tutorial", groupNumber: 2, day: "Saturday", startTime: "10:30", endTime: "12:30", room: "C3.201" },
        { code: "CSEN 901", type: "Tutorial", groupNumber: 4, day: "Sunday", startTime: "10:30", endTime: "12:30", room: "C3.202" },
        { code: "CSEN 902", type: "Tutorial", groupNumber: 2, day: "Tuesday", startTime: "10:30", endTime: "12:30", room: "C3.201" },
        { code: "CSEN 901", type: "Lab", groupNumber: 2, day: "Saturday", startTime: "13:00", endTime: "15:00", room: "C7.211" },
        { code: "CSEN 901", type: "Lab", groupNumber: 3, day: "Monday", startTime: "13:00", endTime: "15:00", room: "C7.212" },
        { code: "CSEN 902", type: "Lab", groupNumber: 2, day: "Wednesday", startTime: "13:00", endTime: "15:00", room: "C7.211" },
      ].map((spec) => ({
        offering: offeringByCode[spec.code]._id,
        course: courseByCode[spec.code]._id,
        term: term._id,
        type: spec.type,
        groupNumber: spec.groupNumber,
        day: spec.day,
        startTime: spec.startTime,
        endTime: spec.endTime,
        room: spec.room,
        maxCapacity: 25,
      }))
    );
    created.slots.push(...destinationSlots.map((slot) => slot._id));

    // The student's own template only exists so the destination is "another"
    // published group. Requirement 34 reads its id, not its slots.
    const [currentTemplate, destinationTemplate] = await ScheduleTemplate.create([
      {
        term: term._id,
        major: "CS",
        semester: 5,
        groupNumber: 11,
        slots: [],
        published: true,
      },
      {
        term: term._id,
        major: "CS",
        semester: 5,
        groupNumber: 12,
        slots: destinationSlots.map((slot) => slot._id),
        published: true,
      },
    ]);
    created.templates.push(currentTemplate._id, destinationTemplate._id);

    const student = await User.create({
      fullName: "Nour Adel",
      email: "6419034@student.guc.edu.eg",
      password: "not-used-in-tests",
      role: "student",
      studentType: "normal",
      studentId: "64-19034",
      major: "CS",
      currentSemester: 5,
      active: true,
    });
    created.users.push(student._id);

    const schedule = await StudentSchedule.create({
      student: student._id,
      term: term._id,
      studentType: "normal",
      template: currentTemplate._id,
      courses: [graphics._id, compilers._id],
      status: "Schedule Assigned",
    });
    created.schedules.push(schedule._id);

    return {
      student,
      graphics,
      currentTemplate,
      destinationTemplate,
      destinationSlots,
      remove,
    };
  } catch (error) {
    await remove();
    throw error;
  }
}
