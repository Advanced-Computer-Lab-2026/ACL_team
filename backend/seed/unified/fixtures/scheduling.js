/*
 * Deterministic offerings, slots and schedule templates.
 * This module does not connect to a database. Instructor names are strings
 * because the application has no Instructor model.
 *
 * Times are the five official intervals only. Placement walks course, group
 * and component in a fixed order and takes the first free day, interval and
 * room. It does not invent times and it does not set assignedCount.
 */

import { slotsOverlap, sharedStudentsReason } from "../../../utils/scheduleUtils.js";
import { coursesFor } from "./courses.js";
import { buildFoundation } from "./foundation.js";
import { expandSemester5 } from "./semester5Subgroups.js";

export const DAYS = Object.freeze([
  "Saturday",
  "Sunday",
  "Monday",
  "Tuesday",
  "Wednesday",
  "Thursday",
]);

export const INTERVALS = Object.freeze([
  ["08:15", "09:45"],
  ["10:00", "11:30"],
  ["11:45", "13:15"],
  ["13:45", "15:15"],
  ["15:45", "17:15"],
]);

const ROOMS = Object.freeze({
  Lecture: Object.freeze(["H1", "H2", "H3", "H4", "H5", "H6", "H7", "H8"]),
  Tutorial: Object.freeze(["C3.101", "C3.102", "C3.103", "C3.104", "C3.105", "C3.106", "C3.107", "C3.108"]),
  Lab: Object.freeze(["LAB-1", "LAB-2", "LAB-3", "LAB-4", "LAB-5", "LAB-6"]),
});

export const CAPACITY = Object.freeze({ Lecture: 120, Tutorial: 25, Lab: 25 });

const TYPE_ORDER = { Lecture: 0, Tutorial: 1, Lab: 2 };
const CURRENT = "2026/2027:Winter";
const PAST = "2025/2026:Winter";
const SPRING = "2026/2027:Spring";
const SUMMER = "2026/2027:Summer";
const NEXT_WINTER = "2027/2028:Winter";

const INSTRUCTORS = Object.freeze({
  "CSEN 102": "Dr. Karim Adel",
  "MATH 103": "Dr. Ahmed Hassan",
  "CHEMp 102": "Dr. Nermine Adel",
  "CHEMt 102": "Dr. Nermine Adel",
  "PHYS 101": "Dr. Tamer Fouad",
  "EDPT 201": "Dr. Ayman Zaki",
  "AS 102": "Ms. Nadine Farouk",
  "DE 101": "Ms. Anna Becker",
  "SM 101": "Ms. Jessica Miller",
  "MATH 203": "Dr. Hala Mansour",
  "PHYS 202": "Dr. Rania Said",
  "CSEN 202": "Dr. Salma Nabil",
  "ENGD 301": "Dr. Heba Ramzy",
  "ELCT 201": "Dr. Khaled Morsi",
  "DE 202": "Mr. Lukas Weber",
  "CPS 402": "Ms. Nadine Farouk",
  "MATH 301": "Dr. Ahmed Hassan",
  "PHYSp 301": "Dr. Tamer Fouad",
  "PHYSt 301": "Dr. Rania Said",
  "ELCT 301": "Dr. Ayman Zaki",
  "CSEN 301": "Dr. Omar Fathy",
  "DE 303": "Ms. Anna Becker",
  "MATH 401": "Dr. Hala Mansour",
  "CSEN 403": "Dr. Laila Samir",
  "CSIS 402": "Dr. Heba Ramzy",
  "CSEN 401": "Dr. Youssef Hany",
  "ELCT 401": "Dr. Khaled Morsi",
  "COMM 401": "Dr. Ayman Zaki",
  "RPW 401": "Ms. Jessica Miller",
  "DE 404": "Mr. Lukas Weber",
  "MATH 501": "Dr. Ahmed Hassan",
  "DMET 501": "Dr. Mona Khaled",
  "CSEN 501": "Dr. Karim Adel",
  "CSEN 503": "Dr. Omar Fathy",
  "CSEN 605": "Dr. Laila Samir",
  "CSEN 502": "Dr. Youssef Hany",
  "DMET 502": "Dr. Mona Khaled",
  "CSEN 601": "Dr. Hesham Gamal",
  "CSEN 602": "Dr. Dalia Wael",
  "MNGT 601": "Dr. Amr Salah",
  "DMET 602": "Dr. Sherif Tarek",
  "CSEN 603": "Dr. Mostafa Reda",
  "CSEN 604": "Dr. Karim Adel",
  "DMET 601": "Dr. Yasmine Anwar",
  "DMET 603": "Dr. Walid Nasser",
  "CSEN 701": "Dr. Salma Nabil",
  "DMET 702": "Dr. Mona Khaled",
  "DMET 703": "Dr. Sherif Tarek",
  "DMET 704": "Dr. Yasmine Anwar",
  "DMET 706": "Dr. Walid Nasser",
  "DMET 901": "Dr. Mona Khaled",
  "CSEN 901": "Dr. Hesham Gamal",
  "CSEN 903": "Dr. Dalia Wael",
  "ELEC 005": "Dr. Tarek Gaber",
  "ELEC 006": "Dr. Sameh Lotfy",
});

