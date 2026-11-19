/*
 * Adds, to scheduleDB_courses:
 *   - Winter 2026/2027 and Spring 2026/2027 (offerings + slots copied from the
 *     2025/2026 source terms, published) so schedules have a live term
 *   - standard schedule templates for every major/semester cohort: one per
 *       lecture group, with a template for each of its tutorials 1-4 (numbers
 *       restart in every lecture group; all published except one draft)
 *   - NO normal-student schedules (assignment is being reworked; run with
 *       ASSIGN_NORMALS=1 to assign some students again)
 *   - advising-student schedules in several states: none (Not Started),
 *     Draft, Ready for Student Review, Processed (and one reopened)
 *   - seat counts (assignedCount) for every slot those schedules hold
 *
 *   node seed/seedSchedulesDb.js            # plan + validation only
 *   node seed/seedSchedulesDb.js --write    # create
 *   node seed/seedSchedulesDb.js --write --reset   # rebuild the 2026/2027 terms
 */
import "dotenv/config";
import mongoose from "mongoose";
import User from "../models/User.js";
import Course from "../models/Course.js";
import AcademicTerm from "../models/AcademicTerm.js";
import AcademicRecord from "../models/AcademicRecord.js";
import CourseOffering from "../models/CourseOffering.js";
import Slot from "../models/Slot.js";
import ScheduleTemplate from "../models/ScheduleTemplate.js";
import StudentSchedule from "../models/StudentSchedule.js";
import ScheduleActivity from "../models/ScheduleActivity.js";
import ScheduleHistory from "../models/ScheduleHistory.js";

const TARGET_DB = "scheduleDB_courses";
const WRITE = process.argv.includes("--write");
const RESET = process.argv.includes("--reset");

const TERM_DEFS = {
  Winter: {
    academicYear: "2026/2027", season: "Winter",
    termStart: "2026-09-01", termEnd: "2027-02-10",
    teachingStart: "2026-12-05", teachingEnd: "2027-01-20",
    advisingDeadline: "2026-12-20", swapDeadline: "2026-12-01",
  },
  Spring: {
    academicYear: "2026/2027", season: "Spring",
    termStart: "2027-02-15", termEnd: "2027-07-15",
    teachingStart: "2027-03-01", teachingEnd: "2027-06-20",
    advisingDeadline: "2027-03-01", swapDeadline: "2027-02-25",
  },
};
const SOURCE_YEAR = "2025/2026";
const TUTORIALS_PER_GROUP = 4;
const ASSIGN_NORMALS = process.env.ASSIGN_NORMALS === "1";
const ROSTER_ID = /^64-(20|30)\d{3}$/;

// Desired advising state per student id (degraded to Draft if infeasible).
const NOT_STARTED = new Set(["64-20003", "64-20004", "64-20009", "64-20010", "64-20013", "64-20019", "64-20028", "64-20035", "64-20036", "64-20037", "64-20038"]);
const DRAFT_EMPTY = new Set(["64-20001", "64-20005"]); // mandatory chosen, no slots yet
const DRAFT_PARTIAL = new Set(["64-20008", "64-20012", "64-20015", "64-20018", "64-20022", "64-20023", "64-20033"]);
const READY = new Set(["64-20002", "64-20007", "64-20011", "64-20016", "64-20020", "64-20025", "64-20029", "64-20031", "64-20034"]);
const REOPENED = new Set(["64-20030"]); // processed v1, reopened -> Draft v2
const PROCESSED_V2 = new Set(["64-20024"]); // processed, reopened, processed again
// everyone else (06, 14, 17, 21, 26, 27, 32) -> Processed

const overlaps = (a, b) => a.day === b.day && a.startTime < b.endTime && b.startTime < a.endTime;
const allowanceFor = (s) => {
  const std = s.currentSemester <= 4 ? 34 : s.currentSemester <= 6 ? 30 : s.currentSemester === 7 ? 28 : 24;
  return s.gpa >= 3.7 ? Math.ceil(std * 0.75) : std;
};
const id = (x) => String(x._id ?? x);

/* ------------------------------------------------------------------ */
const uri = process.env.MONGO_URI;
const dbName = (uri?.match(/^mongodb(?:\+srv)?:\/\/[^/?]+\/([^?]*)/i) ?? [])[1];
if (dbName !== TARGET_DB) throw new Error(`MONGO_URI points at "${dbName}", expected ${TARGET_DB}.`);
await mongoose.connect(uri);

