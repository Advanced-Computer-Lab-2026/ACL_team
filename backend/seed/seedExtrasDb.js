/*
 * Test data for the remaining requirements, added on top of the courses,
 * students, offerings and schedules already in scheduleDB_courses.
 *
 *   - 3 extra advising students (exit-exam cases, bachelor eligibility)
 *   - the 10 electives (catalogue), Summer 2026/2027 and Winter 2027/2028 terms
 *   - whole-schedule swap requests: Open, Completed, Withdrawn, Expired
 *   - slot-change requests: Pending, Approved, Rejected, Withdrawn
 *   - extra-hours requests in every state, wallet history, financial records
 *   - mandatory-course removal requests, exit-exam requests
 *   - graduation plans: private draft, submitted, accepted, rejected->draft
 *   - scheduling preferences, in-app notifications
 *   - full / nearly full slots, a removed advisor's history
 *
 * It writes documents directly (no services), so no e-mail or payment call
 * is ever made.
 *
 *   node seed/seedExtrasDb.js            # plan only
 *   node seed/seedExtrasDb.js --write    # apply (refuses if already applied)
 *   node seed/seedExtrasDb.js --write --reset
 *       after `seedSchedulesDb.js --write --reset`, clears this script's
 *       collections and applies it again
 */
import "dotenv/config";
import bcrypt from "bcryptjs";
import mongoose from "mongoose";
import User from "../models/User.js";
import Course from "../models/Course.js";
import AcademicTerm from "../models/AcademicTerm.js";
import AcademicRecord from "../models/AcademicRecord.js";
import Slot from "../models/Slot.js";
import ScheduleTemplate from "../models/ScheduleTemplate.js";
import StudentSchedule from "../models/StudentSchedule.js";
import ScheduleActivity from "../models/ScheduleActivity.js";
import ScheduleHistory from "../models/ScheduleHistory.js";
import SwapRequest from "../models/SwapRequest.js";
import SlotChangeRequest from "../models/SlotChangeRequest.js";
import ExtraHoursRequest from "../models/ExtraHoursRequest.js";
import ExtraHoursFinancialRecord from "../models/ExtraHoursFinancialRecord.js";
import WalletTransaction from "../models/WalletTransaction.js";
import MandatoryRemovalRequest from "../models/MandatoryRemovalRequest.js";
import ExitExamRequest from "../models/ExitExamRequest.js";
import GraduationPlan from "../models/GraduationPlan.js";
import SchedulingPreference from "../models/SchedulingPreference.js";
import Notification from "../models/Notification.js";
import { buildCatalogue } from "./unified/fixtures/courses.js";
import { buildRecords } from "./unified/fixtures/records.js";
import { buildRoster } from "./studentsRoster.js";
import { getStudentAcademicHistory } from "../services/advisingService.js";
import { findRemainingFailedCourses } from "../services/exitExamService.js";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const TARGET_DB = "scheduleDB_courses";
const WRITE = process.argv.includes("--write");
const RESET = process.argv.includes("--reset");
const here = path.dirname(fileURLToPath(import.meta.url));

const uri = process.env.MONGO_URI;
const dbName = (uri?.match(/^mongodb(?:\+srv)?:\/\/[^/?]+\/([^?]*)/i) ?? [])[1];
if (dbName !== TARGET_DB) throw new Error(`MONGO_URI points at "${dbName}", expected ${TARGET_DB}.`);
await mongoose.connect(uri);

const sid = (x) => String(x?._id ?? x);
const oid = () => new mongoose.Types.ObjectId();
const NOW = new Date();
const ago = (days, hours = 0) => new Date(NOW.getTime() - days * 864e5 - hours * 36e5);
const overlaps = (a, b) => a.day === b.day && a.startTime < b.endTime && b.startTime < a.endTime;
const allowanceFor = (s) => {
  const std = s.currentSemester <= 4 ? 34 : s.currentSemester <= 6 ? 30 : s.currentSemester === 7 ? 28 : 24;
  return s.gpa >= 3.7 ? Math.ceil(std * 0.75) : std;
};

const log = [];
const warn = (m) => log.push(`WARN ${m}`);