const TEMPLATES = Object.freeze([
  { major: "CS", semester: 1, groupNumber: 1 },
  { major: "CS", semester: 5, groupNumber: 1 },
  { major: "CS", semester: 5, groupNumber: 2 },
  { major: "CS", semester: 5, groupNumber: 3 },
  { major: "DMET", semester: 5, groupNumber: 1 },
  { major: "DMET", semester: 5, groupNumber: 2 },
]);

function assert(condition, message) {
  if (!condition) throw new Error(message);
}

export function requiredMeetings(hours) {
  return Math.ceil(Number(hours || 0) / 2);
}

function isSpecialCourse(code) {
  return ["DE", "AS", "SM", "CPS", "RPW"].some((prefix) => code.startsWith(prefix));
}

function codesFor(catalogue, major, semester) {
  return coursesFor(catalogue, major, semester).map((course) => course.code);
}

function cohortKey(group) {
  return `${group.major}|${group.semester}`;
}

function sameCohort(left, right) {
  const keys = new Set(left.eligibleGroups.map(cohortKey));
  return right.eligibleGroups.some((group) => keys.has(cohortKey(group)));
}

function roomKey(room) {
  return String(room).trim().toLowerCase();
}

function instructorNames(offering) {
  return (offering?.instructors ?? []).map((name) => name.trim().toLowerCase()).filter(Boolean);
}

function offeringIdentity(termKey, courseCode) {
  return `${termKey}|${courseCode}`;
}

function components(course) {
  return [
    ["Lecture", course.lectureHours],
    ["Tutorial", course.tutorialHours],
    ["Lab", course.labHours],
  ];
}

export function controllerConflicts(slots, offerings) {
  const byKey = new Map(offerings.map((offering) => [offering.key, offering]));
  const conflicts = [];

  for (let i = 0; i < slots.length; i += 1) {
    for (let j = i + 1; j < slots.length; j += 1) {
      const a = slots[i];
      const b = slots[j];

      if (a.termKey !== b.termKey || !slotsOverlap(a, b)) continue;

      const offeringA = byKey.get(a.offeringKey);
      const offeringB = byKey.get(b.offeringKey);
      const sameOffering = a.offeringKey === b.offeringKey;
      const sameSection = sameOffering && a.type === b.type && a.groupNumber === b.groupNumber;

      if (roomKey(a.room) === roomKey(b.room)) {
        conflicts.push({ kind: "room", a: a.key, b: b.key, detail: a.room });
      }

      if (!sameOffering) {
        const shared = instructorNames(offeringA).find((name) => instructorNames(offeringB).includes(name));
        if (shared) conflicts.push({ kind: "instructor", a: a.key, b: b.key, detail: shared });
      }

      if (!sameSection && offeringA && offeringB && (sameOffering || sameCohort(offeringA, offeringB))) {
        const reason = sharedStudentsReason(a, b);
        if (reason) conflicts.push({ kind: "students", a: a.key, b: b.key, detail: reason });
      }
    }
  }

  return conflicts;
}

