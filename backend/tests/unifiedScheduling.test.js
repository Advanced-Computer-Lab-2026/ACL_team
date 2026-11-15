import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import mongoose from "mongoose";

import CourseOffering from "../models/CourseOffering.js";
import Slot from "../models/Slot.js";
import ScheduleTemplate from "../models/ScheduleTemplate.js";
import { DEFAULT_CAPACITY } from "../models/Slot.js";
import { slotsOverlap, sharedStudentsReason } from "../utils/scheduleUtils.js";
import { SeedSafetyError, readDatabaseName } from "../seed/unified/safety.js";
import { INTEGRATION_ISSUES } from "../seed/unified/integrationIssues.js";
import { buildFoundation } from "../seed/unified/fixtures/foundation.js";
import {
  DAYS,
  INTERVALS,
  CAPACITY,
  buildScheduling,
  controllerConflicts,
  requiredMeetings,
} from "../seed/unified/fixtures/scheduling.js";
import { writeScheduling } from "../seed/unified/writeScheduling.js";

const SOURCE_URI = "mongodb://user:s3cret-password@localhost:27017/scheduleDB";
const CURRENT = "2026/2027:Winter";
const PAST = "2025/2026:Winter";
const SPRING = "2026/2027:Spring";

function fakeConnection(databaseName, collections = []) {
  return {
    databaseName,
    collections,
    closed: false,
    async listCollections() {
      return this.collections;
    },
    async close() {
      this.closed = true;
    },
  };
}

function offering(scheduling, termKey, courseCode) {
  return scheduling.offerings.find((item) => item.termKey === termKey && item.courseCode === courseCode);
}

function template(scheduling, major, semester, groupNumber, tutorialNumber = null) {
  const matches = scheduling.templates
    .filter((item) => item.major === major && item.semester === semester && item.groupNumber === groupNumber)
    .sort((left, right) => left.tutorialNumber - right.tutorialNumber);

  if (tutorialNumber == null) return matches[0];
  return matches.find((item) => item.tutorialNumber === tutorialNumber);
}

const foundation = buildFoundation();
const scheduling = buildScheduling(foundation);
const again = buildScheduling(foundation);

test("scheduling fixtures are deterministic", () => {
  assert.deepEqual(again.offerings, scheduling.offerings);
  assert.deepEqual(again.slots, scheduling.slots);
  assert.deepEqual(again.templates, scheduling.templates);
  assert.deepEqual(again.slotChange, scheduling.slotChange);
});

test("offerings follow season, parity, identity and publication rules", () => {
  const identities = scheduling.offerings.map((item) => item.key);
  assert.equal(new Set(identities).size, identities.length);
  assert.equal(foundation.courses.filter((course) => course.code === "DMET 502").length, 1);
  assert.equal(scheduling.offerings.filter((item) => item.courseCode === "DMET 502").length, 1);

  for (const item of scheduling.offerings) {
    const course = foundation.courses.find((entry) => entry.code === item.courseCode);
    const term = foundation.terms.find((entry) => entry.key === item.termKey);
    const parity = term.season === "Winter" ? 1 : 0;

    assert.equal(course.offeringSeason.includes(term.season), true, item.key);
    assert.equal(item.instructors.length, 1);
    assert.equal(typeof item.instructors[0], "string");

    for (const group of item.eligibleGroups) {
      assert.equal(group.semester % 2, parity, item.key);
    }
  }

  const chemistry = offering(scheduling, CURRENT, "CHEMt 102");
  assert.equal(chemistry.published, true);
  assert.deepEqual(
    chemistry.eligibleGroups.map((group) => `${group.major}|${group.semester}`).sort(),
    ["CS|1", "CS|5", "DMET|1", "DMET|5"]
  );

  assert.equal(offering(scheduling, CURRENT, "ELEC 005").published, false);
  assert.equal(offering(scheduling, CURRENT, "ELEC 006").published, false);
  assert.equal(scheduling.counts.offeringsByTerm[CURRENT].published, 30);
  assert.equal(scheduling.counts.offeringsByTerm[CURRENT].unpublished, 2);
  assert.equal(scheduling.counts.offeringsByTerm["2026/2027:Summer"].total, 0);
  assert.equal(scheduling.counts.offeringsByTerm["2027/2028:Winter"].total, 0);

  const controller = readFileSync(new URL("../controllers/courseOfferingController.js", import.meta.url), "utf8");
  assert.match(controller, /has already started, so offerings can no longer be created/);
  const winter = foundation.terms.find((term) => term.key === CURRENT);
  assert.equal(winter.termStart <= new Date("2026-11-15T00:00:00.000Z"), true);
});