try {
  // Collections only this script writes. Notification and WalletTransaction are shared with
  // other seeds, so this script tags and clears only its own rows in them.
  const EXTRA_COLLECTIONS = [SwapRequest, SlotChangeRequest, ExtraHoursRequest, ExtraHoursFinancialRecord,
    MandatoryRemovalRequest, ExitExamRequest, GraduationPlan, SchedulingPreference];
  const ownNotifications = { dedupeKey: /^seedExtras:/ };
  const populated = (await Promise.all(EXTRA_COLLECTIONS.map((M) => M.countDocuments()))).some((n) => n > 0)
    || (await Notification.countDocuments(ownNotifications)) > 0;
  if (populated && WRITE && !RESET) throw new Error("Extras already applied. Rebuild schedules first (seedSchedulesDb.js --write --reset), then pass --reset.");

  /* ======================= load base data ======================= */
  const terms = await AcademicTerm.find().lean();
  const T = {
    winter: terms.find((t) => t.season === "Winter" && t.academicYear === "2026/2027"),
    spring: terms.find((t) => t.season === "Spring" && t.academicYear === "2026/2027"),
  };
  if (!T.winter || !T.spring) throw new Error("Run seedSchedulesDb.js first (2026/2027 terms missing).");
  const termOf = (student) => (student.currentSemester % 2 === 1 ? T.winter : T.spring);

  let users = await User.find().lean();
  const staff = users.filter((u) => u.role !== "student");
  const coordinator = staff.find((u) => u.role === "coordinator");
  const admin = staff.find((u) => u.role === "administrator");
  const advisorByKey = Object.fromEntries(staff.filter((u) => u.role === "advisor").map((u) => [u.email.split(".")[0], u]));

  /* ======================= A. extra students ===================== */
  const have = new Set(users.map((u) => u.studentId).filter(Boolean));
  const roster = buildRoster();
  const missing = roster.filter((s) => !have.has(s.studentId));
  const catalogue = buildCatalogue().filter((c) => c.origin === "workbook");
  const courseDocs = await Course.find().lean();
  const courseByCode = new Map(courseDocs.map((c) => [c.code, c]));
  const courseById = new Map(courseDocs.map((c) => [sid(c), c]));

  if (missing.length) {
    const records = buildRecords(catalogue, missing.map((s) => ({ ...s, major: s.recordMajor })));
    log.push(`new students: ${missing.map((s) => s.studentId).join(", ")} (${records.length} transcript rows)`);
    if (WRITE) {
      const hash = await bcrypt.hash(process.env.SEED_PASSWORD, 10);
      const inserted = await User.insertMany(missing.map((s) => {
        const adv = s.advisor ? staff.find((u) => u.email.startsWith(`${s.advisor === "sara" ? "sara.ahmed" : s.advisor === "mohamed" ? "mohamed.hassan" : s.advisor === "nadia" ? "nadia.ali" : s.advisor === "karim" ? "karim.adel" : "dina.samir"}@`)) : null;
        return {
          fullName: s.fullName, email: s.email, password: hash, role: "student", active: s.active, studentType: s.studentType,
          studentId: s.studentId, faculty: "MET", ...(s.major ? { major: s.major } : {}), currentSemester: s.currentSemester,
          studyGroup: s.studyGroup, ...(s.gpa != null ? { gpa: s.gpa, academicStanding: s.academicStanding } : {}),
          enrollmentStatus: s.enrollmentStatus, ...(s.advisingReason ? { advisingReason: s.advisingReason } : {}),
          inAdvisingSystem: s.inAdvisingSystem, consecutiveProbationSemesters: s.consecutiveProbationSemesters,
          walletBalance: s.walletBalance,
          ...(adv ? { assignedAdvisor: adv._id, advisorHistory: [{ advisor: adv._id, assignedBy: coordinator._id, assignedAt: new Date("2026-09-01") }] } : {}),
        };
      }));
      const byId = new Map(inserted.map((u) => [u.studentId, u._id]));
      await AcademicRecord.insertMany(records.map((r) => ({ ...r, student: byId.get(r.studentId), course: courseByCode.get(r.courseCode)._id })));
    }
  }
  users = await User.find().lean();
  const S = new Map(users.filter((u) => u.studentId).map((u) => [u.studentId, u]));
  const userById = new Map(users.map((u) => [sid(u), u]));
  const advisorOf = (stu) => userById.get(sid(stu.assignedAdvisor));

  /* ======================= B. electives + C. terms =============== */
  if (!(await Course.exists({ courseType: "elective" }))) {
    const ELECTIVES = ["Web Application Development", "Mobile Application Development", "Machine Learning", "Cloud Computing",
      "Game Development", "Computer Graphics Applications", "Digital Media Production", "Network Security", "Data Mining", "Human Computer Interaction"];
    log.push("electives: ELEC 001-010 added to the catalogue (Winter + Spring, 2 lecture + 2 tutorial hours)");
    if (WRITE) {
      await Course.insertMany(ELECTIVES.map((name, i) => ({
        code: `ELEC ${String(i + 1).padStart(3, "0")}`, name, creditHours: 4, totalHours: 4, lectureHours: 2, tutorialHours: 2, labHours: 0,
        courseType: "elective", faculty: "MET", major: "both", recommendedSemester: 9, curriculum: [],
        offeringSeason: ["Winter", "Spring"], prerequisites: [], active: true,
      })));
    }
  }
  const extraTerms = [
    { academicYear: "2026/2027", season: "Summer", termStart: "2027-07-20", termEnd: "2027-08-31", teachingStart: "2027-07-27", teachingEnd: "2027-08-25", advisingDeadline: "2027-07-25", swapDeadline: "2027-07-25" },
    { academicYear: "2027/2028", season: "Winter", termStart: "2027-09-01", termEnd: "2028-02-10", teachingStart: "2027-12-05", teachingEnd: "2028-01-20", advisingDeadline: "2027-12-20", swapDeadline: "2027-12-01" },
  ];
  for (const def of extraTerms) {
    if (!terms.some((t) => t.season === def.season && t.academicYear === def.academicYear)) {
      log.push(`term: ${def.season} ${def.academicYear} (no offerings yet; a target for plans and duplicating)`);
      if (WRITE) { const t = new AcademicTerm(def); t.validateDateLogic(); await t.save(); }
    }
  }
  const allTerms = await AcademicTerm.find().sort({ termStart: 1 }).lean();
  const planTerms = ["Spring 2026/2027", "Summer 2026/2027", "Winter 2027/2028"]
    .map((l) => allTerms.find((t) => `${t.season} ${t.academicYear}` === l)).filter(Boolean);

  /* ======================= load schedules / slots ================ */
  const schedules = await StudentSchedule.find().lean();
  const schedByStudent = new Map(schedules.map((s) => [sid(s.student), s]));
  const slotsAll = await Slot.find({ term: { $in: [T.winter._id, T.spring._id] } }).lean();
  const slotById = new Map(slotsAll.map((s) => [sid(s), s]));
  const templates = await ScheduleTemplate.find({ term: { $in: [T.winter._id, T.spring._id] } }).lean();
  const tplById = new Map(templates.map((t) => [sid(t), t]));

  const schedPatch = new Map(); // scheduleId -> $set patch (merged)
  const patch = (sch, fields) => schedPatch.set(sid(sch), { ...(schedPatch.get(sid(sch)) ?? {}), ...fields });
  const slotInc = new Map(); // slotId -> delta
  const inc = (slotId, d) => slotInc.set(sid(slotId), (slotInc.get(sid(slotId)) ?? 0) + d);
  const notes = [];
  const notify = (userDoc, title, message, type, link, { read = false, days = 1 } = {}) => {
    if (!userDoc) return;
    notes.push({ recipient: userDoc._id, title, message, type, link, dedupeKey: `seedExtras:${notes.length}`, read, ...(read ? { readAt: ago(days - 0.1) } : {}), createdAt: ago(days), updatedAt: ago(days) });
  };
  const notifyStaffRole = (role, title, message, type, link, opts) => staff.filter((u) => u.role === role).forEach((u) => notify(u, title, message, type, link, opts));
  const wallet = new Map(); // userId -> { balance, txs[] }
  const walletOf = (stu) => wallet.get(sid(stu)) ?? wallet.set(sid(stu), { balance: 0, txs: [] }).get(sid(stu));
  const walletTx = (stu, type, amount, description, related, days) => {
    const w = walletOf(stu);
    w.balance = type === "credit" ? w.balance + amount : w.balance - amount;
    if (w.balance < 0) throw new Error(`wallet of ${stu.studentId} would go negative`);
    w.txs.push({ student: stu._id, type, amount, description, balanceAfter: w.balance, ...(related ?? {}), createdAt: ago(days), updatedAt: ago(days) });
  };

  const out = { swaps: [], slotChanges: [], extra: [], financial: [], removals: [], exits: [], plans: [], prefs: [] };

  /* ======================= D. swap requests ====================== */
  const swapDocs = [];
  const normalSched = (id) => { const stu = S.get(id); const sch = stu && schedByStudent.get(sid(stu)); return stu && sch?.template ? { stu, sch } : null; };
  const mkSwap = (reqId, viewId, status, extra = {}) => {
    const a = normalSched(reqId), b = normalSched(viewId);
    if (!a || !b) { warn(`swap ${reqId}/${viewId}: a student has no template schedule`); return null; }
    if (sid(a.sch.template) === sid(b.sch.template)) { warn(`swap ${reqId}/${viewId}: same template`); return null; }
    const codes = a.sch.courses.map((c) => courseById.get(sid(c)).code).sort();
    const doc = { _id: oid(), requester: a.stu._id, term: a.sch.term, currentTemplate: a.sch.template, courseCodes: codes,
      desiredTemplates: [b.sch.template], status, submittedAt: ago(extra.days ?? 5) };
    swapDocs.push({ doc: { ...doc, ...(extra.fields ?? {}) }, a, b });
    out.swaps.push(`${status}: ${reqId} -> group of ${viewId}`);
    return { a, b, doc };
  };
  let r;
  if ((r = mkSwap("64-30001", "64-30003", "Open"))) {
    patch(r.a.sch, { status: "Swap Request Open", blockingStep: "Waiting for an eligible student to complete the swap" });
    notify(r.b.stu, "Open group swap you may complete", "A student wants to move into your group. Review the open swap requests.", "swapRequestAvailable", "/swaps/open", { days: 4 });
  }
  if ((r = mkSwap("64-30007", "64-30009", "Open", { days: 3 }))) patch(r.a.sch, { status: "Swap Request Open", blockingStep: "Waiting for an eligible student to complete the swap" });
  if ((r = mkSwap("64-30004", "64-30001", "Withdrawn", { days: 6, fields: { withdrawnAt: ago(5), withdrawnReason: "student" } }))) {
    patch(r.a.sch, { status: "Swap Withdrawn" });
    notify(r.a.stu, "Swap request withdrawn", "You withdrew your whole-schedule swap request.", "swapWithdrawn", "/swaps/mine", { read: true, days: 5 });
  }
  if ((r = mkSwap("64-30021", "64-30023", "Expired", { days: 20, fields: { expiredAt: ago(2) } }))) {
    patch(r.a.sch, { status: "Swap Expired" });
    notify(r.a.stu, "Swap request expired", "Your swap request expired when the swap deadline passed.", "swapExpired", "/swaps/mine", { days: 2 });
  }
  if ((r = mkSwap("64-30010", "64-30012", "Completed", { days: 8 }))) {
    const { a, b, doc } = r;
    const ta = tplById.get(sid(a.sch.template)), tb = tplById.get(sid(b.sch.template));
    doc.completedAt = ago(7); doc.completedBy = b.stu._id; doc.destinationTemplate = b.sch.template;
    swapDocs[swapDocs.length - 1].doc = { ...swapDocs[swapDocs.length - 1].doc, completedAt: ago(7), completedBy: b.stu._id, destinationTemplate: b.sch.template };
    patch(a.sch, { template: tb._id, slots: tb.slots, status: "Swap Completed", blockingStep: null });
    patch(b.sch, { template: ta._id, slots: ta.slots, status: "Swap Completed", blockingStep: null });
    notify(a.stu, "Your swap was completed", "Another student completed your group swap. Your schedule has been updated.", "swapCompleted", "/schedule", { days: 7 });
    notify(b.stu, "Swap completed", "You moved into the requested group.", "swapCompleted", "/schedule", { read: true, days: 7 });
  }

  /* ======================= E. slot-change requests =============== */
  const readyScheds = schedules.filter((s) => s.studentType === "advising" && s.status === "Ready for Student Review")
    .sort((x, y) => sid(x.student).localeCompare(sid(y.student)));
  const singleMeetingGroups = (course, type, term) => {
    const all = slotsAll.filter((s) => sid(s.course) === sid(course) && s.type === type && sid(s.term) === sid(term));
    // a section is (lecture group, number): numbers restart inside every lecture group
    const by = new Map();
    const keyOf = (s) => `${s.lectureGroup ?? ""}|${s.groupNumber}`;
    for (const s of all) (by.get(keyOf(s)) ?? by.set(keyOf(s), []).get(keyOf(s))).push(s);
    return [...by.values()].filter((g) => g.length === 1).map((g) => g[0]);
  };
  const wanted = ["Pending", "Approved", "Rejected", "Withdrawn"];
  const slotChangeDocs = [];
  for (const sch of readyScheds) {
    if (!wanted.length) break;
    const stu = userById.get(sid(sch.student));
    const mine = sch.slots.map((x) => slotById.get(sid(x))).filter(Boolean);
    const cand = mine.find((s) => ["Tutorial", "Lab"].includes(s.type) &&
      singleMeetingGroups(s.course, s.type, s.term).some((o) => sid(o) !== sid(s)));
    if (!cand) continue;
    const status = wanted.shift();
    const course = courseById.get(sid(cand.course));
    const base = { _id: oid(), student: stu._id, advisor: stu.assignedAdvisor, term: sch.term, schedule: sch._id, course: cand.course,
      slotType: cand.type, currentSlot: cand._id, status, submittedAt: ago(3),
      note: ["Please move me to an earlier group if possible.", "I would prefer a Sunday slot.", "Clashes with my work hours on that day.", "Preferred group 2."][slotChangeDocs.length] };
    if (status === "Pending") {
      patch(sch, { status: "Change Request Pending", blockingStep: "Pending slot-change request" });
      notify(advisorOf(stu), "Slot-change request submitted", `${stu.fullName} asked to change ${cand.type.toLowerCase()} of ${course.code}.`, "slotChangeSubmitted", "/slot-changes", { days: 3 });
    } else if (status === "Approved") {
      const rest = mine.filter((x) => sid(x) !== sid(cand));
      const repl = singleMeetingGroups(cand.course, cand.type, cand.term)
        .find((o) => sid(o) !== sid(cand) && (o.assignedCount + (slotInc.get(sid(o)) ?? 0)) < o.maxCapacity && !rest.some((x) => overlaps(o, x)));
      if (!repl) { wanted.unshift(status); continue; }
      inc(cand._id, -1); inc(repl._id, 1);
      patch(sch, { slots: sch.slots.map((x) => (sid(x) === sid(cand) ? repl._id : x)) });
      Object.assign(base, { resolvedAt: ago(2), resolvedBy: (advisorOf(stu) ?? coordinator)._id, replacementSlot: repl._id, responseNote: `Moved to ${cand.type.toLowerCase()} group ${repl.groupNumber}.` });
      notify(stu, "Slot-change request approved", `Your ${course.code} ${cand.type.toLowerCase()} moved to group ${repl.groupNumber}.`, "slotChangeApproved", "/schedule", { days: 2 });
    } else if (status === "Rejected") {
      Object.assign(base, { resolvedAt: ago(2), resolvedBy: (advisorOf(stu) ?? coordinator)._id, responseNote: "No seats available in the requested group." });
      notify(stu, "Slot-change request rejected", `Your request for ${course.code} was rejected: no seats available.`, "slotChangeRejected", "/slot-changes", { days: 2 });
    } else {
      Object.assign(base, { resolvedAt: ago(2), resolvedBy: stu._id });
      notify(advisorOf(stu), "Slot-change request withdrawn", `${stu.fullName} withdrew a slot-change request for ${course.code}.`, "slotChangeWithdrawn", "/slot-changes", { read: true, days: 2 });
    }
    slotChangeDocs.push(base);
    out.slotChanges.push(`${status}: ${stu.studentId} ${course.code} ${cand.type}`);
  }
  if (wanted.length) warn(`slot-change states not created: ${wanted.join(", ")}`);

  /* ======================= F. extra hours ======================== */
  const history = new Map();
  const hist = async (stu) => history.get(sid(stu)) ?? history.set(sid(stu), await getStudentAcademicHistory(stu._id)).get(sid(stu));
  const passedCodes = async (stu) => new Set((await AcademicRecord.find({ student: stu._id, status: "passed" }).select("courseCode").lean()).map((r) => r.courseCode));
  const scheduleHours = (sch) => sch.courses.reduce((n, c) => n + courseById.get(sid(c)).creditHours, 0);
  const graduatingIds = new Set(["64-20033"]); // students with an Accepted graduation plan (section I)

  async function extraItem(stu, sch, desiredHours) {
    const passed = await passedCodes(stu);
    const inSched = new Set((sch?.courses ?? []).map((c) => courseById.get(sid(c)).code));
    const fresh = courseDocs.filter((c) => stu.major && c.curriculum.some((e) => e.major === stu.major && e.semester === stu.currentSemester)
      && !inSched.has(c.code) && !passed.has(c.code))[0];
    const course = fresh ?? courseDocs.find((c) => c.courseType === "elective" && !inSched.has(c.code));
    const repeated = false;
    const hours = Math.max(1, Math.min(desiredHours, course.creditHours));
    const pricePerHour = repeated ? 1000 : 800;
    return { course, item: { courseCode: course.code, courseName: course.name, hours, repeated, pricePerHour, subtotal: hours * pricePerHour } };
  }

  const extraDocs = [], finDocs = [];
  const addRequest = async (id, kind) => {
    const stu = S.get(id);
    if (!stu) { warn(`extra-hours: ${id} missing`); return; }
    const sch = schedByStudent.get(sid(stu));
    const graduating = graduatingIds.has(id);
    const A = allowanceFor(stu);
    const cap = graduating ? 34 - A : 3;
    const { course, item } = await extraItem(stu, sch, graduating ? 4 : 3);
    const total = item.subtotal;
    const reqId = oid();
    const advisor = advisorOf(stu) ?? coordinator;
    const doc = {
      _id: reqId, student: stu._id, advisor: advisor._id, items: [item], requestedHours: item.hours, totalCost: total,
      note: "Needed to complete the semester plan.",
      eligibility: { probation: false, graduatingWithinOneYear: graduating, standardAllowance: A, maxExtraHours: cap, totalHoursAfter: (sch ? scheduleHours(sch) : 0) + item.hours },
      decision: "pending", settlementStatus: "notAvailable", createdAt: ago(10), updatedAt: ago(10),
      ...(sch ? { term: sch.term, schedule: sch._id } : {}),
    };
    const approve = (days) => Object.assign(doc, { decision: "approved", decidedBy: coordinator._id, decidedAt: ago(days), createdAt: ago(days + 1), decisionNote: "Eligibility and cost confirmed.", settlementStatus: "awaitingPaymentChoice" });
    const activate = (days) => {
      doc.activation = { schedule: sch?._id, extraHoursApplied: item.hours, appliedAt: ago(days), addedCourses: [{ course: course._id, courseCode: course.code, creditHours: item.hours }], alreadyPresent: [] };
      if (sch && !sch.courses.some((c) => sid(c) === sid(course))) patch(sch, { courses: [...(schedPatch.get(sid(sch))?.courses ?? sch.courses), course._id] });
    };
    const fin = (fields) => finDocs.push({ student: stu._id, requestReference: String(reqId), amount: total, origin: "payment", ...fields, createdAt: fields.occurredAt, updatedAt: fields.occurredAt });
    const tag = `${id} ${kind}`;
    switch (kind) {
      case "pending":
        if (sch) patch(sch, { status: "Pending Approval", blockingStep: "Coordinator approval pending" });
        notifyStaffRole("coordinator", "Extra-hours request requires action", `${stu.fullName} (${id}) has an extra-hours request awaiting a decision.`, "extraHoursSubmitted", "/extra-hours", { days: 10 });
        break;
      case "rejected":
        Object.assign(doc, { decision: "rejected", decidedBy: coordinator._id, decidedAt: ago(8), createdAt: ago(9), decisionNote: "Student can complete the semester within the standard allowance." });
        notify(advisor, "Extra-hours request rejected", `The request for ${stu.fullName} was rejected.`, "extraHoursRejected", "/extra-hours", { days: 8 });
        break;
      case "withdrawn":
        Object.assign(doc, { decision: "withdrawn", withdrawnAt: ago(9), withdrawnBy: advisor._id });
        break;
      case "awaitingChoice":
        approve(6);
        if (sch) patch(sch, { status: "Awaiting Payment Choice", blockingStep: "Student to choose how to pay for the extra hours" });
        notify(stu, "Extra hours approved", `Your ${item.hours} extra hours were approved (EGP ${total}). Choose how to pay.`, "extraHoursApproved", "/extra-hours", { days: 6 });
        break;
      case "deferred":
        approve(7);
        Object.assign(doc, { settlementOption: "nextInstallment", settlementStatus: "deferredToNextInstallment" });
        doc.deferredConfirmation = { deferredChargeReference: `DEF-${String(reqId).slice(-6).toUpperCase()}`, installmentLabel: "Next university installment", amount: total, confirmedAt: ago(5) };
        activate(5);
        fin({ settlementOption: "deferred", deferredChargeReference: doc.deferredConfirmation.deferredChargeReference, installmentLabel: "Next university installment", occurredAt: ago(5), status: "deferred" });
        if (sch) patch(sch, { status: "Deferred to Next Installment", blockingStep: "Deferred charge added to the next installment" });
        notify(stu, "Deferred charge confirmed", `EGP ${total} will be added to your next installment.`, "extraHoursDeferred", "/extra-hours", { days: 5 });
        break;
      case "deferredCancelled":
        approve(12);
        Object.assign(doc, { settlementOption: "nextInstallment", settlementStatus: "cancelled" });
        doc.deferredConfirmation = { deferredChargeReference: `DEF-${String(reqId).slice(-6).toUpperCase()}`, installmentLabel: "Next university installment", amount: total, confirmedAt: ago(11) };
        fin({ settlementOption: "deferred", deferredChargeReference: doc.deferredConfirmation.deferredChargeReference, installmentLabel: "Next university installment", occurredAt: ago(11), status: "cancelled", reversedAt: ago(4), reversalNote: "Request cancelled; deferred charge removed from the installment.", reversedBy: coordinator._id });
        notify(stu, "Deferred charge cancelled", "The unpaid deferred charge was removed from your next installment.", "extraHoursCancelled", "/extra-hours", { days: 4 });
        break;
      case "walletPaid": {
        approve(6); Object.assign(doc, { settlementOption: "payNow", settlementStatus: "paid", paymentMethod: "wallet", paidAt: ago(5) });
        activate(5);
        walletTx(stu, "debit", total, "Extra-hours payment", { relatedType: "extraHoursRequest", relatedId: reqId }, 5);
        fin({ settlementOption: "wallet", transactionReference: `WAL-${String(reqId).slice(-8).toUpperCase()}`, occurredAt: ago(5), status: "paid" });
        notify(stu, "Payment received", `EGP ${total} was paid from your wallet.`, "extraHoursPaid", "/extra-hours", { read: true, days: 5 });
        break; }
      case "gatewayPaid":
        approve(6); Object.assign(doc, { settlementOption: "payNow", settlementStatus: "paid", paymentMethod: "gateway", paidAt: ago(5) });
        doc.gatewayAttempt = { reference: `REF-${String(reqId).slice(-8).toUpperCase()}`, intentionId: `int_${String(reqId).slice(-8)}`, orderId: `ord_${String(reqId).slice(-8)}`, transactionId: `txn_${String(reqId).slice(-8)}`, amountPiastres: total * 100, currency: "EGP", outcome: "verified", verifiedAt: ago(5) };
        doc.settledCapture = { reference: doc.gatewayAttempt.reference, orderId: doc.gatewayAttempt.orderId, transactionId: doc.gatewayAttempt.transactionId, amountPiastres: total * 100, currency: "EGP", capturedAt: ago(5) };
        activate(5);
        fin({ settlementOption: "gateway", transactionReference: doc.gatewayAttempt.transactionId, occurredAt: ago(5), status: "paid" });
        notify(stu, "Payment received", `EGP ${total} was paid through the payment gateway.`, "extraHoursPaid", "/extra-hours", { days: 5 });
        break;
      case "gatewayFailed":
        approve(5); Object.assign(doc, { settlementOption: "payNow", settlementStatus: "failed", paymentMethod: "gateway" });
        doc.gatewayAttempt = { reference: `REF-${String(reqId).slice(-8).toUpperCase()}`, intentionId: `int_${String(reqId).slice(-8)}`, orderId: `ord_${String(reqId).slice(-8)}`, transactionId: `txn_${String(reqId).slice(-8)}`, amountPiastres: total * 100, currency: "EGP", outcome: "failed", failedAt: ago(4) };
        fin({ settlementOption: "gateway", transactionReference: doc.gatewayAttempt.transactionId, occurredAt: ago(4), status: "failed" });
        if (sch) patch(sch, { status: "Awaiting Payment Choice", blockingStep: "Payment failed; student to retry" });
        notify(stu, "Payment failed", "Your gateway payment failed. You can retry the payment.", "extraHoursPaymentFailed", "/extra-hours", { days: 4 });
        break;
      case "refunded": {
        approve(14); Object.assign(doc, { settlementOption: "payNow", settlementStatus: "refunded", paymentMethod: "wallet", paidAt: ago(13) });
        walletTx(stu, "debit", total, "Extra-hours payment", { relatedType: "extraHoursRequest", relatedId: reqId }, 13);
        walletTx(stu, "credit", total, "Refund: cancelled extra-hours request", { relatedType: "extraHoursRequest", relatedId: reqId }, 3);
        fin({ settlementOption: "wallet", transactionReference: `WAL-${String(reqId).slice(-8).toUpperCase()}`, occurredAt: ago(13), status: "refunded", reversedAt: ago(3), reversalNote: "Request cancelled; refunded to wallet.", reversedBy: coordinator._id });
        notify(stu, "Refund issued", `EGP ${total} was refunded to your wallet.`, "extraHoursRefunded", "/wallet", { days: 3 });
        break; }
      default: throw new Error(kind);
    }
    extraDocs.push(doc);
    out.extra.push(`${tag}: EGP ${total}`);
  };

  // wallet opening balances (history for every student that has money)
  // Opening balances come from the roster (not the database), so re-running this script never
  // starts from a balance that an earlier run already changed.
  const rosterWallet = new Map(roster.map((r) => [r.studentId, r.walletBalance ?? 0]));
  for (const stu of users.filter((u) => rosterWallet.get(u.studentId) > 0)) walletTx(stu, "credit", rosterWallet.get(stu.studentId), "Opening balance", null, 40);
  const refundStu = S.get("64-20001");
  if (refundStu && (rosterWallet.get("64-20001") ?? 0) === 0) walletTx(refundStu, "credit", 5000, "Opening balance", null, 40);

  for (const [id, kind] of [["64-20008", "pending"], ["64-20018", "rejected"], ["64-20022", "withdrawn"], ["64-20012", "awaitingChoice"],
    ["64-20015", "deferred"], ["64-20003", "deferredCancelled"], ["64-20023", "walletPaid"], ["64-20033", "gatewayPaid"],
    ["64-20005", "gatewayFailed"], ["64-20001", "refunded"]]) await addRequest(id, kind);

  /* ======================= G. mandatory-course removal =========== */
  const removalDocs = [];
  const addRemoval = (id, courseCode, reasonType, status, reason, related) => {
    const stu = S.get(id); if (!stu) return;
    const advisor = advisorOf(stu) ?? coordinator;
    const c = courseByCode.get(courseCode);
    const doc = { student: stu._id, advisor: advisor._id, courseCode, courseName: c?.name, reasonType, ...(related ? { relatedCourseCode: related } : {}), reason, status, createdAt: ago(6), updatedAt: ago(6) };
    if (status !== "pending") Object.assign(doc, { decidedBy: coordinator._id, decidedAt: ago(4), decisionNote: status === "approved" ? "Approved: course removed from the mandatory list." : "Rejected: the course stays mandatory." });
    if (status === "approved") {
      const sch = schedByStudent.get(sid(stu));
      if (sch && c) {
        patch(sch, { mandatoryCourses: sch.mandatoryCourses.filter((x) => sid(x) !== sid(c)), courses: (schedPatch.get(sid(sch))?.courses ?? sch.courses).filter((x) => sid(x) !== sid(c)) });
      }
    }
    if (status === "pending") notifyStaffRole("coordinator", "Mandatory-course removal requires action", `${stu.fullName} (${id}): removal of ${courseCode}.`, "mandatoryRemovalSubmitted", "/mandatory-removals", { days: 6 });
    else notify(advisor, `Removal request ${status}`, `${courseCode} for ${stu.fullName}: ${status}.`, `mandatoryRemoval${status === "approved" ? "Approved" : "Rejected"}`, "/mandatory-removals", { days: 4 });
    removalDocs.push(doc);
    out.removals.push(`${status}: ${id} ${courseCode} (${reasonType})`);
  };
  addRemoval("64-20015", "MATH 301", "incorrect_first_makeup", "pending", "Student is eligible for the first makeup, so MATH 301 should not be mandatory yet.");
  addRemoval("64-20023", "DMET 602", "incorrect_second_makeup", "approved", "Only one failed course: second makeup is available.");
  addRemoval("64-20012", "MATH 401", "incorrect_first_makeup", "approved", "First makeup still available for MATH 401.");
  addRemoval("64-20034", "CSEN 901", "deferral_over_157_hours", "pending", "Student completed more than 157 hours; deferral requested.");
  addRemoval("64-20006", "PHYSt 301", "deferral_restricted_pair", "rejected", "PHYSt 301 is a restricted Physics course and is deferred.");

  /* ======================= H. exit exams ========================= */
  const exitDocs = [];
  for (const [id, status] of [["64-20031", "Pending"], ["64-20036", "Approved"], ["64-20037", "Rejected"]]) {
    const stu = S.get(id); if (!stu) continue;
    const failed = await findRemainingFailedCourses(stu._id, await hist(stu));
    if (failed.length !== 1) { warn(`exit exam ${id}: ${failed.length} remaining failed courses (needs exactly 1)`); continue; }
    const code = failed[0].code;
    const advisor = advisorOf(stu);
    const doc = { student: stu._id, advisor: advisor._id, course: courseByCode.get(code)._id, courseCode: code,
      reason: `${code} is offered only in ${failed[0].offeringSeason.join("/") || "one season"} and cannot be repeated before graduation.`,
      status, active: status !== "Rejected", submittedAt: ago(9), createdAt: ago(9), updatedAt: ago(9) };
    if (status !== "Pending") Object.assign(doc, { decidedAt: ago(6), decidedBy: coordinator._id, responseNote: status === "Approved" ? "Approved: the course will be replaced by an exit exam." : "Rejected: place the course in the next term." });
    exitDocs.push(doc);
    out.exits.push(`${status}: ${id} ${code}`);
    if (status === "Pending") notifyStaffRole("coordinator", "Exit-exam request requires review", `${stu.fullName} (${id}) has an exit-exam request for ${code}.`, "exitExamSubmitted", "/exit-exams", { days: 9 });
    else { notify(stu, `Exit-exam request ${status.toLowerCase()}`, `Your exit-exam request for ${code} was ${status.toLowerCase()}.`, `exitExam${status}`, "/exit-exams", { days: 6 }); }
  }

  /* ======================= I. graduation plans =================== */
  const planDocs = [];
  const approvedExit = new Map(exitDocs.filter((d) => d.status === "Approved").map((d) => [sid(d.student), d.courseCode]));
  async function buildPlan(stu, { partial = false } = {}) {
    const h = await hist(stu);
    const A = allowanceFor(stu);
    const limitFor = (t) => (t.season === "Summer" ? Math.min(10, A) : A);
    const placed = new Map(); const hoursBy = new Map(planTerms.map((t) => [sid(t), 0])); const termIdx = new Map();
    const satisfied = new Set([...h.completed, ...h.current].map((c) => c.code));
    const rem = [...h.remaining].filter((c) => c.code !== approvedExit.get(sid(stu))).sort((a, b) => (a.semester ?? 0) - (b.semester ?? 0) || a.code.localeCompare(b.code));
    const place = (c) => {
      for (const t of planTerms) {
        const i = planTerms.indexOf(t);
        if (c.offeringSeason?.length && !c.offeringSeason.includes(t.season)) continue;
        if (hoursBy.get(sid(t)) + c.creditHours > limitFor(t)) continue;
        if ((c.prerequisites ?? []).some((p) => !satisfied.has(p) && (!termIdx.has(p) || termIdx.get(p) >= i))) continue;
        placed.set(c.code, t); hoursBy.set(sid(t), hoursBy.get(sid(t)) + c.creditHours); termIdx.set(c.code, i); return true;
      }
      return false;
    };
    let complete = true;
    for (const c of rem) if (!place(c)) complete = false;
    const electives = (h.electives?.options ?? []).slice(0, h.electives?.remainingCount ?? 0);
    for (const c of electives) if (!place({ ...c, offeringSeason: ["Winter", "Spring"], prerequisites: [] })) complete = false;
    let entries = [...placed.entries()];
    if (partial) entries = entries.slice(0, Math.ceil(entries.length / 2));
    return { entries, complete: complete && !partial };
  }
  const planCases = [
    ["64-20027", "Draft", true, "private draft, half placed"],
    ["64-20031", "Draft", false, "private draft awaiting exit-exam decision"],
    ["64-20032", "Submitted", false, "submitted, awaiting Coordinator"],
    ["64-20036", "Submitted", false, "submitted with exit-exam course unplaced"],
    ["64-20033", "Accepted", false, "accepted (visible to student)"],
    ["64-20034", "Rejected", false, "rejected, back to Draft"],
  ];
  for (const [id, want, partial, label] of planCases) {
    const stu = S.get(id); if (!stu) continue;
    const advisor = advisorOf(stu) ?? coordinator;
    const { entries, complete } = await buildPlan(stu, { partial });
    let status = want === "Rejected" ? "Draft" : want;
    if ((status === "Submitted" || status === "Accepted" || want === "Rejected") && !complete) { warn(`plan ${id}: could not place every course; saved as Draft (${label})`); status = "Draft"; }
    const assignments = entries.map(([code, t]) => ({ course: courseByCode.get(code)._id, courseCode: code, term: t._id }));
    const hs = [{ action: "Created", by: advisor._id, at: ago(12) }];
    const doc = { student: stu._id, advisor: advisor._id, assignments, status, history: hs, createdAt: ago(12), updatedAt: ago(2) };
    if (want === "Rejected" && status === "Draft" && complete) {
      hs.push({ action: "Submitted", by: advisor._id, at: ago(9) }, { action: "Rejected", by: coordinator._id, at: ago(6), note: "Move CSEN 901 earlier and resubmit." });
      Object.assign(doc, { submittedAt: ago(9), decidedAt: ago(6), decidedBy: coordinator._id, decision: "Rejected", responseNote: "Move CSEN 901 earlier and resubmit." });
      notify(advisor, "Graduation plan rejected", `The plan for ${stu.fullName} was returned as a draft.`, "graduationPlanRejected", "/graduation-plans", { days: 6 });
    } else if (status === "Submitted" || status === "Accepted") {
      hs.push({ action: "Submitted", by: advisor._id, at: ago(9) });
      doc.submittedAt = ago(9);
      notifyStaffRole("coordinator", "Graduation plan submitted", `A graduation plan for ${stu.fullName} (${id}) needs a decision.`, "graduationPlanSubmitted", "/graduation-plans", { days: 9, read: status === "Accepted" });
      if (status === "Accepted") {
        hs.push({ action: "Accepted", by: coordinator._id, at: ago(5), note: "Student can graduate within one year." });
        Object.assign(doc, { decidedAt: ago(5), decidedBy: coordinator._id, decision: "Accepted", responseNote: "Student can graduate within one year." });
        notify(stu, "Graduation plan accepted", "Your graduation plan was accepted. You can view it now.", "graduationPlanAccepted", "/graduation-plan", { days: 5 });
      }
    }
    planDocs.push(doc);
    out.plans.push(`${status}${want === "Rejected" ? " (previously rejected)" : ""}: ${id}, ${assignments.length} courses`);
  }

  /* ======================= J. scheduling preferences ============= */
  const prefDocs = [];
  const prefDefs = {
    "64-20002": { preferredDays: ["Sunday", "Monday"], desiredDaysOff: ["Thursday"], avoidedTimeRanges: [{ start: "08:15", end: "09:45" }], priorityOrder: ["desiredDaysOff", "avoidedTimeRanges", "preferredDays"], note: "I commute, so I'd like Thursday off and no 8:15 starts." },
    "64-20007": { preferredTimeRanges: [{ start: "10:00", end: "15:15" }], preferredGroups: [2], priorityOrder: ["preferredGroups", "preferredTimeRanges"] },
    "64-20011": { avoidedDays: ["Saturday"], preferredDays: ["Tuesday", "Wednesday"], priorityOrder: ["avoidedDays", "preferredDays"], note: "Part-time job on Saturdays." },
    "64-20016": { note: "No specific preference, any valid schedule is fine." },
    "64-20020": { preferredGroups: [1], desiredDaysOff: ["Saturday", "Thursday"], priorityOrder: ["desiredDaysOff", "preferredGroups"] },
    "64-20006": { preferredDays: ["Sunday"], priorityOrder: ["preferredDays"] },
    "64-20029": { avoidedTimeRanges: [{ start: "15:45", end: "17:15" }], avoidedDays: ["Wednesday"], priorityOrder: ["avoidedTimeRanges", "avoidedDays"] },
    "64-20034": { preferredTimeRanges: [{ start: "08:15", end: "11:30" }], desiredDaysOff: ["Wednesday"], preferredGroups: [1, 2], priorityOrder: ["desiredDaysOff", "preferredTimeRanges", "preferredGroups"], note: "Early classes preferred." },
    "64-20008": { preferredDays: ["Monday", "Tuesday"], priorityOrder: ["preferredDays"] },
    "64-20014": { desiredDaysOff: ["Thursday"], priorityOrder: ["desiredDaysOff"] },
  };
  for (const [id, p] of Object.entries(prefDefs)) {
    const stu = S.get(id); if (!stu) continue;
    prefDocs.push({ student: stu._id, term: termOf(stu)._id, ...p, createdAt: ago(15), updatedAt: ago(8) });
    out.prefs.push(id);
  }

  /* ======================= L. full / nearly-full slots =========== */
  const csen301 = courseByCode.get("CSEN 301");
  const fullNote = [];
  if (csen301) {
    for (const [group, target] of [[4, "full"], [3, "one seat left"]]) {
      for (const s of slotsAll.filter((x) => sid(x.course) === sid(csen301) && sid(x.term) === sid(T.winter) && x.type !== "Lecture" && x.lectureGroup === 1 && x.groupNumber === group)) {
        const goal = target === "full" ? s.maxCapacity : s.maxCapacity - 1;
        const cur = s.assignedCount + (slotInc.get(sid(s)) ?? 0);
        if (cur < goal) inc(s._id, goal - cur);
      }
      fullNote.push(`CSEN 301 lecture group 1, tutorial/lab ${group} (Winter 2026/2027): ${target}`);
    }
  }

  /* ======================= M. removed advisor's history ========== */
  const rana = staff.find((u) => u.email === "rana.ezzat@guc.edu.eg");
  const ranaStu = S.get("64-20017");
  const ranaSch = ranaStu && schedByStudent.get(sid(ranaStu));

  /* ======================= generic notifications ================= */
  for (const stu of users.filter((u) => u.role === "student" && u.assignedAdvisor && u.advisingReason)) {
    notify(stu, "Advisor assigned", `${advisorOf(stu)?.fullName} is now your advisor.`, "advisorAssigned", "/profile", { read: true, days: 30 });
    notify(advisorOf(stu), "New advising student assigned", `${stu.fullName} (${stu.studentId}) was assigned to you.`, "studentAssigned", "/students", { read: true, days: 30 });
  }
  for (const stu of users.filter((u) => u.studentType === "advising" && u.consecutiveProbationSemesters >= 2)) {
    notify(stu, "Probation warning", "You have been on probation for two consecutive semesters. Leave probation next semester to avoid termination.", "probationWarning", "/profile", { days: 20 });
  }
  for (const sch of schedules.filter((s) => s.studentType === "advising")) {
    const stu = userById.get(sid(sch.student));
    if (sch.status === "Ready for Student Review") notify(stu, "Schedule ready for your review", "Your advisor marked your schedule Ready for Student Review.", "scheduleReady", "/schedule", { days: 4 });
    if (sch.status === "Processed") notify(stu, "Schedule processed", "Your schedule was processed. You can view and download it.", "scheduleProcessed", "/schedule", { read: true, days: 9 });
  }
  for (const sch of schedules.filter((s) => s.studentType === "normal")) notify(userById.get(sid(sch.student)), "Schedule assigned", "You were assigned to a standard schedule group.", "scheduleAssigned", "/schedule", { read: true, days: 14 });
  notify(rana, "Removed from the advising system", "You were removed from the advising system by the Coordinator.", "advisorRemoved", "/profile", { read: true, days: 25 });
  notify(admin, "New term created", "Summer 2026/2027 was created.", "termCreated", "/terms", { read: true, days: 2 });

  /* ======================= summary / write ======================= */
  console.log(log.join("\n"));
  for (const [k, v] of Object.entries(out)) if (v.length) console.log(`\n${k} (${v.length}):\n  ${v.join("\n  ")}`);
  console.log(`\nslots: ${fullNote.join("; ")}`);
  console.log(`notifications: ${notes.length}, wallet transactions: ${[...wallet.values()].reduce((n, w) => n + w.txs.length, 0)}, financial records: ${finDocs.length}`);

  if (!WRITE) { console.log("\nPlan only; re-run with --write."); }
  else {
    if (RESET) {
      await Promise.all(EXTRA_COLLECTIONS.map((M) => M.deleteMany({})));
      await Notification.deleteMany(ownNotifications);
      await WalletTransaction.deleteMany({ student: { $in: users.filter((u) => /^64-(20|30)\d{3}$/.test(u.studentId ?? "")).map((u) => u._id) } });
    }
    await SwapRequest.insertMany(swapDocs.map((x) => x.doc));
    await SlotChangeRequest.insertMany(slotChangeDocs);
    await ExtraHoursRequest.insertMany(extraDocs);
    await ExtraHoursFinancialRecord.insertMany(finDocs);
    await MandatoryRemovalRequest.insertMany(removalDocs);
    await ExitExamRequest.insertMany(exitDocs);
    await GraduationPlan.insertMany(planDocs);
    await SchedulingPreference.insertMany(prefDocs);
    const txs = [...wallet.values()].flatMap((w) => w.txs);
    if (txs.length) await WalletTransaction.collection.insertMany(txs);
    await User.bulkWrite([...wallet.entries()].map(([id, w]) => ({ updateOne: { filter: { _id: new mongoose.Types.ObjectId(id) }, update: { $set: { walletBalance: w.balance } } } })));
    if (notes.length) await Notification.collection.insertMany(notes);
    if (slotInc.size) await Slot.bulkWrite([...slotInc.entries()].map(([id, d]) => ({ updateOne: { filter: { _id: new mongoose.Types.ObjectId(id) }, update: { $inc: { assignedCount: d } } } })));
    if (schedPatch.size) await StudentSchedule.bulkWrite([...schedPatch.entries()].map(([id, p]) => ({ updateOne: { filter: { _id: new mongoose.Types.ObjectId(id) }, update: { $set: p } } })));
    // 20030's reopened schedule uses the sheet's "Reopened" status
    const s30 = S.get("64-20030"); const sch30 = s30 && schedByStudent.get(sid(s30));
    if (sch30 && sch30.status === "Draft" && sch30.version > 1) await StudentSchedule.updateOne({ _id: sch30._id }, { $set: { status: "Reopened" } });
    // a processed schedule handled by the advisor who was later removed from the system
    if (rana && ranaSch?.status === "Processed") {
      await StudentSchedule.updateOne({ _id: ranaSch._id }, { $set: { processedBy: rana._id } });
      await ScheduleActivity.updateMany({ schedule: ranaSch._id }, { $set: { actor: rana._id, actorRole: "advisor" } });
      await ScheduleHistory.updateMany({ student: ranaStu._id }, { $set: { performedBy: rana._id } });
    }
    // CSV samples for the course import (Req 128)
    const dir = path.join(here, "testdata"); fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(path.join(dir, "courses_import_valid.csv"),
      ["code,name,creditHours,courseType,curriculum,offeringSeason,prerequisites,lectureHours,tutorialHours,labHours",
        "CSEN 801,Special Topics in Computing,4,core,both:8,Spring,CSEN 301,2,2,0",
        "ELEC 011,Quantum Computing,4,elective,both:9,Winter;Spring,CSEN 301,2,2,0",
        "MATH 103,Maths (updated name),8,core,both:1,Winter,,4,4,0"].join("\n") + "\n");
    fs.writeFileSync(path.join(dir, "courses_import_invalid.csv"),
      ["code,name,creditHours,courseType,curriculum,offeringSeason,prerequisites,lectureHours,tutorialHours,labHours",
        "CSEN 802,Missing Prerequisite,4,core,both:8,Spring,NOPE 999,2,2,0",
        "CSEN 803,Bad Season,4,core,both:8,Autumn,,2,2,0",
        "CSEN 804,Bad Type,4,wrong,both:8,Spring,,2,2,0",
        "CSEN 805,Bad Semester,4,core,both:12,Spring,,2,2,0",
        "CSEN 805,Duplicate In File,4,core,both:8,Spring,,2,2,0",
        ",No Code,4,core,both:8,Spring,,2,2,0"].join("\n") + "\n");
    console.log("\nApplied. CSV samples written to backend/seed/testdata/.");
  }
} finally {
  await mongoose.disconnect();
}