function physicallyBlocked(existing, candidate, offerings) {
  if (existing.termKey !== candidate.termKey || !slotsOverlap(existing, candidate)) return false;
  if (roomKey(existing.room) === roomKey(candidate.room)) return true;

  const byKey = new Map(offerings.map((offering) => [offering.key, offering]));
  const sharedInstructor = instructorNames(byKey.get(existing.offeringKey))
    .find((name) => instructorNames(byKey.get(candidate.offeringKey)).includes(name));

  if (sharedInstructor) return true;

  const sameOffering = existing.offeringKey === candidate.offeringKey;
  const sameSection = sameOffering && existing.type === candidate.type && existing.groupNumber === candidate.groupNumber;

  if (sameSection) return true;

  const offeringA = byKey.get(existing.offeringKey);
  const offeringB = byKey.get(candidate.offeringKey);

  return Boolean(
    offeringA && offeringB && (sameOffering || sameCohort(offeringA, offeringB)) && sharedStudentsReason(existing, candidate)
  );
}

function placeMeetings(demands, offerings) {
  const placed = [];

  for (const demand of demands) {
    let chosen = null;

    for (const day of DAYS) {
      for (const [startTime, endTime] of INTERVALS) {
        for (const room of ROOMS[demand.type]) {
          const candidate = { ...demand, day, startTime, endTime, room };

          if (placed.every((slot) => !physicallyBlocked(slot, candidate, offerings))) {
            chosen = candidate;
            break;
          }
        }

        if (chosen) break;
      }

      if (chosen) break;
    }

    if (!chosen) {
      throw new Error(
        `No official interval is free for ${demand.courseCode} ${demand.type} group ${demand.groupNumber} in ${demand.termKey}.`
      );
    }

    placed.push(chosen);
  }

  return placed;
}

function meetingsFor(spec, course) {
  const meetings = [];

  for (const groupNumber of spec.groups) {
    for (const [type, hours] of components(course)) {
      const count = requiredMeetings(hours);

      for (let session = 1; session <= count; session += 1) {
        const slot = {
          offeringKey: spec.key,
          termKey: spec.termKey,
          courseCode: spec.courseCode,
          type,
          groupNumber,
          session,
          purpose: "timetable",
          maxCapacity: CAPACITY[type],
          assignedCount: 0,
        };

        if (type !== "Lecture") slot.lectureGroup = groupNumber;

        slot.key = [
          spec.termKey,
          spec.courseCode,
          type,
          groupNumber,
          slot.lectureGroup ?? "-",
          `s${session}`,
        ].join("|");

        meetings.push(slot);
      }
    }
  }

  return meetings;
}

function slotStamp(slot) {
  return `${slot.day} ${slot.startTime}–${slot.endTime} ${slot.room}`;
}

function overlapsStamp(slot, day, startTime, endTime) {
  return slot.day === day && slot.startTime < endTime && startTime < slot.endTime;
}

function buildTemplates(catalogue, offerings, slots) {
  return TEMPLATES.map((template) => {
    const courseCodes = codesFor(catalogue, template.major, template.semester);
    const chosen = slots.filter((slot) => {
      if (slot.termKey !== CURRENT || slot.purpose !== "timetable") return false;
      if (!courseCodes.includes(slot.courseCode)) return false;

      const offering = offerings.find((item) => item.key === slot.offeringKey);
      const eligible = offering.eligibleGroups.some(
        (group) => group.major === template.major && group.semester === template.semester
      );

      if (!eligible) return false;

      return slot.type === "Lecture"
        ? slot.groupNumber === template.groupNumber
        : slot.lectureGroup === template.groupNumber;
    });

    const present = [...new Set(chosen.map((slot) => slot.courseCode))].sort();

    assert(
      present.join("|") === [...courseCodes].sort().join("|"),
      `${template.major} semester ${template.semester} group ${template.groupNumber} is missing ${courseCodes.filter((code) => !present.includes(code)).join(", ")}.`
    );

    for (const code of courseCodes) {
      const course = catalogue.find((item) => item.code === code);
      const own = chosen.filter((slot) => slot.courseCode === code);

      for (const [type, hours] of components(course)) {
        const need = requiredMeetings(hours);
        const have = own.filter((slot) => slot.type === type).length;

        assert(
          have === need,
          `${template.major} ${template.semester} group ${template.groupNumber} ${code} needs ${need} ${type} meetings and has ${have}.`
        );
      }
    }

    for (let i = 0; i < chosen.length; i += 1) {
      for (let j = i + 1; j < chosen.length; j += 1) {
        assert(
          !slotsOverlap(chosen[i], chosen[j]),
          `${template.major} ${template.semester} group ${template.groupNumber} clashes: ${chosen[i].courseCode} and ${chosen[j].courseCode}.`
        );
      }
    }

    const creditHours = courseCodes.reduce(
      (sum, code) => sum + catalogue.find((course) => course.code === code).creditHours,
      0
    );

    return {
      key: `${CURRENT}|${template.major}|${template.semester}|${template.groupNumber}`,
      termKey: CURRENT,
      major: template.major,
      semester: template.semester,
      groupNumber: template.groupNumber,
      tutorialNumber: template.groupNumber,
      published: true,
      courseCodes: [...courseCodes].sort(),
      slotKeys: chosen.map((slot) => slot.key).sort(),
      creditHours,
      meetingCount: chosen.length,
      timetable: chosen
        .map((slot) => ({
          courseCode: slot.courseCode,
          type: slot.type,
          groupNumber: slot.groupNumber,
          lectureGroup: slot.lectureGroup ?? null,
          day: slot.day,
          startTime: slot.startTime,
          endTime: slot.endTime,
          room: slot.room,
          instructor: offerings.find((offering) => offering.key === slot.offeringKey).instructors[0],
        }))
        .sort((a, b) => DAYS.indexOf(a.day) - DAYS.indexOf(b.day)
          || a.startTime.localeCompare(b.startTime)
          || a.courseCode.localeCompare(b.courseCode)
          || TYPE_ORDER[a.type] - TYPE_ORDER[b.type]),
    };
  });
}

