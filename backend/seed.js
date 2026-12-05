/*
|--------------------------------------------------------------------------
| The evaluation seed: node seed.js
|--------------------------------------------------------------------------
| Puts the Sprint 2 evaluation data into the database named by MONGO_URI: staff and students, terms,
| courses, offerings and slots, schedules in every state, and every kind of request, payment, graduation
| plan, history entry and notification the evaluation asks for.
|
| The data is a snapshot of the prepared evaluation database (backend/seed/evaluation/data, saved with
| `npm run export:snapshot`). The seed is ADDITIVE and safe to run again:
|   - a document is only added when its _id is not there yet; nothing is ever updated, replaced or deleted
|   - on an empty database it builds the whole evaluation database
|   - on a database that already has the data it adds nothing, and only the top-ups below can change it
|
| Top-ups (each one only acts when the evaluation needs it):
|   0. two empty future terms (Winter 2028/2029 and Spring 2027/2028) are added when missing, so "duplicate offerings"
|      (which only copies between terms of the same season) has a real target to copy into
|   0b. the bachelor-project catalogue (8 supervisors, 20 topics, all closed, no round) is added when missing
|   1. the Winter 2026/2027 advising and swap deadlines are moved forward when they are about to close
|      (advising is kept 2 to 7 days away, inside the reminder window, so the deadline reminder shows on the dashboard)
|   2. at least two graduation plans are Submitted, so the coordinator has something to review
|   3. at least three extra-hours requests are Pending AND approvable (their draft has a course in it), and a schedule
|      that was stored as "Awaiting Payment Choice" is a Draft again, so the student can pay or retry
|   4. the live-demo cast: Reham Fawzy (a final-year student with exactly one remaining failed course and no
|      graduation plan, so an exit exam and a graduation plan can both be done live) is assigned to Sara Ahmed,
|      so one advisor can demonstrate every advisor flow
|   5. Eyad Fares (an odd-semester student, so a Winter student, whose five mandatory courses all have a Winter
|      offering) is given to Sara with a draft that has no mandatory selection yet, so "select the mandatory
|      courses first" can be shown live. His account is made active. Nobody else of Sara's has a mandatory course
|      that can be selected now
|
|   node seed.js              add what is missing
|   node seed.js --dry-run    show what would be added; nothing is written
|   node seed.js --no-check   skip the readiness check that runs at the end
|
| Demo accounts get the password in SEED_PASSWORD (default Eval@12345), hashed when a user is added.
| It refuses to run on the database named `scheduleDB`.
*/

import "dotenv/config";
import dns from "node:dns";
import fs from "node:fs";
import path from "node:path";
import zlib from "node:zlib";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { EJSON, ObjectId } from "bson";
import bcrypt from "bcryptjs";
import mongoose from "mongoose";

import { cairoDateString, parseCairoDate } from "./utils/cairoTime.js";
import { SUPERVISORS, TOPICS } from "./seed/projects/catalogue.js";

dns.setServers(["8.8.8.8", "8.8.4.4"]);

// The seed only borrows the app's rules; building every index of every model while the data loads is the server's job
mongoose.set("autoIndex", false);

const HERE = path.dirname(fileURLToPath(import.meta.url));
const DATA = path.join(HERE, "seed", "evaluation", "data");
const FORBIDDEN_DATABASE = "scheduleDB";
const DAY = 24 * 60 * 60 * 1000;
const CHUNK = 1000;

const argv = process.argv.slice(2);
const dryRun = argv.includes("--dry-run");
const skipCheck = argv.includes("--no-check");

const fail = (message) => {
  console.error(message);
  process.exit(1);
};

// ----------------------------------------------------------------------------------------------- loading

function readCollection(file) {
  return EJSON.parse(zlib.gunzipSync(fs.readFileSync(path.join(DATA, file))).toString("utf8"));
}

async function addMissing(db, name, docs) {
  const existing = new Set();

  for (let i = 0; i < docs.length; i += CHUNK) {
    const ids = docs.slice(i, i + CHUNK).map((d) => d._id);
    for (const found of await db.collection(name).find({ _id: { $in: ids } }, { projection: { _id: 1 } }).toArray()) {
      existing.add(String(found._id));
    }
  }

  const missing = docs.filter((d) => !existing.has(String(d._id)));
  let added = 0;
  let blocked = 0;

  if (!dryRun) {
    for (let i = 0; i < missing.length; i += CHUNK) {
      const operations = missing.slice(i, i + CHUNK).map(({ _id, ...rest }) => ({
        updateOne: { filter: { _id }, update: { $setOnInsert: rest }, upsert: true },
      }));

      try {
        const result = await db.collection(name).bulkWrite(operations, { ordered: false });
        added += result.upsertedCount;
      } catch (error) {
        // A document that clashes with a unique value already in the database (for example an e-mail) is skipped
        added += error.result?.upsertedCount ?? 0;
        blocked += error.writeErrors?.length ?? 0;
        if (!error.writeErrors) throw error;
      }
    }
  }

  return { total: docs.length, present: existing.size, added: dryRun ? missing.length : added, blocked };
}

