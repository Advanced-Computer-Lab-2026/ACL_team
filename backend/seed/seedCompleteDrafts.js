/*
 * Makes every advising "Draft" schedule a real, complete draft -- the way an
 * advisor leaves it after Build Schedule (Requirements 63, 70, 75-79):
 *   - the student's offered mandatory courses are selected (mandatorySelectedAt set)
 *   - the other eligible courses of the student's semester are added within the
 *     credit-hour allowance (an existing course list is kept as it is)
 *   - every course has all the groups it needs (lecture / tutorial / lab) with no
 *     timetable clash and a free seat in each
 * Seats are moved in Slot.assignedCount (old draft slots released, new ones taken).
 * Afterwards each draft is checked with the same validation the Build Schedule page uses.
 *
 *   node seed/seedCompleteDrafts.js            # plan only
 *   node seed/seedCompleteDrafts.js --write
 */
import "dotenv/config";
import mongoose from "mongoose";
import Course from "../models/Course.js";
import User from "../models/User.js";
import AcademicRecord from "../models/AcademicRecord.js";
import CourseOffering from "../models/CourseOffering.js";
import Slot from "../models/Slot.js";
import StudentSchedule from "../models/StudentSchedule.js";
import { validateDraft } from "../services/draftScheduleService.js";

const TARGET_DB = "scheduleDB_courses";
const WRITE = process.argv.includes("--write");
const id = (x) => String(x._id ?? x);
const overlaps = (a, b) => a.day === b.day && a.startTime < b.endTime && b.startTime < a.endTime;
const allowanceFor = (s) => {
  const std = s.currentSemester <= 4 ? 34 : s.currentSemester <= 6 ? 30 : s.currentSemester === 7 ? 28 : 24;
  return s.gpa >= 3.7 ? Math.ceil(std * 0.75) : std;
};

const uri = process.env.MONGO_URI;
const dbName = (uri?.match(/^mongodb(?:\+srv)?:\/\/[^/?]+\/([^?]*)/i) ?? [])[1];
if (dbName !== TARGET_DB) throw new Error(`MONGO_URI points at "${dbName}", expected ${TARGET_DB}.`);
await mongoose.connect(uri);