function salmaAlternatives(offerings, slots, templates) {
  const offering = offerings.find((item) => item.key === offeringIdentity(CURRENT, "CSEN 503"));
  const current = slots.find(
    (slot) => slot.offeringKey === offering.key
      && slot.purpose === "timetable"
      && slot.type === "Tutorial"
      && slot.groupNumber === 1
  );
  const blockedLecture = slots.find(
    (slot) => slot.termKey === CURRENT
      && slot.courseCode === "DMET 502"
      && slot.type === "Lecture"
      && slot.groupNumber === 1
  );

  assert(current, "Salma's current CSEN 503 tutorial was not placed.");
  assert(blockedLecture, "Salma's DMET 502 lecture was not placed.");

  const dmetGroup = templates.find((template) => template.major === "DMET" && template.semester === 5 && template.groupNumber === 1);
  assert(
    dmetGroup.slotKeys.includes(current.key),
    "Salma's DMET semester-5 group-1 template must contain her current tutorial."
  );

  function bareTutorial(groupNumber, session, purpose) {
    return {
      key: `${offering.key}|Tutorial|${groupNumber}|-|${session}`,
      offeringKey: offering.key,
      termKey: CURRENT,
      courseCode: "CSEN 503",
      type: "Tutorial",
      groupNumber,
      session,
      purpose,
      maxCapacity: CAPACITY.Tutorial,
      assignedCount: 0,
    };
  }

  const salmaCourses = new Set(["MATH 501", "DMET 501", "CSEN 503", "CSEN 605", "DMET 502"]);
  const templateMeetings = slots.filter((slot) => dmetGroup.slotKeys.includes(slot.key));
  const salmaMeetings = templateMeetings.filter((slot) => salmaCourses.has(slot.courseCode));
  const extras = [];
  let personal = null;

  for (const day of DAYS) {
    for (const [startTime, endTime] of INTERVALS) {
      const overlapped = salmaMeetings.filter(
        (slot) => slot.courseCode !== "CSEN 503" && overlapsStamp(slot, day, startTime, endTime)
      );

      if (overlapped.length === 0) continue;

      for (const room of ROOMS.Tutorial) {
        const slot = { ...bareTutorial(4, "personal", "slot-change-personal-clash"), day, startTime, endTime, room };
        const publicationSafe = overlapped.every((meeting) => !sharedStudentsReason(slot, meeting));
        const placeable = publicationSafe && slots.every((existing) => !physicallyBlocked(existing, slot, offerings));

        if (placeable) {
          personal = { slot, overlapped };
          break;
        }
      }

      if (personal) break;
    }

    if (personal) break;
  }

  assert(personal, "No publication-safe CSEN 503 tutorial overlaps another course in Salma's group-1 timetable.");
  extras.push(personal.slot);

  let available = null;

  for (const day of DAYS) {
    for (const [startTime, endTime] of INTERVALS) {
      if (templateMeetings.some((slot) => overlapsStamp(slot, day, startTime, endTime))) continue;

      for (const room of ROOMS.Tutorial) {
        const slot = {
          ...bareTutorial(5, "open", "slot-change-available"),
          lectureGroup: 1,
          day,
          startTime,
          endTime,
          room,
        };

        if (slots.concat(extras).every((existing) => !physicallyBlocked(existing, slot, offerings))) {
          available = slot;
          break;
        }
      }

      if (available) break;
    }

    if (available) break;
  }

  assert(available, "No official interval is free for Salma's non-conflicting CSEN 503 tutorial.");
  extras.push(available);

  return {
    current: {
      slotKey: current.key,
      when: slotStamp(current),
      maxCapacity: current.maxCapacity,
      assignedCount: current.assignedCount,
    },
    personalClash: {
      slotKey: personal.slot.key,
      when: slotStamp(personal.slot),
      overlaps: personal.overlapped.map((slot) => `${slot.courseCode} ${slot.type} group ${slot.groupNumber}`).join(", "),
      inserted: true,
      maxCapacity: personal.slot.maxCapacity,
      publicationSafe: true,
      reason: "The times overlap Salma's other course, and the section numbers differ, so offering publication does not treat them as the same students.",
    },
    cohortClashWithheld: {
      overlaps: `${blockedLecture.courseCode} ${blockedLecture.type} group ${blockedLecture.groupNumber} (${slotStamp(blockedLecture)})`,
      inserted: false,
      reason: "A tutorial whose lecture group matches that lecture fails the offering publish clash check. It is not stored.",
    },
    available: {
      slotKey: available.key,
      when: slotStamp(available),
      maxCapacity: available.maxCapacity,
      assignedCount: available.assignedCount,
    },
    fullSlot: {
      canonical: false,
      reason: "Slot.reserveSeat copies a full slot into an overflow twin. Filling a canonical template slot, or shrinking one, would break template consistency and swap eligibility. The full-slot case belongs in an isolated workflow.",
    },
    slots: extras,
  };
}