async function load(db) {
  const files = fs.readdirSync(DATA).filter((f) => f.endsWith(".json.gz")).sort();

  if (files.length === 0) fail(`No data files in ${DATA}. Run: npm run export:snapshot`);

  // The same demo password for every user that is added
  const hash = await bcrypt.hash(process.env.SEED_PASSWORD || "Eval@12345", 10);

  console.log(`${"collection".padEnd(28)} ${"in file".padStart(8)} ${"already".padStart(8)} ${dryRun ? "to add".padStart(8) : "added".padStart(8)}`);

  for (const file of files) {
    const name = file.replace(".json.gz", "");
    let docs = readCollection(file);

    if (name === "users") docs = docs.map((d) => ({ ...d, password: hash }));

    const result = await addMissing(db, name, docs);

    console.log(
      `${name.padEnd(28)} ${String(result.total).padStart(8)} ${String(result.present).padStart(8)} ${String(result.added).padStart(8)}` +
        (result.blocked ? `   (${result.blocked} skipped: clashes with data already there)` : "")
    );
  }
}

// ---------------------------------------------------------------------------------------------- top-ups

const note = (text) => console.log(`  ${dryRun ? "would: " : ""}${text}`);

// 0. An empty target for "duplicate offerings". Copies only go between terms of the same season, and every existing
//    Winter and Spring term already has offerings, so two empty future terms are added (dates one year after a sibling).
async function addEmptyTerms(db) {
  const terms = db.collection("academicterms");
  const wanted = [
    { season: "Winter", academicYear: "2028/2029", like: { season: "Winter", academicYear: "2027/2028" } },
    { season: "Spring", academicYear: "2027/2028", like: { season: "Spring", academicYear: "2026/2027" } },
  ];

  for (const { season, academicYear, like } of wanted) {
    if (await terms.findOne({ season, academicYear })) { note(`${season} ${academicYear} already exists`); continue; }

    const sibling = await terms.findOne(like);
    if (!sibling) { note(`${like.season} ${like.academicYear} is missing, so ${season} ${academicYear} was not added`); continue; }

    const shift = (date) => { const d = new Date(date); d.setUTCFullYear(d.getUTCFullYear() + 1); return d; };
    const now = new Date();

    note(`term ${season} ${academicYear} added (empty)`);
    if (!dryRun) {
      await terms.insertOne({
        _id: new ObjectId(),
        academicYear,
        season,
        termStart: shift(sibling.termStart),
        termEnd: shift(sibling.termEnd),
        teachingStart: shift(sibling.teachingStart),
        teachingEnd: shift(sibling.teachingEnd),
        advisingDeadline: shift(sibling.advisingDeadline),
        swapDeadline: shift(sibling.swapDeadline),
        createdAt: now,
        updatedAt: now,
      });
    }
  }
}

// 0b. The bachelor-project catalogue: the supervisors and the topics a Coordinator opens for an allocation round.
//     Added by e-mail and by title, so a supervisor or topic that exists (even edited) is never touched.
async function addProjectCatalogue(db) {
  const supervisors = db.collection("supervisors");
  const topics = db.collection("projecttopics");
  const now = new Date();
  const idByKey = new Map();
  let addedSupervisors = 0;
  let addedTopics = 0;

  for (const { key, ...fields } of SUPERVISORS) {
    const existing = await supervisors.findOne({ email: fields.email });
    if (existing) { idByKey.set(key, existing._id); continue; }

    const _id = new ObjectId();
    idByKey.set(key, _id);
    addedSupervisors += 1;
    if (!dryRun) await supervisors.insertOne({ _id, ...fields, active: true, createdAt: now, updatedAt: now });
  }

  for (const topic of TOPICS) {
    if (await topics.findOne({ title: topic.title })) continue;

    addedTopics += 1;
    if (dryRun) continue;

    await topics.insertOne({
      _id: new ObjectId(),
      title: topic.title,
      description: topic.description,
      supervisor: idByKey.get(topic.supervisor),
      tags: topic.tags,
      difficulty: topic.difficulty,
      capacity: topic.capacity,
      requiredCourses: topic.requiredCourses.map(([courseCode, minGrade]) => ({ courseCode, minGrade })),
      minGpa: topic.minGpa,
      programs: topic.programs,
      status: "Closed",
      createdAt: now,
      updatedAt: now,
    });
  }

  note(addedSupervisors || addedTopics ? `project catalogue: ${addedSupervisors} supervisors and ${addedTopics} topics added` : "project catalogue is already there");
}