test("every offering has its required meetings and can satisfy publication", () => {
  for (const item of scheduling.offerings) {
    const course = foundation.courses.find((entry) => entry.code === item.courseCode);
    const own = scheduling.slots.filter((slot) => slot.offeringKey === item.key);

    const semester5 = item.termKey === CURRENT && item.eligibleGroups.some((group) => group.semester === 5)
      && item.courseCode !== "CHEMt 102";

    for (const [type, hours] of [
      ["Lecture", course.lectureHours],
      ["Tutorial", course.tutorialHours],
      ["Lab", course.labHours],
    ]) {
      const timetable = own.filter((slot) => slot.type === type && slot.purpose === "timetable");
      const lectureGroups = item.groups.length;
      const subgroups = type === "Lecture" || !semester5 ? lectureGroups : lectureGroups * 2;
      const need = requiredMeetings(hours) * subgroups;
      assert.equal(timetable.length, need, `${item.key} ${type}`);
      if (semester5 && type !== "Lecture" && timetable.length > 0) {
        assert.equal(timetable.every((slot) => slot.maxCapacity === 24), true, item.key);
      }
    }

    if (requiredMeetings(course.tutorialHours) > 0 && requiredMeetings(course.labHours) > 0) {
      const numbers = (type) => new Set(own.filter((slot) => slot.type === type).map((slot) => slot.groupNumber));
      for (const number of numbers("Tutorial")) assert.equal(numbers("Lab").has(number), true, item.key);
      for (const number of numbers("Lab")) assert.equal(numbers("Tutorial").has(number), true, item.key);
    }
  }
});

test("slots use official intervals, valid capacity and zero occupancy", () => {
  assert.deepEqual(INTERVALS, [
    ["08:15", "09:45"],
    ["10:00", "11:30"],
    ["11:45", "13:15"],
    ["13:45", "15:15"],
    ["15:45", "17:15"],
  ]);
  assert.deepEqual(DAYS, ["Saturday", "Sunday", "Monday", "Tuesday", "Wednesday", "Thursday"]);
  assert.deepEqual(CAPACITY, DEFAULT_CAPACITY);

  for (const slot of scheduling.slots) {
    const semester5Section = slot.termKey === CURRENT && slot.type !== "Lecture" && slot.maxCapacity === 24;
    assert.equal(INTERVALS.some(([start, end]) => slot.startTime === start && slot.endTime === end), true, slot.key);
    assert.equal(DAYS.includes(slot.day), true);
    assert.equal(slot.assignedCount, 0);
    assert.equal(slot.maxCapacity, semester5Section ? 24 : DEFAULT_CAPACITY[slot.type]);
    assert.equal(scheduling.offerings.some((item) => item.key === slot.offeringKey), true);
  }

  assert.equal(controllerConflicts(scheduling.slots, scheduling.offerings).length, 0);
});

