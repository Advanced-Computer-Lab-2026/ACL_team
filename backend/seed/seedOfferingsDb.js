/*
 * Seeds two SOURCE terms in scheduleDB_courses -- Winter 2025/2026 and Spring
 * 2025/2026 -- holding a complete offering for every course in its correct
 * season (odd semesters = Winter, even = Spring, per the course's
 * offeringSeason), with the right number of lecture / tutorial / lab
 * meetings. Use "Duplicate course offerings" in the admin UI to copy a source
 * term into the real target term.
 *
 * Group structure (sized from the students in each semester):
 *   - lecture groups: ceil(students in the semester / 4), numbered 1..G
 *   - every lecture group has 4 tutorials (and 4 labs) and the numbering CONTINUES across
 *     groups: group 1 has tutorials 1-4, group 2 has 5-8, group 3 has 9-12 ...
 *   - each group meets ceil(hours / 2) times a week (2 hours = 1 meeting)
 *   - capacities are small so a group fills quickly: lecture 8, tutorial / lab 2
 *   - English / German courses have no lecture group; their tutorials are numbered the same way
 *     (1..4 x number of groups) so every template tutorial has a matching one
 * The timetable is generated so it has no student, room or instructor clash.
 *
 *   node seed/seedOfferingsDb.js            # plan only
 *   node seed/seedOfferingsDb.js --write    # create (refuses if terms exist)
 *   node seed/seedOfferingsDb.js --write --reset   # rebuild the two terms
 */
import "dotenv/config";
import mongoose from "mongoose";
import Course from "../models/Course.js";
import AcademicTerm from "../models/AcademicTerm.js";
import CourseOffering from "../models/CourseOffering.js";
import Slot from "../models/Slot.js";
import User from "../models/User.js";

const TARGET_DB = "scheduleDB_courses";
const WRITE = process.argv.includes("--write");
const RESET = process.argv.includes("--reset");

const TERMS = {
  Winter: {
    academicYear: "2025/2026", season: "Winter",
    termStart: "2025-09-01", termEnd: "2026-01-31",
    teachingStart: "2025-09-20", teachingEnd: "2026-01-10",
    advisingDeadline: "2025-09-10", swapDeadline: "2025-09-15",
  },
  Spring: {
    academicYear: "2025/2026", season: "Spring",
    termStart: "2026-02-01", termEnd: "2026-06-30",
    teachingStart: "2026-02-21", teachingEnd: "2026-06-05",
    advisingDeadline: "2026-02-10", swapDeadline: "2026-02-15",
  },
};

const DAYS = ["Saturday", "Sunday", "Monday", "Tuesday", "Wednesday", "Thursday"];
const PERIODS = [
  ["08:15", "09:45"], ["10:00", "11:30"], ["11:45", "13:15"], ["13:45", "15:15"], ["15:45", "17:15"],
];
const STUDENTS_PER_GROUP = 4; // target students in one lecture group
const TUTORIALS_PER_GROUP = 4; // tutorials (and labs) 1..4 inside every lecture group
const LECTURE_CAPACITY = 8;
const TUTORIAL_CAPACITY = 2;
const CAPACITY = { Lecture: LECTURE_CAPACITY, Tutorial: TUTORIAL_CAPACITY, Lab: TUTORIAL_CAPACITY };
const SPECIAL = ["DE", "AS", "SM", "CPS", "RPW"];
const isSpecial = (code) => SPECIAL.some((p) => code.startsWith(p));
const meetings = (hours) => Math.ceil(Number(hours || 0) / 2);

const FIRST = ["Ahmed", "Mona", "Tarek", "Heba", "Khaled", "Rania", "Samir", "Dalia", "Hossam", "Noha", "Walid", "Salwa", "Adel", "Mervat", "Yasser", "Amal", "Ehab", "Suzan", "Gamal", "Naglaa"];
const LAST = ["Fahmy", "Elsayed", "Mahfouz", "Abdelrahman", "Shalaby", "Hosny", "Khalil", "Ramadan", "Taher", "Zaghloul", "Mansour", "Nassar", "Saleh", "Habib", "Wahba"];
let instructorCounter = 0;
function nextInstructors(n) {
  return Array.from({ length: n }, () => {
    const i = instructorCounter++;
    return `Dr. ${FIRST[i % FIRST.length]} ${LAST[Math.floor(i / FIRST.length) % LAST.length]}${i >= FIRST.length * LAST.length ? ` ${i}` : ""}`;
  });
}