// 1. The deadlines of the term in progress must still be open on the day of the evaluation
async function openDeadlines(db) {
  const term = await db.collection("academicterms").findOne({ season: "Winter", academicYear: "2026/2027" });

  if (!term) return note("no Winter 2026/2027 term, nothing to move");

  const now = Date.now();
  const set = {};

  // Advising stays 2 to 7 days away, so it is open and its reminder shows on the dashboard (Req 121); swaps stay open longer
  const advisingIn = term.advisingDeadline ? term.advisingDeadline.getTime() - now : -1;
  if (advisingIn < 2 * DAY || advisingIn > 7 * DAY) {
    set.advisingDeadline = parseCairoDate(cairoDateString(new Date(now + 6 * DAY)), { endOfDay: true });
  }
  if (!term.swapDeadline || term.swapDeadline.getTime() < now + 2 * DAY) {
    set.swapDeadline = parseCairoDate(cairoDateString(new Date(now + 10 * DAY)), { endOfDay: true });
  }

  if (Object.keys(set).length === 0) return note("deadlines are already open, and the advising reminder is in its window");

  for (const [field, value] of Object.entries(set)) note(`${field} -> ${cairoDateString(value)}`);
  if (!dryRun) await db.collection("academicterms").updateOne({ _id: term._id }, { $set: set });
}

// 2. Graduation plans waiting for the coordinator
async function submitPlans(db, wanted = 2) {
  const plans = db.collection("graduationplans");
  const submitted = await plans.countDocuments({ status: "Submitted" });

  if (submitted >= wanted) return note(`${submitted} plans are already Submitted`);

  const drafts = await plans.find({ status: "Draft", "assignments.0": { $exists: true } }).sort({ createdAt: 1 }).limit(wanted - submitted).toArray();

  for (const plan of drafts) {
    const at = new Date();
    note(`graduation plan ${plan._id} Draft -> Submitted`);
    if (!dryRun) {
      await plans.updateOne(
        { _id: plan._id },
        { $set: { status: "Submitted", submittedAt: at }, $push: { history: { action: "Submitted", by: plan.advisor, at } } }
      );
    }
  }

  if (drafts.length < wanted - submitted) note("not enough Draft plans to submit");
}

// 3. Extra-hours requests the coordinator can really approve. A request on a draft with no course in it is refused
//    ("add at least one course first"), so such a draft is given a course, and more requests are made with the app's
//    own rules (the course must fit the student's odd or even semester group, the season and the allowance).
// The students the live demo needs untouched: nothing is made for them behind the advisor's back
const DEMO_CAST = new Set(["64-20028", "64-20038", "64-20037", "64-20020", "64-20034", "64-12350", "64-20025", "64-20001", "64-20011"]);

const pickViewer = (db) => db.collection("users").findOne({ role: "coordinator" });

async function makeDraftUsable(db, schedule, term, student, viewer) {
  const { getDraft, selectMandatoryCourses, addCourse } = await import("./services/draftScheduleService.js");
  const args = { viewer, studentId: String(student._id), termId: String(term._id) };

  try {
    const view = await getDraft(args);
    const selectable = (view.mandatory?.candidates ?? []).filter((c) => c.offeredInTerm).map((c) => c.courseId);

    if (!view.mandatory?.candidates?.some((c) => c.selected) || selectable.length) {
      await selectMandatoryCourses({ ...args, courseIds: selectable });
    }

    const eligible = Array.isArray(view.eligible) ? view.eligible : view.eligible?.courses ?? [];

    for (const course of eligible) {
      try {
        await addCourse({ ...args, courseId: course.courseId });
        return course.code;
      } catch {
        // this one does not fit; try the next
      }
    }
  } catch (error) {
    note(`could not prepare ${student.fullName}'s draft: ${error.message}`);
  }
  return null;
}