function publishIssues(offering, course, slots) {
  const own = slots.filter((slot) => slot.offeringKey === offering.key);
  const issues = [];

  if (own.length === 0) issues.push("it has no slots");
  if (offering.instructors.length === 0) issues.push("it has no instructors");

  if (!isSpecialCourse(course.code) && offering.eligibleGroups.length === 0) {
    issues.push("it has no eligible major/semester groups");
  }

  if (!isSpecialCourse(course.code)) {
    for (const [type, hours] of components(course)) {
      const need = requiredMeetings(hours);
      const have = own.filter((slot) => slot.type === type).length;
      if (have < need) issues.push(`it needs at least ${need} ${type} slot(s) but has ${have}`);
    }

    const tutorialNeed = requiredMeetings(course.tutorialHours);
    const labNeed = requiredMeetings(course.labHours);

    if (tutorialNeed > 0 && labNeed > 0) {
      const numbers = (type) => new Set(own.filter((slot) => slot.type === type).map((slot) => slot.groupNumber));
      for (const number of numbers("Tutorial")) {
        if (!numbers("Lab").has(number)) issues.push(`tutorial ${number} has no lab ${number}`);
      }
      for (const number of numbers("Lab")) {
        if (!numbers("Tutorial").has(number)) issues.push(`lab ${number} has no tutorial ${number}`);
      }
    }
  }

  return issues;
}