/* ---- Build the timetable for one season ---------------------------------- */
function buildSeason(courses, groupsForSemester) {
  const occupied = new Map(); // `${major}|${sem}|${group}|${tutorial}` -> Set(cell)
  const roomsUsed = new Map(); // `${cell}|${kind}` -> count
  const plans = [];
  const work = []; // every item of every course, placed lectures first
  let rotate = 0;

  const occ = (key) => occupied.get(key) ?? occupied.set(key, new Set()).get(key);

  for (const course of courses) {
    const pairs = course.curriculum; // [{major, semester}]
    const special = isSpecial(course.code);
    const lectureM = special ? 0 : meetings(course.lectureHours);
    const tutM = meetings(course.tutorialHours);
    const labM = meetings(course.labHours);
    // One lecture-group count per course, so every semester it serves can use group g
    const G = Math.max(...pairs.map((p) => groupsForSemester(p.semester)));
    const T = TUTORIALS_PER_GROUP;
    const range = (n) => Array.from({ length: n }, (_, i) => i + 1);
    const slots = [];

    // Each item is attended by the student sets (lecture group, tutorial) listed in `sets`
    const items = [];
    if (lectureM > 0) {
      for (const g of range(G)) {
        items.push({ type: "Lecture", n: g, parent: undefined, count: lectureM, capacity: LECTURE_CAPACITY, sets: range(T).map((t) => [g, t]) });
      }
    }
    for (const [type, count] of [["Tutorial", tutM], ["Lab", labM]]) {
      if (count === 0) continue;
      if (special) {
        // No lecture group, but numbered like everyone else's tutorials: lecture group g, tutorial t is
        // number (g-1)*T + t, so a template (which uses one tutorial number for all its courses) can use it
        for (const g of range(G)) {
          for (const t of range(T)) {
            items.push({ type, n: (g - 1) * T + t, parent: undefined, count, capacity: TUTORIAL_CAPACITY * pairs.length, sets: [[g, t]] });
          }
        }
      } else {
        for (const g of range(G)) {
          for (const t of range(T)) {
            items.push({ type, n: (g - 1) * T + t, parent: g, count, capacity: TUTORIAL_CAPACITY, sets: [[g, t]] });
          }
        }
      }
    }

    plans.push({ course, slots });
    for (const item of items) work.push({ course, pairs, slots, item });
  }

  // A lecture is attended by every tutorial section of its group, so lectures go first
  work.sort((a, b) => Number(b.item.type === "Lecture") - Number(a.item.type === "Lecture"));

  for (const { course, pairs, slots, item } of work) {
    {
      const usedDays = new Set();
      for (let k = 0; k < item.count; k++) {
        let chosen = null;
        for (let probe = 0; probe < DAYS.length * PERIODS.length && !chosen; probe++) {
          const idx = (rotate + probe * 7) % (DAYS.length * PERIODS.length);
          const day = idx % DAYS.length;
          const period = Math.floor(idx / DAYS.length);
          if (usedDays.has(day)) continue;
          const cell = `${day}|${period}`;
          const free = pairs.every((p) =>
            item.sets.every(([g, t]) => !occ(`${p.major}|${p.semester}|${g}|${t}`).has(cell)));
          if (free) chosen = { day, period, cell };
        }
        if (!chosen) throw new Error(`No free period for ${course.code} ${item.type} ${item.n}`);
        rotate += 3;
        usedDays.add(chosen.day);
        for (const p of pairs) for (const [g, t] of item.sets) occ(`${p.major}|${p.semester}|${g}|${t}`).add(chosen.cell);

        const rk = `${chosen.cell}|${item.type}`;
        const roomNo = (roomsUsed.get(rk) ?? 0) + 1;
        roomsUsed.set(rk, roomNo);
        const prefix = { Lecture: "H", Tutorial: "T", Lab: "LAB" }[item.type];

        slots.push({
          type: item.type,
          groupNumber: item.n,
          ...(item.parent ? { lectureGroup: item.parent } : {}),
          day: DAYS[chosen.day],
          startTime: PERIODS[chosen.period][0],
          endTime: PERIODS[chosen.period][1],
          room: `${prefix}${roomNo}`,
          maxCapacity: item.capacity,
          assignedCount: 0,
        });
      }
    }
  }
  return plans;
}

/* ---- Main ---------------------------------------------------------------- */
const uri = process.env.MONGO_URI;
const dbName = (uri?.match(/^mongodb(?:\+srv)?:\/\/[^/?]+\/([^?]*)/i) ?? [])[1];
if (dbName !== TARGET_DB) throw new Error(`MONGO_URI points at "${dbName}", expected ${TARGET_DB}.`);

