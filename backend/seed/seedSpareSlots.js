/*
 * Adds SPARE lecture groups (with their own tutorials 1-4 and labs 1-4) to every
 * offering of the four seeded terms, so there are always free slots to pick when
 * you create a new schedule template.
 *
 * Tutorials and labs are numbered continuously across groups (group 1: 1-4, group 2: 5-8, ...);
 * English / German courses get the same numbering without a lecture group.
 * Every non-English/German course ends up with lecture groups 1..TARGET, where
 * TARGET = the highest group any course already has + SPARE (default 4). Groups
 * that already exist are left untouched; the new ones are placed in free periods
 * so no student cohort, room or tutorial pairing clashes with an existing slot.
 *
 * Run this AFTER seedSchedulesDb / seedExtrasDb (a rebuild of those seeds copies
 * the source terms, so spare groups would otherwise get ready-made templates).
 *
 *   node seed/seedSpareSlots.js                 # plan only
 *   node seed/seedSpareSlots.js --write         # add SPARE more groups (each run adds another batch)
 *   node seed/seedSpareSlots.js --write --spare=6
 *   node seed/seedSpareSlots.js --write --remove   # delete spare slots again (groups above the real ones)
 */
import "dotenv/config";
import mongoose from "mongoose";
import AcademicTerm from "../models/AcademicTerm.js";
import CourseOffering from "../models/CourseOffering.js";
import Slot from "../models/Slot.js";

const TARGET_DB = "scheduleDB_courses";
const WRITE = process.argv.includes("--write");
const SPARE = Number((process.argv.find((a) => a.startsWith("--spare=")) ?? "--spare=4").split("=")[1]);
const T = 4; // tutorials / labs per lecture group
const CAPACITY = { Lecture: 8, Tutorial: 2, Lab: 2 };
const DAYS = ["Saturday", "Sunday", "Monday", "Tuesday", "Wednesday", "Thursday"];
const PERIODS = [["08:15", "09:45"], ["10:00", "11:30"], ["11:45", "13:15"], ["13:45", "15:15"], ["15:45", "17:15"]];
const PREFIX = { Lecture: "H", Tutorial: "T", Lab: "LAB" };
const range = (n) => Array.from({ length: n }, (_, i) => i + 1);

const uri = process.env.MONGO_URI;
const dbName = (uri?.match(/^mongodb(?:\+srv)?:\/\/[^/?]+\/([^?]*)/i) ?? [])[1];
if (dbName !== TARGET_DB) throw new Error(`MONGO_URI points at "${dbName}", expected ${TARGET_DB}.`);