test("the eleven templates are complete and conflict-free", () => {
  assert.deepEqual(
    scheduling.templates.map((item) => `${item.major}|${item.semester}|${item.groupNumber}|${item.tutorialNumber}|${item.creditHours}|${item.meetingCount}`),
    [
      "CS|1|1|1|34|18",
      "CS|5|1|1|28|14",
      "CS|5|1|2|28|14",
      "CS|5|2|3|28|14",
      "CS|5|2|4|28|14",
      "CS|5|3|5|28|14",
      "CS|5|3|6|28|14",
      "DMET|5|1|1|28|14",
      "DMET|5|1|2|28|14",
      "DMET|5|2|3|28|14",
      "DMET|5|2|4|28|14",
    ]
  );

  const cs = scheduling.templates.filter((item) => item.major === "CS" && item.semester === 5);
  const dmet = scheduling.templates.filter((item) => item.major === "DMET" && item.semester === 5);
  assert.equal(new Set(cs.map((item) => item.courseCodes.join("|"))).size, 1);
  assert.equal(new Set(dmet.map((item) => item.courseCodes.join("|"))).size, 1);
  assert.equal(cs[0].courseCodes.includes("CSEN 502"), true);
  assert.equal(cs[0].courseCodes.includes("DMET 502"), false);
  assert.equal(dmet[0].courseCodes.includes("DMET 502"), true);
  assert.equal(dmet[0].courseCodes.includes("CSEN 502"), false);

  const shared = scheduling.slots.find(
    (slot) => slot.courseCode === "MATH 501" && slot.type === "Lecture" && slot.groupNumber === 1 && slot.termKey === CURRENT
  );
  assert.equal(template(scheduling, "CS", 5, 1, 1).slotKeys.includes(shared.key), true);
  assert.equal(template(scheduling, "CS", 5, 1, 2).slotKeys.includes(shared.key), true);
  assert.equal(template(scheduling, "DMET", 5, 1, 1).slotKeys.includes(shared.key), true);
  assert.equal(template(scheduling, "DMET", 5, 1, 2).slotKeys.includes(shared.key), true);

  const commonTutorial = scheduling.slots.find(
    (slot) => slot.courseCode === "CSEN 503" && slot.type === "Tutorial" && slot.groupNumber === 2 && slot.termKey === CURRENT
  );
  assert.equal(template(scheduling, "CS", 5, 1, 2).slotKeys.includes(commonTutorial.key), true);
  assert.equal(template(scheduling, "DMET", 5, 1, 2).slotKeys.includes(commonTutorial.key), true);
  assert.equal(template(scheduling, "CS", 5, 1, 1).slotKeys.includes(commonTutorial.key), false);

  for (const item of scheduling.templates) {
    const meetings = scheduling.slots.filter((slot) => item.slotKeys.includes(slot.key));
    assert.equal(meetings.length, item.meetingCount);
    assert.equal(item.published, true);
    assert.equal(offering(scheduling, CURRENT, meetings[0].courseCode).published, true);

    for (let i = 0; i < meetings.length; i += 1) {
      for (let j = i + 1; j < meetings.length; j += 1) {
        assert.equal(slotsOverlap(meetings[i], meetings[j]), false, item.key);
      }
    }
  }
});

test("Salma's slot-change alternatives stay inside the real timetable", () => {
  const change = scheduling.slotChange;
  const byKey = new Map(scheduling.slots.map((slot) => [slot.key, slot]));
  const current = byKey.get(change.current.slotKey);
  const personal = byKey.get(change.personalClash.slotKey);
  const available = byKey.get(change.available.slotKey);
  const salma = template(scheduling, "DMET", 5, 1, 1);
  const salmaMeetings = scheduling.slots.filter((slot) => salma.slotKeys.includes(slot.key));
  const salmaCourses = new Set(["MATH 501", "DMET 501", "CSEN 605", "DMET 502"]);

  assert.equal(change.cohortClashWithheld.inserted, false);
  assert.equal(change.fullSlot.canonical, false);
  assert.equal(change.personalClash.inserted, false);
  assert.equal(change.available.inserted, false);
  assert.equal(change.available.sameParentLectureGroup, true);
  assert.equal(current.groupNumber, 1);
  assert.equal(available.groupNumber, 2);
  assert.equal(available.lectureGroup, 1);
  assert.equal(current.maxCapacity, 24);
  assert.equal(personal.maxCapacity, 24);
  assert.equal(available.maxCapacity, 24);
  assert.equal(personal.assignedCount, 0);
  assert.equal(salma.slotKeys.includes(current.key), true);
  assert.equal(salma.slotKeys.includes(personal.key), false);
  assert.equal(salma.slotKeys.includes(available.key), false);
  assert.equal(salmaMeetings.some((slot) => salmaCourses.has(slot.courseCode) && slotsOverlap(slot, personal)), true);
  assert.equal(sharedStudentsReason(personal, salmaMeetings.find((slot) => slotsOverlap(slot, personal))), null);
  assert.equal(salmaMeetings.some((slot) => slotsOverlap(slot, available)), false);
});

test("historical offerings can be duplicated and later workflows have their courses", () => {
  const historical = scheduling.offerings.filter((item) => item.termKey === PAST);
  assert.deepEqual(historical.map((item) => item.courseCode).sort(), template(scheduling, "CS", 5, 1).courseCodes);
  assert.equal(scheduling.counts.slotsByTerm[PAST].total, template(scheduling, "CS", 5, 1).meetingCount);

  const expected = {
    "Youssef's six semester-5 courses": true,
    "Youssef's additional CHEMt 102": true,
    "Salma's 22-hour probation schedule": true,
    "Omar's Spring draft": true,
    "Nour's intentionally invalid Spring draft": true,
    "Kareem's mandatory-course removal": true,
    "Ahmed's future draft": true,
    "Mariam Hassan's future draft": true,
    "Laila's DMET semester-7 courses": true,
    "Adam's semester-9 courses": true,
    "Adam's graduation-plan course CSEN 704": false,
    "Normal student group assignment": true,
    "CS swaps": true,
    "DMET swaps": true,
  };

  for (const row of scheduling.compatibility) {
    assert.equal(row.offerings && row.slots, expected[row.scenario], row.scenario);
  }

  const salma = scheduling.compatibility.find((row) => row.scenario.startsWith("Salma"));
  assert.equal(salma.hours, 22);
  assert.equal(scheduling.slots.some((slot) => slot.termKey === SPRING && slot.courseCode === "MATH 401"), true);
  assert.equal(JSON.stringify(scheduling).includes("walletBalance"), false);
});