function specsFor(catalogue) {
  const specs = [];
  const both = (semester) => [{ major: "CS", semester }, { major: "DMET", semester }];
  const only = (major, semester) => [{ major, semester }];

  function add(termKey, courseCodes, groups, eligibleGroups, published = true) {
    for (const courseCode of courseCodes) {
      specs.push({
        key: offeringIdentity(termKey, courseCode),
        termKey,
        courseCode,
        groups: [...groups],
        eligibleGroups: eligibleGroups.map((group) => ({ ...group })),
        published,
        instructors: [INSTRUCTORS[courseCode]],
      });
    }
  }

  const semester5 = {
    cs: codesFor(catalogue, "CS", 5),
    dmet: codesFor(catalogue, "DMET", 5),
  };
  const sharedFifth = semester5.cs.filter((code) => semester5.dmet.includes(code));

  add(CURRENT, codesFor(catalogue, "CS", 1), [1], both(1));
  add(CURRENT, codesFor(catalogue, "CS", 3), [1], both(3));
  add(CURRENT, sharedFifth, [1, 2, 3], both(5));
  add(CURRENT, ["CSEN 502"], [1, 2, 3], only("CS", 5));
  add(CURRENT, ["DMET 502"], [1, 2], only("DMET", 5));
  add(CURRENT, codesFor(catalogue, "DMET", 7), [1], only("DMET", 7));
  add(CURRENT, ["CSEN 901", "CSEN 903"], [1], only("CS", 9));
  add(CURRENT, ["DMET 901"], [1], both(9));
  add(CURRENT, ["ELEC 005", "ELEC 006"], [1], both(9), false);
  add(PAST, semester5.cs, [1], only("CS", 5));
  add(SPRING, codesFor(catalogue, "CS", 2), [1], both(2));
  add(SPRING, codesFor(catalogue, "CS", 4), [1], both(4));
  add(SPRING, codesFor(catalogue, "CS", 6).filter((code) => codesFor(catalogue, "DMET", 6).includes(code)), [1], both(6));
  add(SPRING, ["CSEN 603", "CSEN 604"], [1], only("CS", 6));
  add(SPRING, ["DMET 601", "DMET 603"], [1], only("DMET", 6));

  const chemistry = specs.find((spec) => spec.key === offeringIdentity(CURRENT, "CHEMt 102"));
  chemistry.eligibleGroups.push({ major: "CS", semester: 5 }, { major: "DMET", semester: 5 });

  const embedded = specs.find((spec) => spec.key === offeringIdentity(CURRENT, "CSEN 701"));
  embedded.eligibleGroups = both(7);

  return specs;
}

function validateSpecs(catalogue, terms, specs) {
  const seen = new Set();

  for (const spec of specs) {
    const course = catalogue.find((item) => item.code === spec.courseCode);
    const term = terms.find((item) => item.key === spec.termKey);

    assert(course, `${spec.courseCode} is not in the catalogue.`);
    assert(term, `${spec.termKey} is not a foundation term.`);
    assert(!seen.has(spec.key), `${spec.key} is duplicated.`);
    assert(spec.instructors.length === 1 && spec.instructors[0], `${spec.courseCode} needs one instructor name.`);
    seen.add(spec.key);

    if (course.offeringSeason.length > 0 && !course.offeringSeason.includes(term.season)) {
      throw new Error(`${course.code} is not taught in ${term.season}.`);
    }

    const parity = term.season === "Winter" ? 1 : term.season === "Spring" ? 0 : null;

    for (const group of spec.eligibleGroups) {
      if (parity !== null && group.semester % 2 !== parity) {
        throw new Error(`${term.season} cannot offer ${group.major} semester ${group.semester}.`);
      }
    }
  }
}