await mongoose.connect(uri);
try {
  const courses = await Course.find({ active: true }).sort({ code: 1 }).lean();
  if (!courses.length) throw new Error("No courses found; run seedCoursesDb.js first.");

  // Official courses are taught in Winter when every curriculum semester is odd and in Spring when every
  // one is even (the rule the offering controller enforces). Another seed may have set every course to
  // both seasons, so restore that rule; electives keep Winter + Spring.
  const fixes = [];
  for (const c of courses) {
    if (c.courseType === "elective" || !c.curriculum?.length) continue;
    const seasons = new Set(c.curriculum.map((e) => (e.semester % 2 === 1 ? "Winter" : "Spring")));
    const right = ["Winter", "Spring"].filter((x) => seasons.has(x));
    if (JSON.stringify(right) !== JSON.stringify(c.offeringSeason ?? [])) {
      fixes.push({ _id: c._id, code: c.code, from: c.offeringSeason, to: right });
      c.offeringSeason = right;
    }
  }
  if (fixes.length) console.log(`offering seasons corrected on ${fixes.length} course(s), e.g. ${fixes[0].code}: ${JSON.stringify(fixes[0].from)} -> ${JSON.stringify(fixes[0].to)}`);
  if (WRITE && fixes.length) {
    await Course.bulkWrite(fixes.map((f) => ({ updateOne: { filter: { _id: f._id }, update: { $set: { offeringSeason: f.to } } } })));
  }

  const bySeason = { Winter: [], Spring: [] };
  for (const c of courses) {
    if (!c.curriculum?.length) continue; // a course with no semester placement cannot be offered to a group
    const seasons = c.offeringSeason ?? [];
    // Winter runs the odd semesters and Spring the even ones, so an offering is eligible only for
    // the curriculum entries of the matching parity (an elective placed in semester 9 is Winter only)
    for (const s of ["Winter", "Spring"]) {
      const parity = s === "Winter" ? 1 : 0;
      const entries = c.curriculum.filter((e) => e.semester % 2 === parity);
      if (seasons.includes(s) && entries.length) bySeason[s].push({ ...c, curriculum: entries });
    }
    if (!seasons.some((s) => s === "Winter" || s === "Spring")) throw new Error(`${c.code} has no Winter/Spring season`);
  }
  // Order by semester so early semesters get the first pick of periods.
  for (const s of Object.keys(bySeason)) {
    bySeason[s].sort((a, b) => a.recommendedSemester - b.recommendedSemester || a.code.localeCompare(b.code));
  }

  // Lecture groups per semester come from the students currently in that semester
  const students = await User.find({ role: "student" }).select("currentSemester").lean();
  const perSemester = new Map();
  for (const st of students) perSemester.set(st.currentSemester, (perSemester.get(st.currentSemester) ?? 0) + 1);
  const groupsForSemester = (sem) => Math.max(1, Math.ceil((perSemester.get(sem) ?? 0) / STUDENTS_PER_GROUP));
  console.log("lecture groups per semester:", Object.fromEntries([...Array(10)].map((_, i) => [i + 1, `${perSemester.get(i + 1) ?? 0} students -> ${groupsForSemester(i + 1)}`])));

  const built = Object.fromEntries(Object.keys(bySeason).map((s) => [s, buildSeason(bySeason[s], groupsForSemester)]));
  for (const [season, plans] of Object.entries(built)) {
    const rows = plans.reduce((n, p) => n + p.slots.length, 0);
    console.log(`${season} 2025/2026: ${plans.length} offerings, ${rows} slots`);
  }

  if (!WRITE) {
    console.log("Plan only; re-run with --write.");
  } else {
    // Tutorials restart at 1 in every lecture group, so the lecture group is part of the unique index
    await Slot.syncIndexes();

    const existing = await AcademicTerm.find({ academicYear: "2025/2026", season: { $in: ["Winter", "Spring"] } });
    if (existing.length) {
      if (!RESET) throw new Error("Source terms already exist; pass --reset to replace them.");
      const ids = existing.map((t) => t._id);
      await Slot.deleteMany({ term: { $in: ids } });
      await CourseOffering.deleteMany({ term: { $in: ids } });
    }

    for (const season of ["Winter", "Spring"]) {
      // Keep an existing term document (same id) and rebuild only its offerings and slots
      const term = existing.find((t) => t.season === season) ?? (await AcademicTerm.create(TERMS[season]));
      term.validateDateLogic();
      const offerings = await CourseOffering.insertMany(
        built[season].map(({ course }) => ({
          course: course._id,
          term: term._id,
          instructors: nextInstructors(2),
          eligibleGroups: course.curriculum.map(({ major, semester }) => ({ major, semester })),
          published: true,
        }))
      );
      await Slot.insertMany(
        built[season].flatMap(({ slots }, i) =>
          slots.map((s) => ({ ...s, offering: offerings[i]._id, course: offerings[i].course, term: term._id }))
        )
      );
      console.log(`Created ${season} 2025/2026 with ${offerings.length} offerings.`);
    }
  }
} finally {
  await mongoose.disconnect();
}