await mongoose.connect(uri);
try {
  // Every term that has slots (the seeded ones and any term made by duplicating offerings)
  const withSlots = await Slot.distinct("term");
  const terms = await AcademicTerm.find({ _id: { $in: withSlots } }).lean();
  if (!terms.length) throw new Error("No seeded terms found.");

  // Real groups = what the cohorts need; they are the same in every term, so measure them once from the
  // source Winter term's students-driven structure: the smallest per-course maximum is not used, the largest is.
  for (const term of terms) {
    const offerings = await CourseOffering.find({ term: term._id }).lean();
    const slots = await Slot.find({ term: term._id }).lean();
    const byOffering = new Map();
    for (const s of slots) (byOffering.get(String(s.offering)) ?? byOffering.set(String(s.offering), []).get(String(s.offering))).push(s);

    const groupOf = (s) => (s.type === "Lecture" ? s.groupNumber : s.lectureGroup ?? 0);
    const maxOf = (list) => Math.max(0, ...list.map(groupOf));
    const regular = offerings.filter((o) => (byOffering.get(String(o._id)) ?? []).some((s) => groupOf(s) > 0));
    if (!regular.length) continue;
    const label = `${term.season} ${term.academicYear}`;

    if (process.argv.includes("--remove")) {
      const real = Math.max(...regular.map((o) => maxOf(byOffering.get(String(o._id)))));
      console.log(`${label}: --remove keeps nothing above group ${real - SPARE}`);
      const keep = real - SPARE;
      if (WRITE && keep > 0) {
        const r = await Slot.deleteMany({
          term: term._id,
          $or: [{ type: "Lecture", groupNumber: { $gt: keep } }, { type: { $ne: "Lecture" }, lectureGroup: { $gt: keep } }],
        });
        console.log(`  removed ${r.deletedCount} slots`);
      }
      continue;
    }

    const target = Math.max(...regular.map((o) => maxOf(byOffering.get(String(o._id))))) + SPARE;

    // Occupied cells per student cohort (major|semester|lectureGroup|tutorial) and per room
    const occupied = new Map();
    const rooms = new Set();
    const occ = (k) => occupied.get(k) ?? occupied.set(k, new Set()).get(k);
    const mark = (o, s, cell) => {
      rooms.add(`${s.day}|${s.startTime}|${s.room}`);
      const sets = [];
      if (s.type === "Lecture") for (const t of range(T)) sets.push([s.groupNumber, t]);
      else if (s.lectureGroup != null) sets.push([s.lectureGroup, ((s.groupNumber - 1) % T) + 1]); // numbering continues across groups
      else sets.push([Math.ceil(s.groupNumber / T), ((s.groupNumber - 1) % T) + 1]); // English / German: numbered per group
      for (const e of o.eligibleGroups ?? []) for (const [g, t] of sets) occ(`${e.major}|${e.semester}|${g}|${t}`).add(cell(s));
    };
    const cellOf = (s) => `${DAYS.indexOf(s.day)}|${PERIODS.findIndex((p) => p[0] === s.startTime)}`;
    for (const o of offerings) for (const s of byOffering.get(String(o._id)) ?? []) mark(o, s, cellOf);

    const adds = [];
    const work = [];
    let rotate = 11;
    const roomFor = (day, start, type) => {
      for (let n = 1; ; n++) {
        const room = `${PREFIX[type]}${n}`;
        if (!rooms.has(`${day}|${start}|${room}`)) return room;
      }
    };

    for (const o of regular) {
      const list = byOffering.get(String(o._id));
      const have = maxOf(list);
      const special = !list.some((s) => s.type === "Lecture" || s.lectureGroup != null);
      if (special || have >= target) continue;
      // Meetings per week of each kind, copied from lecture group 1 / tutorial 1
      const meetings = {};
      for (const s of list) {
        const key = s.type === "Lecture" ? `Lecture|${s.groupNumber}` : `${s.type}|${s.lectureGroup}|${s.groupNumber}`;
        if (key === "Lecture|1" || key === `${s.type}|1|1`) meetings[s.type] = (meetings[s.type] ?? 0) + 1;
      }
      const items = [];
      for (let g = have + 1; g <= target; g++) {
        if (meetings.Lecture) items.push({ type: "Lecture", n: g, parent: undefined, count: meetings.Lecture, sets: range(T).map((t) => [g, t]) });
        for (const type of ["Tutorial", "Lab"]) {
          if (!meetings[type]) continue;
          for (const t of range(T)) items.push({ type, n: (g - 1) * T + t, parent: g, count: meetings[type], sets: [[g, t]] });
        }
      }
      for (const item of items) work.push({ o, item });
    }
    // English / German courses have no lecture group; their tutorials are numbered per group too
    // (group g, tutorial t = number (g-1)*T + t), so a template can use one tutorial number everywhere
    for (const o of offerings) {
      const list = byOffering.get(String(o._id)) ?? [];
      if (!list.length || list.some((s) => s.type === "Lecture" || s.lectureGroup != null)) continue;
      const haveGroups = Math.ceil(Math.max(...list.map((s) => s.groupNumber)) / T);
      const meetings = {};
      for (const s of list) if (s.groupNumber === 1) meetings[s.type] = (meetings[s.type] ?? 0) + 1;
      for (let g = haveGroups + 1; g <= target; g++) {
        for (const type of ["Tutorial", "Lab"]) {
          if (!meetings[type]) continue;
          for (const t of range(T)) {
            work.push({ o, item: { type, n: (g - 1) * T + t, parent: undefined, count: meetings[type], capacity: CAPACITY.Tutorial * (o.eligibleGroups?.length ?? 1), sets: [[g, t]] } });
          }
        }
      }
    }
    // A lecture is attended by all four tutorials of its group, so place every lecture first
    work.sort((a, b) => Number(b.item.type === "Lecture") - Number(a.item.type === "Lecture"));
    {
      for (const { o, item } of work) {
        const usedDays = new Set();
        for (let k = 0; k < item.count; k++) {
          let chosen = null;
          const total = DAYS.length * PERIODS.length;
          for (let probe = 0; probe < total && !chosen; probe++) {
            const idx = (rotate + probe * 7) % total;
            const day = idx % DAYS.length;
            const period = Math.floor(idx / DAYS.length);
            if (usedDays.has(day)) continue;
            const cell = `${day}|${period}`;
            const free = o.eligibleGroups.every((e) => item.sets.every(([g, t]) => !occ(`${e.major}|${e.semester}|${g}|${t}`).has(cell)));
            if (free) chosen = { day, period, cell };
          }
          if (!chosen) throw new Error(`${label}: no free period for offering ${o._id} ${item.type} ${item.n}`);
          rotate += 3;
          usedDays.add(chosen.day);
          for (const e of o.eligibleGroups) for (const [g, t] of item.sets) occ(`${e.major}|${e.semester}|${g}|${t}`).add(chosen.cell);
          const [start, end] = PERIODS[chosen.period];
          const room = roomFor(DAYS[chosen.day], start, item.type);
          rooms.add(`${DAYS[chosen.day]}|${start}|${room}`);
          adds.push({
            offering: o._id, course: o.course, term: term._id,
            type: item.type, groupNumber: item.n, ...(item.parent ? { lectureGroup: item.parent } : {}),
            day: DAYS[chosen.day], startTime: start, endTime: end, room,
            maxCapacity: item.capacity ?? CAPACITY[item.type], assignedCount: 0,
          });
        }
      }
    }

    console.log(`${label}: groups up to ${target}; +${adds.length} slots on ${new Set(adds.map((a) => String(a.offering))).size} offerings`);
    if (WRITE) {
      if (adds.length) await Slot.insertMany(adds);
    }
  }
  if (!WRITE) console.log("Plan only; re-run with --write.");
} finally {
  await mongoose.disconnect();
}