function compatibilityMatrix(foundation, scheduling) {
  const byCode = new Map(foundation.courses.map((course) => [course.code, course]));

  function row(scenario, termKey, courseCodes, note) {
    const missingOfferings = courseCodes.filter(
      (code) => !scheduling.offerings.some((offering) => offering.termKey === termKey && offering.courseCode === code && offering.published)
    );
    const missingSlots = courseCodes.filter(
      (code) => !scheduling.slots.some((slot) => slot.termKey === termKey && slot.courseCode === code && slot.purpose === "timetable")
    );

    return {
      scenario,
      termKey,
      courses: courseCodes,
      offerings: missingOfferings.length === 0,
      slots: missingSlots.length === 0,
      missingOfferings,
      missingSlots,
      note,
    };
  }

  const youssef = codesFor(foundation.courses, "CS", 5);
  const salma = ["MATH 501", "DMET 501", "CSEN 503", "CSEN 605", "DMET 502"];
  const cs5 = scheduling.templates.filter((template) => template.major === "CS" && template.semester === 5);
  const dmet5 = scheduling.templates.filter((template) => template.major === "DMET" && template.semester === 5);
  const chemistry = scheduling.slots.filter((slot) => slot.termKey === CURRENT && slot.courseCode === "CHEMt 102");
  const youssefTemplate = cs5.find((template) => template.groupNumber === 1);
  const youssefMeetings = scheduling.slots.filter((slot) => youssefTemplate.slotKeys.includes(slot.key));
  const chemistryOverlapsYoussef = chemistry.some((slot) => youssefMeetings.some((meeting) => slotsOverlap(slot, meeting)));

  return [
    row("Youssef's six semester-5 courses", CURRENT, youssef, "CS semester-5 group 1 contains every meeting."),
    {
      ...row("Youssef's additional CHEMt 102", CURRENT, ["CHEMt 102"], chemistryOverlapsYoussef
        ? "CHEMt 102 overlaps CS semester-5 group 1."
        : "CHEMt 102 is eligible for CS semester 5 and does not overlap group 1."),
      offerings: scheduling.offerings.some((offering) => offering.courseCode === "CHEMt 102" && offering.eligibleGroups.some((group) => group.major === "CS" && group.semester === 5)),
    },
    {
      ...row("Salma's 22-hour probation schedule", CURRENT, salma, "Subset of DMET semester-5 group 1. CSEN 501 is omitted. No schedule is created."),
      hours: salma.reduce((sum, code) => sum + byCode.get(code).creditHours, 0),
    },
    row("Omar's Spring draft", SPRING, codesFor(foundation.courses, "CS", 4), "Spring semester-4 offerings exist. No draft is created."),
    row("Nour's intentionally invalid Spring draft", SPRING, codesFor(foundation.courses, "DMET", 4), "The courses exist. The later draft is invalid because of its hours, not because a course is missing."),
    row(
      "Kareem's mandatory-course removal",
      SPRING,
      [...new Set([...codesFor(foundation.courses, "CS", 6), "MATH 401", "ELCT 401", "CSEN 403"])],
      "Spring semester 6 and the three failed semester-4 courses are offered."
    ),
    row("Ahmed's future draft", CURRENT, codesFor(foundation.courses, "CS", 3), "Winter semester-3 offerings exist. No draft is created."),
    row("Mariam Hassan's future draft", CURRENT, codesFor(foundation.courses, "DMET", 3), "Winter semester-3 offerings exist. No draft is created."),
    row("Laila's DMET semester-7 courses", CURRENT, ["CSEN 701", "DMET 702", "DMET 703", "DMET 704", "DMET 706"], "Her current load omits DMET 702. The offering still exists."),
    row("Adam's semester-9 courses", CURRENT, ["DMET 901", "CSEN 901", "CSEN 903"], "Current Winter offerings exist. No schedule is created."),
    {
      scenario: "Adam's graduation-plan course CSEN 704",
      termKey: NEXT_WINTER,
      courses: ["CSEN 704"],
      offerings: false,
      slots: false,
      missingOfferings: ["CSEN 704"],
      missingSlots: ["CSEN 704"],
      note: `CSEN 704 is a ${byCode.get("CSEN 704").offeringSeason.join("/")} course. Winter 2027/2028 is intentionally empty, so a later plan can place the season without a pre-seeded offering.`,
    },
    {
      scenario: "Normal student group assignment",
      termKey: CURRENT,
      courses: [],
      offerings: true,
      slots: scheduling.templates.length === 6 && scheduling.templates.every((template) => template.slotKeys.length > 0),
      missingOfferings: [],
      missingSlots: [],
      note: "Six published templates. No student is assigned in this checkpoint.",
    },
    {
      scenario: "CS swaps",
      termKey: CURRENT,
      courses: cs5[0].courseCodes,
      offerings: true,
      slots: true,
      missingOfferings: [],
      missingSlots: [],
      note: cs5.every((template) => template.courseCodes.join("|") === cs5[0].courseCodes.join("|"))
        ? "Groups 1, 2 and 3 carry the same CS semester-5 courses and each template is conflict-free."
        : "CS semester-5 groups do not share a course set.",
    },
    {
      scenario: "DMET swaps",
      termKey: CURRENT,
      courses: dmet5[0].courseCodes,
      offerings: true,
      slots: true,
      missingOfferings: [],
      missingSlots: [],
      note: dmet5.every((template) => template.courseCodes.join("|") === dmet5[0].courseCodes.join("|"))
        ? "Groups 1 and 2 carry the same DMET semester-5 courses and each template is conflict-free."
        : "DMET semester-5 groups do not share a course set.",
    },
  ];
}