try {
  const sourceTerms = await AcademicTerm.find({ academicYear: SOURCE_YEAR });
  if (sourceTerms.length !== 2) throw new Error("Source terms (2025/2026) missing; run seedOfferingsDb.js first.");
  const students = await User.find({ role: "student" }).sort({ studentId: 1 }).lean();
  if (!students.length) throw new Error("No students; run seedStudentsDb.js first.");
  const staff = await User.find({ role: { $in: ["advisor", "coordinator"] } }).lean();
  const coordinator = staff.find((u) => u.role === "coordinator");
  const advisorById = new Map(staff.filter((u) => u.role === "advisor").map((u) => [id(u), u]));
  const courses = await Course.find({}).lean();
  const courseById = new Map(courses.map((c) => [id(c), c]));
  const courseByCode = new Map(courses.map((c) => [c.code, c]));

  const existing = await AcademicTerm.find({ academicYear: TERM_DEFS.Winter.academicYear, season: { $in: ["Winter", "Spring"] } });
  if (existing.length && WRITE && !RESET) throw new Error("2026/2027 terms exist; pass --reset to rebuild.");

  /* ---- Build in-memory terms, offerings and slots (ids pre-generated) --- */
  const terms = {};
  for (const season of ["Winter", "Spring"]) {
    // An existing 2026/2027 term keeps its id (other documents point at it); only its contents are rebuilt
    const term = new AcademicTerm({ ...TERM_DEFS[season], ...(existing.find((t) => t.season === season) ? { _id: existing.find((t) => t.season === season)._id } : {}) });
    term.validateDateLogic();
    const src = sourceTerms.find((t) => t.season === season);
    const srcOfferings = await CourseOffering.find({ term: src._id }).lean();
    const srcSlots = await Slot.find({ term: src._id }).lean();
    const offerings = srcOfferings.map((o) => ({
      _id: new mongoose.Types.ObjectId(), course: o.course, term: term._id,
      instructors: o.instructors, eligibleGroups: o.eligibleGroups, published: true, _src: id(o),
    }));
    const newId = new Map(offerings.map((o) => [o._src, o._id]));
    const slots = srcSlots.map((s) => ({
      _id: new mongoose.Types.ObjectId(), offering: newId.get(id(s.offering)), course: s.course, term: term._id,
      type: s.type, groupNumber: s.groupNumber, ...(s.lectureGroup ? { lectureGroup: s.lectureGroup } : {}),
      day: s.day, startTime: s.startTime, endTime: s.endTime, room: s.room, maxCapacity: s.maxCapacity, assignedCount: 0,
    }));
    const byCourse = new Map(); // courseId -> slots
    for (const s of slots) (byCourse.get(id(s.course)) ?? byCourse.set(id(s.course), []).get(id(s.course))).push(s);
    terms[season] = { term, offerings: offerings.map(({ _src, ...o }) => o), slots, byCourse, templates: [] };
  }
  const slotMap = new Map(Object.values(terms).flatMap((t) => t.slots.map((s) => [id(s), s])));
  const count = new Map(); // slotId -> seats taken
  const take = (slotIds) => slotIds.forEach((sid) => count.set(sid, (count.get(sid) ?? 0) + 1));
  const hasSeat = (s) => (count.get(id(s)) ?? 0) < s.maxCapacity;

  /* ---- Templates -------------------------------------------------------
   * One per (lecture group g, tutorial t): the lectures of group g, the
   * tutorials and labs numbered t inside group g, and tutorial t of the
   * English / German courses (which have no lecture group).               */
  for (const season of ["Winter", "Spring"]) {
    const T = terms[season];
    const cohorts = new Set(T.offerings.flatMap((o) => o.eligibleGroups.map((g) => `${g.major}|${g.semester}`)));
    for (const key of [...cohorts].sort()) {
      const [major, sem] = key.split("|");
      const semester = Number(sem);
      const cohortCourses = T.offerings.filter((o) => o.eligibleGroups.some((g) => g.major === major && g.semester === semester));
      // Lecture groups every course of the cohort can offer
      // English / German courses have no lecture group (open to everyone), so they do not limit the groups
      const maxGroup = (o) => {
        const sl = T.byCourse.get(id(o.course)) ?? [];
        if (!sl.some((x) => x.type === "Lecture" || x.lectureGroup != null)) return Infinity;
        return Math.max(0, ...sl.map((x) => (x.type === "Lecture" ? x.groupNumber : x.lectureGroup ?? 0)));
      };
      const groups = Math.min(...cohortCourses.map(maxGroup));
      for (let g = 1; g <= groups; g++) {
        for (let t = 1; t <= TUTORIALS_PER_GROUP; t++) {
          const slots = cohortCourses.flatMap((o) =>
            (T.byCourse.get(id(o.course)) ?? []).filter((s) =>
              (s.type === "Lecture" && s.groupNumber === g) ||
              (s.type !== "Lecture" && (s.lectureGroup != null ? s.lectureGroup === g && s.groupNumber === (g - 1) * TUTORIALS_PER_GROUP + t : s.groupNumber === (g - 1) * TUTORIALS_PER_GROUP + t))));
          T.templates.push({
            _id: new mongoose.Types.ObjectId(), term: T.term._id, major, semester, groupNumber: g, tutorialNumber: (g - 1) * TUTORIALS_PER_GROUP + t,
            slots: slots.map((s) => s._id),
            published: !(season === "Winter" && major === "CS" && semester === 1 && g === 1 && t === 4), // one draft template
          });
        }
      }
    }
  }
  const templateSlots = (tpl) => tpl.slots.map((sid) => slotMap.get(id(sid)));

  /* ---- Normal students -------------------------------------------------- */
  const schedules = [];
  const normals = ASSIGN_NORMALS ? students.filter((s) => s.studentType === "normal" && ROSTER_ID.test(s.studentId ?? "")) : [];
  const cohortsN = new Map();
  for (const s of normals) (cohortsN.get(`${s.major}|${s.currentSemester}`) ?? cohortsN.set(`${s.major}|${s.currentSemester}`, []).get(`${s.major}|${s.currentSemester}`)).push(s);
  let normalAssigned = 0;
  for (const [key, list] of cohortsN) {
    const [major, sem] = key.split("|");
    const season = Number(sem) % 2 === 1 ? "Winter" : "Spring";
    const T = terms[season];
    const templates = T.templates.filter((t) => t.major === major && t.semester === Number(sem) && t.published);
    if (!templates.length) continue;
    let turn = 0;
    list.forEach((student, i) => {
      if (!student.active || i % 2 !== 0) return; // only some students are assigned
      const tpl = templates[turn++ % templates.length];
      const slots = templateSlots(tpl);
      if (!slots.every(hasSeat)) return;
      take(slots.map(id));
      schedules.push({
        student: student._id, term: T.term._id, studentType: "normal", template: tpl._id,
        courses: [...new Set(slots.map((s) => id(s.course)))].map((c) => courseById.get(c)._id),
        slots: slots.map((s) => s._id), status: "Schedule Assigned",
        processedAt: new Date(), processedBy: coordinator._id, autoAssigned: false,
      });
      normalAssigned += 1;
    });
  }

  /* ---- Advising students ------------------------------------------------ */
  const recordsAll = await AcademicRecord.find({}).select("student courseCode status").lean();
  const recordsBy = new Map();
  for (const r of recordsAll) (recordsBy.get(id(r.student)) ?? recordsBy.set(id(r.student), []).get(id(r.student))).push(r);

  const activities = [];
  const report = [];
  const advising = students.filter((s) => s.studentType === "advising" && ROSTER_ID.test(s.studentId ?? ""));

  function solveCourse(T, course, chosen, offset) {
    const all = T.byCourse.get(id(course)) ?? [];
    const types = ["Lecture", "Tutorial", "Lab"].filter((t) => Number(course[`${t.toLowerCase()}Hours`] ?? 0) > 0);
    const groups = (type) => {
      // a section is (lecture group, number): tutorial 1 of lecture group 2 is not tutorial 1 of lecture group 1
      const keyOf = (s) => `${type === "Lecture" ? "" : s.lectureGroup ?? ""}|${s.groupNumber}`;
      const keys = [...new Set(all.filter((s) => s.type === type).map(keyOf))].sort((a, b) => {
        const [ga, na] = a.split("|").map(Number); const [gb, nb] = b.split("|").map(Number);
        return ga - gb || na - nb;
      });
      return keys.map((k) => all.filter((s) => s.type === type && keyOf(s) === k));
    };
    // special (English/German) have lectureHours 0 but tutorial hours: handled by hours check above
    const options = types.map((t) => groups(t));
    if (options.some((o) => o.length === 0)) return null;
    const rot = (arr) => arr.map((_, i) => arr[(i + offset) % arr.length]);
    const tryPick = (i, picked) => {
      if (i === options.length) return picked;
      for (const grp of rot(options[i])) {
        const slots = grp;
        if (!slots.every(hasSeat)) continue;
        const others = [...chosen, ...picked.flat()];
        if (slots.some((a) => others.some((b) => overlaps(a, b)))) continue;
        const r = tryPick(i + 1, [...picked, slots]);
        if (r) return r;
      }
      return null;
    };
    return tryPick(0, []);
  }

  advising.forEach((student, idx) => {
    const sid = student.studentId;
    const T = terms[student.currentSemester % 2 === 1 ? "Winter" : "Spring"];
    if (NOT_STARTED.has(sid)) { report.push([sid, "Not Started", "no schedule"]); return; }

    const recs = recordsBy.get(id(student)) ?? [];
    const passed = new Set(recs.filter((r) => r.status === "passed").map((r) => r.courseCode));
    const mandatoryCodes = [...new Set(recs.filter((r) => ["failed", "unattended"].includes(r.status) && !passed.has(r.courseCode)).map((r) => r.courseCode))];
    const offered = (c) => T.byCourse.has(id(c));
    const mandatory = mandatoryCodes.map((c) => courseByCode.get(c)).filter((c) => c && offered(c));
    const notOffered = mandatoryCodes.length - mandatory.length;

    const allowance = allowanceFor(student);
    let hours = mandatory.reduce((n, c) => n + c.creditHours, 0);
    const others = [];
    if (student.major) {
      const cands = courses
        .filter((c) => c.curriculum.some((e) => e.major === student.major && e.semester === student.currentSemester))
        .filter((c) => offered(c) && !passed.has(c.code) && !mandatoryCodes.includes(c.code))
        .filter((c) => (c.prerequisites ?? []).every((p) => passed.has(p)))
        .sort((a, b) => a.code.localeCompare(b.code));
      for (const c of cands) if (hours + c.creditHours <= allowance) { others.push(c); hours += c.creditHours; }
    }
    const chosenCourses = [...mandatory, ...others];

    // Place slots for every chosen course
    const chosen = [];
    const placed = [];
    const failed = [];
    // Most constrained first (lab-only courses have the fewest group choices)
    const placeOrder = [...chosenCourses].sort((a, b) => Number(a.lectureHours > 0) - Number(b.lectureHours > 0));
    for (const c of placeOrder) {
      const pick = solveCourse(T, c, chosen, idx);
      if (!pick) { failed.push(c.code); continue; }
      chosen.push(...pick.flat());
      placed.push({ course: c, slots: pick.flat() });
    }
    const complete = failed.length === 0 && chosenCourses.length > 0;

    let degradedNote = "";
    let desired = DRAFT_PARTIAL.has(sid) ? "Draft-partial" : DRAFT_EMPTY.has(sid) ? "Draft-empty"
      : READY.has(sid) ? "Ready for Student Review" : REOPENED.has(sid) ? "Reopened" : "Processed";
    if ((desired === "Ready for Student Review" || desired === "Processed" || desired === "Reopened") && !complete) {
      degradedNote = `degraded from ${desired}: ${chosenCourses.length ? "unplaceable " + failed.join(",") : "no schedulable courses"}`;
      desired = "Draft-partial";
    }

    const advisor = student.assignedAdvisor ? advisorById.get(id(student.assignedAdvisor)) : null;
    const actor = advisor ?? coordinator;
    const mandatoryIds = mandatory.map((c) => c._id);
    const base = {
      student: student._id, term: T.term._id, studentType: "advising", version: 1,
      createdBy: actor._id, updatedBy: actor._id, mandatoryCourses: mandatoryIds, mandatorySelectedAt: new Date(),
    };
    let doc;
    let note = `${chosenCourses.length} courses, ${hours}h/${allowance}h${notOffered ? `, ${notOffered} mandatory not offered this season` : ""}`;

    if (desired === "Draft-empty") {
      doc = { ...base, status: "Draft", courses: mandatory.map((c) => c._id), slots: [], blockingStep: "Advisor to complete and validate the draft" };
    } else if (desired === "Draft-partial") {
      // keep every other course's slots, drop the last course's tutorial/lab, so the draft is visibly incomplete
      const keep = placed.slice(0, Math.max(1, Math.ceil(placed.length * 0.6)));
      const slots = keep.flatMap((p, i) => (i === keep.length - 1 ? p.slots.filter((s) => s.type === "Lecture") : p.slots));
      doc = {
        ...base, status: "Draft", courses: chosenCourses.map((c) => c._id), slots: slots.map((s) => s._id),
        blockingStep: "Advisor to complete and validate the draft",
        draftNotes: "Saved to continue later: remaining slots to be assigned.", savedAt: new Date(), savedBy: actor._id,
      };
    } else {
      const slotIds = placed.flatMap((p) => p.slots.map((s) => s._id));
      const full = { ...base, courses: chosenCourses.map((c) => c._id), slots: slotIds };
      if (desired === "Ready for Student Review") {
        doc = { ...full, status: "Ready for Student Review", blockingStep: "Student to review the schedule" };
      } else if (desired === "Reopened") {
        doc = { ...full, status: "Draft", version: 2, blockingStep: "Advisor to complete and validate the draft" };
      } else {
        doc = { ...full, status: "Processed", processedAt: new Date(), processedBy: actor._id, version: PROCESSED_V2.has(sid) ? 3 : 1 };
      }
    }
    doc._id = new mongoose.Types.ObjectId();
    schedules.push(doc);
    take(doc.slots.map(id));

    const log = (action, version, reason) => activities.push({
      student: student._id, term: T.term._id, schedule: doc._id, action, actor: actor._id, actorRole: actor.role, version, ...(reason ? { reason } : {}),
    });
    if (doc.status === "Processed" && doc.version === 1) log("Processed", 1);
    if (PROCESSED_V2.has(sid) && doc.status === "Processed") {
      log("Processed", 1); log("Reopened", 2, "Student requested a different lab group."); log("Processed", 3);
    }
    if (desired === "Reopened") { log("Processed", 1); log("Reopened", 2, "Course list corrected after advising meeting."); }
    report.push([sid, doc.status + (doc.version > 1 ? ` v${doc.version}` : ""), degradedNote ? `${note} (${degradedNote})` : note]);
  });

  /* ---- Validate in memory --------------------------------------------- */
  const problems = [];
  for (const sch of schedules) {
    const sl = sch.slots.map((x) => slotMap.get(id(x)));
    for (let i = 0; i < sl.length; i++) for (let j = i + 1; j < sl.length; j++) {
      if (overlaps(sl[i], sl[j])) problems.push(`clash in schedule of ${id(sch.student)}`);
    }
  }
  for (const [sid, n] of count) if (n > slotMap.get(sid).maxCapacity) problems.push(`slot ${sid} over capacity`);
  if (problems.length) throw new Error(problems.slice(0, 5).join("\n"));

  const tally = {};
  for (const s of schedules) tally[`${s.studentType}: ${s.status}`] = (tally[`${s.studentType}: ${s.status}`] ?? 0) + 1;
  console.log("Templates:", Object.fromEntries(Object.entries(terms).map(([k, v]) => [k, v.templates.length])));
  console.log("Normal students assigned:", normalAssigned, "of", normals.length);
  console.log(tally);
  console.table(report.map(([id_, status, note]) => ({ student: id_, status, note })));

  if (!WRITE) { console.log("Plan only; re-run with --write."); }
  else {
    // Schedules that belong to students outside this roster (another seed) are kept: they are
    // remapped to the equivalent new slots after the rebuild instead of being deleted.
    const termIds = existing.map((t) => t._id);
    const rosterIds = students.filter((u) => ROSTER_ID.test(u.studentId ?? "")).map((u) => u._id);
    const foreign = existing.length
      ? await StudentSchedule.find({ term: { $in: termIds }, student: { $nin: rosterIds } }).lean()
      : [];
    const foreignOldSlots = foreign.length
      ? await Slot.find({ _id: { $in: foreign.flatMap((f) => f.slots) } }).lean()
      : [];
    const foreignOldTemplates = foreign.length
      ? await ScheduleTemplate.find({ _id: { $in: foreign.map((f) => f.template).filter(Boolean) } }).lean()
      : [];

    // Tutorials restart at 1 in every lecture group, so the lecture group is part of the unique index
    await Slot.syncIndexes();

    if (existing.length) {
      const mine = await StudentSchedule.find({ term: { $in: termIds }, student: { $in: rosterIds } }).select("_id").lean();
      await Promise.all([
        ScheduleActivity.deleteMany({ schedule: { $in: mine.map((m) => m._id) } }),
        ScheduleHistory.deleteMany({ student: { $in: rosterIds } }),
        StudentSchedule.deleteMany({ _id: { $in: mine.map((m) => m._id) } }),
        ScheduleTemplate.deleteMany({ term: { $in: termIds } }),
        Slot.deleteMany({ term: { $in: termIds } }),
        CourseOffering.deleteMany({ term: { $in: termIds } }),
      ]);
    }
    for (const T of Object.values(terms)) {
      await AcademicTerm.collection.replaceOne({ _id: T.term._id }, T.term.toObject(), { upsert: true });
      await CourseOffering.insertMany(T.offerings);
      await Slot.insertMany(T.slots.map((s) => ({ ...s, assignedCount: count.get(id(s)) ?? 0 })));
      await ScheduleTemplate.insertMany(T.templates);
    }
    await StudentSchedule.insertMany(schedules);
    await ScheduleActivity.insertMany(activities);
    await ScheduleHistory.insertMany(activities.map((a) => ({
      student: a.student, action: a.action, scheduleVersion: a.version, performedBy: a.actor, ...(a.reason ? { reason: a.reason } : {}),
    })));

    // Remap the foreign schedules onto the new slots (same course, type, lecture group and tutorial)
    const remapNotes = [];
    for (const f of foreign) {
      const T = Object.values(terms).find((x) => id(x.term) === id(f.term));
      const old = f.slots.map((sid_) => foreignOldSlots.find((o) => id(o) === id(sid_))).filter(Boolean);
      const newIds = new Set();
      let lecture = null, tutorial = null;
      for (const o of old) {
        const all = (T?.byCourse.get(id(o.course)) ?? []).filter((x) => x.type === o.type);
        const maxLg = Math.max(0, ...all.map((x) => (o.type === "Lecture" ? x.groupNumber : x.lectureGroup ?? 0)));
        const special = all.length > 0 && all.every((x) => x.lectureGroup == null) && o.type !== "Lecture";
        let match;
        if (o.type === "Lecture") {
          const g = o.groupNumber <= maxLg ? o.groupNumber : 1;
          match = all.filter((x) => x.groupNumber === g);
          lecture ??= g;
        } else {
          const lg = (o.lectureGroup ?? 1) <= maxLg ? (o.lectureGroup ?? 1) : 1;
          const t = ((o.groupNumber - 1) % TUTORIALS_PER_GROUP) + 1;
          match = all.filter((x) => (special ? x.groupNumber === (lg - 1) * TUTORIALS_PER_GROUP + t : x.lectureGroup === lg && x.groupNumber === (lg - 1) * TUTORIALS_PER_GROUP + t));
          if (o.type === "Tutorial") tutorial ??= t;
          lecture ??= lg;
        }
        for (const m of match) newIds.add(id(m));
      }
      const oldTpl = f.template ? foreignOldTemplates.find((t) => id(t) === id(f.template)) : null;
      // The template comes from the old template when there was one; a normal student whose link was lost
      // earlier gets the template of their own major and semester that matches their group and tutorial.
      const owner = students.find((u) => id(u) === id(f.student));
      const cohort = oldTpl ?? (f.studentType === "normal" && owner ? { major: owner.major, semester: owner.currentSemester } : null);
      const newTpl = cohort && T?.templates.find((t) => t.major === cohort.major && t.semester === cohort.semester && t.groupNumber === (lecture ?? 1) && t.tutorialNumber === ((lecture ?? 1) - 1) * TUTORIALS_PER_GROUP + (tutorial ?? 1));
      // A student assigned to a standard group has exactly that template's slots, so the schedule
      // shows the same times as the template
      const slotIds = newTpl ? [...newTpl.slots] : [...newIds].map((x) => new mongoose.Types.ObjectId(x));
      await StudentSchedule.updateOne({ _id: f._id }, { $set: { slots: slotIds, ...(newTpl ? { template: newTpl._id } : {}) }, ...(newTpl || !f.template ? {} : { $unset: { template: "" } }) });
      if (slotIds.length) await Slot.updateMany({ _id: { $in: slotIds } }, { $inc: { assignedCount: 1 } });
      remapNotes.push(`${id(f.student)}: ${old.length} old slots -> ${slotIds.length} new${newTpl ? ", template remapped" : ""}`);
    }
    console.log(`Wrote 2 terms, ${schedules.length} schedules, ${activities.length} history entries.`);
    if (remapNotes.length) console.log("kept schedules of students outside the roster:\n  " + remapNotes.join("\n  "));
  }
} finally {
  await mongoose.disconnect();
}