try {
  const drafts = await StudentSchedule.find({ status: "Draft", studentType: "advising" });
  const coordinator = await User.findOne({ role: "coordinator" }).lean();
  const courses = await Course.find({}).lean();
  const byId = new Map(courses.map((c) => [id(c), c]));
  const byCode = new Map(courses.map((c) => [c.code, c]));
  const results = [];

  for (const [idx, sch] of drafts.entries()) {
    const student = await User.findById(sch.student).lean();
    const slotsOfTerm = await Slot.find({ term: sch.term }).lean();
    const published = new Set(
      (await CourseOffering.find({ term: sch.term, published: true }).select("course").lean()).map((o) => id(o.course))
    );
    const slotById = new Map(slotsOfTerm.map((s) => [id(s), s]));
    const slotsByCourse = new Map();
    for (const s of slotsOfTerm) (slotsByCourse.get(id(s.course)) ?? slotsByCourse.set(id(s.course), []).get(id(s.course))).push(s);

    // Release the seats the draft holds now
    const release = (sch.slots ?? []).map(id).filter((x) => slotById.has(x));
    const seats = new Map();
    for (const sid of release) slotById.get(sid).assignedCount -= 1;
    // The Build Schedule validation reports a group as full when assignedCount reaches its capacity (the
    // student's own seat included), so a draft only takes groups that keep a seat free after it joins
    const hasSeat = (s) => s.assignedCount + 1 < s.maxCapacity;

    const recs = await AcademicRecord.find({ student: student._id }).select("courseCode status").lean();
    const passed = new Set(recs.filter((r) => r.status === "passed").map((r) => r.courseCode));
    const failedCodes = [...new Set(recs.filter((r) => ["failed", "unattended"].includes(r.status) && !passed.has(r.courseCode)).map((r) => r.courseCode))];
    const mandatory = failedCodes.map((c) => byCode.get(c)).filter((c) => c && published.has(id(c)));

    // Course list: keep what is there, make sure the offered mandatory courses are in it
    // A course with no published offering in the draft's term cannot be scheduled, so it is dropped
    let list = (sch.courses ?? []).map((c) => byId.get(id(c))).filter((c) => c && published.has(id(c)));
    const keepList = list.length > 0;
    for (const m of mandatory) if (!list.some((c) => id(c) === id(m))) list.push(m);
    if (!keepList) {
      const allowance = allowanceFor(student);
      let hours = list.reduce((n, c) => n + c.creditHours, 0);
      const others = courses
        .filter((c) => c.curriculum?.some((e) => e.major === student.major && e.semester === student.currentSemester))
        .filter((c) => published.has(id(c)) && !passed.has(c.code) && !failedCodes.includes(c.code))
        .filter((c) => (c.prerequisites ?? []).every((p) => passed.has(p)))
        .sort((a, b) => a.code.localeCompare(b.code));
      for (const c of others) if (hours + c.creditHours <= allowance) { list.push(c); hours += c.creditHours; }
    }

    // Place a full set of groups for every course, most constrained first
    const rotateBy = (arr, k) => arr.map((_, i) => arr[(i + k) % arr.length]);
    const chosen = [];
    const placed = new Map();
    const unplaced = [];
    const order = [...list].sort((a, b) => Number(a.lectureHours > 0) - Number(b.lectureHours > 0));
    for (const course of order) {
      const all = slotsByCourse.get(id(course)) ?? [];
      const types = ["Lecture", "Tutorial", "Lab"].filter((t) => Number(course[`${t.toLowerCase()}Hours`] ?? 0) > 0);
      const options = types.map((t) => {
        const key = (s) => `${t === "Lecture" ? "" : s.lectureGroup ?? ""}|${s.groupNumber}`;
        const keys = [...new Set(all.filter((s) => s.type === t).map(key))].sort((a, b) => {
          const [ga, na] = a.split("|").map(Number); const [gb, nb] = b.split("|").map(Number);
          return ga - gb || na - nb;
        });
        return keys.map((k) => all.filter((s) => s.type === t && key(s) === k));
      });
      const attempt = (i, picked) => {
        if (i === options.length) return picked;
        for (const grp of rotateBy(options[i], idx)) {
          if (!grp.every(hasSeat)) continue;
          const others = [...chosen, ...picked.flat()];
          if (grp.some((a) => others.some((b) => overlaps(a, b)))) continue;
          const r = attempt(i + 1, [...picked, grp]);
          if (r) return r;
        }
        return null;
      };
      const pick = options.some((o) => !o.length) ? null : attempt(0, []);
      if (!pick) { unplaced.push(course.code); continue; }
      chosen.push(...pick.flat());
      placed.set(id(course), pick.flat());
    }
    if (unplaced.length) { results.push([student.studentId, `COULD NOT PLACE ${unplaced.join(",")}`]); continue; }

    const newSlots = chosen.map(id);
    results.push([student.studentId, `${list.length} courses, ${newSlots.length} slots${keepList ? "" : " (courses added)"}`]);
    if (!WRITE) continue;

    // Move seats in the database, then save the draft
    await Slot.bulkWrite([
      ...(sch.slots ?? []).map((s) => ({ updateOne: { filter: { _id: s, assignedCount: { $gt: 0 } }, update: { $inc: { assignedCount: -1 } } } })),
      ...newSlots.map((s) => ({ updateOne: { filter: { _id: s }, update: { $inc: { assignedCount: 1 } } } })),
    ]);
    for (const [sid, s] of slotById) s.assignedCount = s.assignedCount; // in-memory counts already reflect the move
    for (const s of chosen) s.assignedCount += 1;
    sch.courses = list.map((c) => c._id);
    sch.slots = newSlots;
    sch.mandatoryCourses = mandatory.map((c) => c._id);
    sch.mandatorySelectedAt = sch.mandatorySelectedAt ?? new Date();
    sch.blockingStep = "Advisor to complete and validate the draft";
    await sch.save();
  }
  console.table(results.map(([student, note]) => ({ student, note })));

  if (WRITE) {
    let bad = 0;
    for (const sch of await StudentSchedule.find({ status: "Draft", studentType: "advising" })) {
      const v = await validateDraft({ viewer: coordinator, studentId: String(sch.student), termId: String(sch.term) });
      if (!v.ready) { bad += 1; console.log("NOT READY", String(sch.student), v.issues.map((i) => i.type + ": " + i.message)); }
    }
    console.log(bad ? `${bad} draft(s) still have issues` : "Every draft passes the Build Schedule validation.");
  } else console.log("Plan only; re-run with --write.");
} finally {
  await mongoose.disconnect();
}