test("scheduling documents validate against the mongoose schemas", async () => {
  const ids = new Map();
  const idFor = (key) => {
    if (!ids.has(key)) ids.set(key, new mongoose.Types.ObjectId());
    return ids.get(key);
  };

  for (const item of scheduling.offerings) {
    await new CourseOffering({
      course: idFor(`course:${item.courseCode}`),
      term: idFor(`term:${item.termKey}`),
      instructors: item.instructors,
      eligibleGroups: item.eligibleGroups,
      published: item.published,
    }).validate();
  }

  for (const slot of scheduling.slots) {
    await new Slot({
      offering: idFor(`offering:${slot.offeringKey}`),
      course: idFor(`course:${slot.courseCode}`),
      term: idFor(`term:${slot.termKey}`),
      type: slot.type,
      groupNumber: slot.groupNumber,
      ...(slot.lectureGroup ? { lectureGroup: slot.lectureGroup } : {}),
      day: slot.day,
      startTime: slot.startTime,
      endTime: slot.endTime,
      room: slot.room,
      maxCapacity: slot.maxCapacity,
      assignedCount: slot.assignedCount,
    }).validate();
  }

  for (const item of scheduling.templates) {
    await new ScheduleTemplate({
      term: idFor(`term:${item.termKey}`),
      major: item.major,
      semester: item.semester,
      groupNumber: item.groupNumber,
      tutorialNumber: item.tutorialNumber,
      slots: item.slotKeys.map((key) => idFor(`slot:${key}`)),
      published: item.published,
    }).validate();
  }
});

test("the scheduling writer stays behind the safety gate", async () => {
  let inserts = 0;
  const issue = INTEGRATION_ISSUES.find((entry) => entry.id === "I14");

  assert.equal(issue.status, "pre-existing");
  assert.match(issue.detail, /actual 4 and expected 2/);

  await assert.rejects(
    () => writeScheduling(
      { mode: "init", databaseName: "scheduleDB", mongoUri: SOURCE_URI },
      { connect: async () => fakeConnection("scheduleDB"), insert: async () => { inserts += 1; } }
    ),
    (error) => error instanceof SeedSafetyError && error.message === "Refusing to use scheduleDB."
  );
  assert.equal(inserts, 0);

  const dry = await writeScheduling(
    { mode: "dry-run", databaseName: "scheduleDB_v2" },
    { connect: async () => { throw new Error("connect called"); } }
  );
  assert.equal(dry.wrote, false);
  assert.equal(dry.counts.offerings, scheduling.counts.offerings);

  await assert.rejects(
    () => writeScheduling({ mode: "init", databaseName: "scheduleDB_v2", mongoUri: SOURCE_URI }),
    (error) => error instanceof SeedSafetyError && /does not open a database connection/.test(error.message)
  );

  const connection = fakeConnection("scheduleDB_v2");
  let payload = null;
  const written = await writeScheduling(
    { mode: "init", databaseName: "scheduleDB_v2", mongoUri: SOURCE_URI },
    {
      connect: async (uri) => {
        assert.equal(readDatabaseName(uri), "scheduleDB_v2");
        return connection;
      },
      insert: async (_connection, documents) => {
        payload = documents;
      },
    }
  );

  assert.equal(written.wrote, true);
  assert.equal(written.dropped, false);
  assert.equal(connection.closed, true);
  assert.equal(payload.slots.length, scheduling.slots.length);
  assert.equal(payload.slots.every((slot) => slot.assignedCount === 0), true);
  assert.equal(payload.offerings.some((item) => item.courseCode === "DMET 502"), true);

  const occupied = fakeConnection("scheduleDB_v2", ["slots"]);
  await assert.rejects(
    () => writeScheduling(
      { mode: "init", databaseName: "scheduleDB_v2", mongoUri: SOURCE_URI },
      { connect: async () => occupied, insert: async () => { inserts += 1; } }
    ),
    (error) => error instanceof SeedSafetyError
  );
  assert.equal(inserts, 0);
});