export function buildLegacyScheduling(foundation = buildFoundation()) {
  const catalogue = foundation.courses;
  const terms = foundation.terms;
  const specs = specsFor(catalogue);

  validateSpecs(catalogue, terms, specs);

  const demands = specs
    .flatMap((spec) => meetingsFor(spec, catalogue.find((course) => course.code === spec.courseCode)))
    .sort((a, b) => a.termKey.localeCompare(b.termKey)
      || a.courseCode.localeCompare(b.courseCode)
      || a.groupNumber - b.groupNumber
      || TYPE_ORDER[a.type] - TYPE_ORDER[b.type]
      || a.session - b.session);

  const slots = [];

  for (const termKey of [PAST, CURRENT, SPRING]) {
    slots.push(...placeMeetings(demands.filter((demand) => demand.termKey === termKey), specs));
  }

  const templates = buildTemplates(catalogue, specs, slots);
  const alternatives = salmaAlternatives(specs, slots, templates);
  slots.push(...alternatives.slots);

  const conflicts = controllerConflicts(slots, specs);
  assert(conflicts.length === 0, `Timetable has ${conflicts.length} controller conflict(s): ${conflicts[0]?.kind} ${conflicts[0]?.a}.`);

  const keys = new Set();
  for (const slot of slots) {
    assert(!keys.has(slot.key), `Duplicate slot ${slot.key}.`);
    keys.add(slot.key);
    assert(INTERVALS.some(([start, end]) => slot.startTime === start && slot.endTime === end), `${slot.key} is outside the official intervals.`);
    assert(DAYS.includes(slot.day), `${slot.key} is on ${slot.day}.`);
    assert(slot.assignedCount === 0, `${slot.key} has occupancy before any student schedule.`);
    assert(slot.maxCapacity >= 1 && slot.assignedCount <= slot.maxCapacity, `${slot.key} has an invalid capacity.`);
    assert(specs.some((spec) => spec.key === slot.offeringKey), `${slot.key} does not reference an offering.`);
  }

  for (const spec of specs) {
    const course = catalogue.find((item) => item.code === spec.courseCode);
    const issues = publishIssues(spec, course, slots.filter((slot) => slot.purpose !== "slot-change-clash-withheld"));
    assert(issues.length === 0, `${spec.key} cannot meet publish requirements: ${issues.join("; ")}.`);
  }

  const offeringsByTerm = Object.fromEntries(
    [PAST, CURRENT, SPRING, SUMMER, NEXT_WINTER].map((termKey) => [
      termKey,
      {
        total: specs.filter((spec) => spec.termKey === termKey).length,
        published: specs.filter((spec) => spec.termKey === termKey && spec.published).length,
        unpublished: specs.filter((spec) => spec.termKey === termKey && !spec.published).length,
      },
    ])
  );

  const slotsByTerm = {};

  for (const slot of slots) {
    slotsByTerm[slot.termKey] ??= { Lecture: 0, Tutorial: 0, Lab: 0, total: 0 };
    slotsByTerm[slot.termKey][slot.type] += 1;
    slotsByTerm[slot.termKey].total += 1;
  }

  const scheduling = {
    offerings: [...specs].sort((a, b) => a.key.localeCompare(b.key)),
    slots: [...slots].sort((a, b) => a.key.localeCompare(b.key)),
    templates,
    slotChange: {
      courseCode: "CSEN 503",
      studentId: "64-12350",
      current: alternatives.current,
      personalClash: alternatives.personalClash,
      cohortClashWithheld: alternatives.cohortClashWithheld,
      available: alternatives.available,
      fullSlot: alternatives.fullSlot,
    },
    conflicts,
    counts: {
      offerings: specs.length,
      slots: slots.length,
      templates: templates.length,
      offeringsByTerm,
      slotsByTerm,
    },
  };

  scheduling.compatibility = compatibilityMatrix(foundation, scheduling);
  return scheduling;
}

export function buildScheduling(foundation = buildFoundation()) {
  return expandSemester5(buildLegacyScheduling(foundation), foundation);
}