async function addPendingExtraHours(db, wanted = 3) {
  const requests = db.collection("extrahoursrequests");
  const term = await db.collection("academicterms").findOne({ season: "Winter", academicYear: "2026/2027" });
  const viewer = await pickViewer(db);
  if (!term || !viewer) return note("the Winter term or the coordinator is missing");

  const schedules = db.collection("studentschedules");
  let usable = 0;

  for (const request of await requests.find({ decision: "pending" }).toArray()) {
    const schedule = await schedules.findOne({ _id: request.schedule });
    if (!schedule || schedule.status !== "Draft") continue;
    if ((schedule.courses ?? []).length > 0) { usable += 1; continue; }

    const student = await db.collection("users").findOne({ _id: request.student });
    note(`${student?.fullName}'s draft has no course, so its pending request cannot be approved: adding one`);
    if (dryRun) continue;

    const added = await makeDraftUsable(db, schedule, term, student, viewer);
    if (added) { usable += 1; note(`  added ${added}`); }
  }

  if (usable >= wanted) return note(`${usable} pending requests can be approved`);

  if (dryRun) return note(`${wanted - usable} more pending request(s) would be made`);

  const { createExtraHoursRequest } = await import("./services/advisingService.js");
  const { getStudentAcademicHistory } = await import("./services/advisingService.js");
  const sara = await db.collection("users").findOne({ email: "sara.ahmed@guc.edu.eg" });
  const drafts = await schedules.find({ term: term._id, status: "Draft", studentType: "advising", "courses.0": { $exists: true } }).toArray();
  const taken = new Set((await requests.find({ $or: [{ decision: "pending" }, { decision: "approved", settlementStatus: { $in: ["awaitingPaymentChoice", "choiceConfirmed", "gatewayPending"] } }] }).toArray()).map((r) => String(r.student)));

  const students = [];
  for (const draft of drafts) {
    const student = await db.collection("users").findOne({ _id: draft.student });
    if (!student?.assignedAdvisor || taken.has(String(student._id))) continue;
    if (DEMO_CAST.has(student.studentId)) continue; // those are kept free for the live demo
    if (student.academicStanding === "Probation" || student.advisingReason === "probation" || student.gpa >= 3.7) continue;
    students.push(student);
  }
  // Other advisors' students first, so the Sara cast stays free for the advisor to make requests live
  students.sort((a, b) => Number(String(a.assignedAdvisor) === String(sara?._id)) - Number(String(b.assignedAdvisor) === String(sara?._id)));

  for (const student of students) {
    if (usable >= wanted) break;
    const history = await getStudentAcademicHistory(student._id);

    for (const course of history.remaining ?? []) {
      try {
        await createExtraHoursRequest({
          studentId: String(student._id),
          items: [{ courseCode: course.code, hours: Math.min(3, course.creditHours) }],
          note: "Needed to complete the semester plan.",
          advisorId: String(student.assignedAdvisor),
        });
        usable += 1;
        note(`extra-hours request for ${student.fullName} (${student.studentId}): ${course.code}`);
        break;
      } catch {
        // wrong semester group, season or allowance for this course; try the next
      }
    }
  }

  if (usable < wanted) note(`only ${usable} pending requests can be approved; ask an advisor for more on the website`);
}

// 3b. A schedule the app itself never stores as "Awaiting Payment Choice" (that is a workflow label worked out from the
//     request) blocks paying and retrying, which need a Draft. Those schedules are Drafts.
async function releaseAwaitingPayment(db) {
  const schedules = db.collection("studentschedules");
  const count = await schedules.countDocuments({ status: "Awaiting Payment Choice" });

  if (count === 0) return note("no schedule is stuck on Awaiting Payment Choice");
  note(`${count} schedule(s) Awaiting Payment Choice -> Draft, so the student can pay or retry`);
  if (!dryRun) await schedules.updateMany({ status: "Awaiting Payment Choice" }, { $set: { status: "Draft" } });
}

// 4. One advisor can demonstrate every advisor flow: Reham Fawzy can be given an exit exam (exactly one remaining
//    failed course) and has no graduation plan yet
async function assignToAdvisor(db, studentId, advisorEmail) {
  const users = db.collection("users");
  const student = await users.findOne({ studentId, role: "student" });
  const advisor = await users.findOne({ email: advisorEmail, role: "advisor" });

  if (!student || !advisor) return note(`${studentId} or ${advisorEmail} is missing, nothing to assign`);
  if (String(student.assignedAdvisor ?? "") === String(advisor._id)) return note(`${student.fullName} is already with ${advisorEmail}`);

  // Only when nothing of the student's belongs to the old advisor yet, so no request is left pointing at them
  const busy =
    (await db.collection("extrahoursrequests").countDocuments({ student: student._id })) +
    (await db.collection("mandatoryremovalrequests").countDocuments({ student: student._id })) +
    (await db.collection("graduationplans").countDocuments({ student: student._id })) +
    (await db.collection("exitexamrequests").countDocuments({ student: student._id, status: { $in: ["Pending", "Approved"] } }));

  if (busy > 0) return note(`${student.fullName} already has requests with another advisor, left as it is`);

  const coordinator = await users.findOne({ role: "coordinator" });
  const at = new Date();

  note(`${student.fullName} -> ${advisorEmail}`);
  if (!dryRun) {
    if (student.advisorHistory?.length) {
      await users.updateOne(
        { _id: student._id },
        { $set: { "advisorHistory.$[open].unassignedAt": at } },
        { arrayFilters: [{ "open.unassignedAt": { $exists: false } }] }
      );
    }
    await users.updateOne(
      { _id: student._id },
      {
        $set: { assignedAdvisor: advisor._id },
        $push: { advisorHistory: { advisor: advisor._id, assignedBy: coordinator?._id, assignedAt: at } },
      }
    );
  }
}

// 5. A draft with nothing chosen yet, for "select the mandatory courses first" (Req 63). It is only reset while every
//    course in it is a mandatory one and no slot is assigned, so a draft that was really worked on is never touched.
async function prepareMandatoryDemo(db, studentId, advisorEmail) {
  await assignToAdvisor(db, studentId, advisorEmail);

  const student = await db.collection("users").findOne({ studentId, role: "student" });
  const term = await db.collection("academicterms").findOne({ season: "Winter", academicYear: "2026/2027" });
  if (!student || !term) return note(`${studentId} or the Winter term is missing`);

  // The demo student must be able to log in
  if (student.active === false || (student.enrollmentStatus && student.enrollmentStatus !== "active")) {
    note(`${student.fullName}'s account -> active`);
    if (!dryRun) await db.collection("users").updateOne({ _id: student._id }, { $set: { active: true, enrollmentStatus: "active" } });
  }

  const schedule = await db.collection("studentschedules").findOne({ student: student._id, term: term._id });
  if (!schedule || schedule.status !== "Draft") return note(`${student.fullName} has no Draft to prepare`);

  const mandatory = (schedule.mandatoryCourses ?? []).map(String);
  const courses = (schedule.courses ?? []).map(String);
  const untouched = mandatory.length > 0 && (schedule.slots ?? []).length === 0 && courses.every((id) => mandatory.includes(id));

  if (!untouched) return note(`${student.fullName}'s draft is already empty or has been worked on, left as it is`);

  note(`${student.fullName}'s draft: mandatory selection cleared (${mandatory.length} courses), nothing else changed`);
  if (!dryRun) {
    await db.collection("studentschedules").updateOne(
      { _id: schedule._id },
      { $set: { courses: [], mandatoryCourses: [] }, $unset: { mandatorySelectedAt: "" } }
    );
  }
}

// ------------------------------------------------------------------------------------------------- main

async function main() {
  if (!process.env.MONGO_URI) fail("MONGO_URI is missing from backend/.env");

  await mongoose.connect(process.env.MONGO_URI, { serverSelectionTimeoutMS: 20000 });

  const db = mongoose.connection.db;

  if (db.databaseName === FORBIDDEN_DATABASE) {
    await mongoose.disconnect();
    fail(`Refusing to run on the database "${FORBIDDEN_DATABASE}".`);
  }

  console.log(`Database: ${db.databaseName}${dryRun ? "  (dry run: nothing is written)" : ""}\n`);

  await load(db);

  console.log("\nTop-ups");
  await addEmptyTerms(db);
  await addProjectCatalogue(db);
  await openDeadlines(db);
  await submitPlans(db);
  await releaseAwaitingPayment(db);
  await addPendingExtraHours(db);
  await assignToAdvisor(db, "64-20037", "sara.ahmed@guc.edu.eg");
  await prepareMandatoryDemo(db, "64-20028", "sara.ahmed@guc.edu.eg");

  await mongoose.disconnect();

  console.log(
    `\n${dryRun ? "Dry run finished." : "Seed finished."} Demo accounts: coordinator@guc.edu.eg, admin@guc.edu.eg, sara.ahmed@guc.edu.eg, salma.adel@student.guc.edu.eg ` +
      `(password: ${process.env.SEED_PASSWORD ? "SEED_PASSWORD" : "Eval@12345"})`
  );

  if (!dryRun && !skipCheck) {
    console.log("\nChecking the data against the evaluation criteria...\n");
    spawnSync(process.execPath, [path.join(HERE, "tools", "checkEvaluationData.js")], { stdio: "inherit", env: process.env });
  }
}

main().catch((error) => {
  console.error("SEEDING FAILED");
  console.error(error);
  process.exit(1);
});
