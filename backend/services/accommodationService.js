import mongoose from "mongoose";

import AccommodationRequest, { CONDITIONS, NEEDS } from "../models/AccommodationRequest.js";
import AcademicTerm from "../models/AcademicTerm.js";
import DocumentCounter from "../models/DocumentCounter.js";
import User from "../models/User.js";
import { agentCard, analyzeExcuse } from "./agents.js";
import { scheduleCheck } from "./accessibilityService.js";
import { AiUnavailableError } from "./aiService.js";
import { createNotification, notifyRole } from "./notificationService.js";

/*
| Accessibility feature, step 2: special arrangements for a student with a medical reason.
| A planned request is made before the swap deadline and covers the term. An emergency request can be made at any
| time and covers only the dates of the excuse. The student's advisor decides first, then the Coordinator. In an
| emergency the Coordinator may grant it straight away, and the advisor is told.
*/

export class AccommodationError extends Error {
  constructor(status, code, message) {
    super(message);
    this.status = status;
    this.code = code;
  }
}
const fail = (status, code, message) => {
  throw new AccommodationError(status, code, message);
};

const MAX_EMERGENCY_DAYS = 120;
const MAX_DAYS_AHEAD = 60;
const MAX_FILE = 3 * 1024 * 1024;
const FILE_TYPES = ["application/pdf", "image/jpeg", "image/png"];
const day = (iso) => new Date(iso).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" });
// The one rule set for the dates of an emergency, used when the excuse is read and again when the request is sent
export function checkDates(startIso, endIso, now = new Date()) {
  const start = new Date(startIso);
  const end = new Date(endIso);
  const today = new Date(now.toDateString());
  const issues = [];
  if (Number.isNaN(+start) || Number.isNaN(+end)) return { ok: false, days: 0, issues: ["Choose the first and last day of the excuse."] };
  const days = Math.round((end - start) / 86400000) + 1;
  if (end < start) issues.push("The last day is before the first day.");
  else {
    if (end < today) issues.push(`The excuse ended on ${day(end)}, so it can no longer be used.`);
    if (days > MAX_EMERGENCY_DAYS) issues.push(`It covers ${days} days, and an emergency request can cover at most ${MAX_EMERGENCY_DAYS}.`);
    if ((start - today) / 86400000 > MAX_DAYS_AHEAD) issues.push(`It only starts on ${day(start)}. Send the request closer to that date (within ${MAX_DAYS_AHEAD} days).`);
  }
  return { ok: issues.length === 0, days, issues };
}

const NEED_LABEL = { stepFree: "Step-free routes and entrances", lift: "A building with a lift", shortWalks: "Short walks between classes" };
const link = (id) => `/accommodations/${id}`;

export const options = () => ({ conditions: CONDITIONS, needs: NEEDS.map((key) => ({ key, label: NEED_LABEL[key] })) });

async function nextId() {
  const year = new Date().getFullYear();
  const c = await DocumentCounter.findOneAndUpdate({ name: `accommodation-${year}` }, { $inc: { seq: 1 } }, { upsert: true, returnDocument: "after" });
  return `ACC-${year}-${String(c.seq).padStart(4, "0")}`;
}

export function view(r, student) {
  const today = new Date();
  const active = r.status === "Approved" && new Date(r.startDate) <= today && new Date(r.endDate) >= today;
  const ended = r.status === "Approved" && new Date(r.endDate) < today;
  return {
    id: String(r._id),
    requestId: r.requestId,
    kind: r.kind,
    condition: r.condition,
    needs: r.needs.map((k) => ({ key: k, label: NEED_LABEL[k] })),
    details: r.details,
    startDate: r.startDate,
    endDate: r.endDate,
    status: r.status,
    shownStatus: ended ? "Ended" : active ? "Active" : r.status === "Approved" ? "Approved" : r.status,
    awaiting: r.status === "Pending" ? r.awaiting : null,
    provisional: r.provisional,
    submittedAt: r.submittedAt,
    hasEvidence: Boolean(r.evidence?.fileName),
    evidenceName: r.evidence?.fileName ?? "",
    approvals: r.approvals,
    ...(student ? { studentName: student.fullName, studentId: student.studentId, studentRef: String(student._id), studentType: student.studentType } : {}),
  };
}

async function currentTerm(now = new Date()) {
  const term = await AcademicTerm.findOne({ termStart: { $lte: now }, termEnd: { $gte: now } }).sort({ termStart: -1 }).lean();
  if (!term) fail(409, "NO_TERM", "There is no academic term running right now.");
  return term;
}

/* ------------------------------------------------------------------------------------ the Medical Excuse Analyst */

function checkFile(file) {
  if (!file) fail(400, "FILE_REQUIRED", "Upload the medical excuse. A request cannot be sent without it.");
  if (!FILE_TYPES.includes(file.mimetype)) fail(400, "INVALID_FILE", "Upload a PDF, JPG or PNG file.");
  if (file.size > MAX_FILE) fail(400, "FILE_TOO_BIG", "The file must be 3 MB or smaller.");
}

const iso = (d) => new Date(d).toISOString().slice(0, 10);

// A request cannot be approved when the excuse has no medical stamp or is not a medical document
// A reading made by an older assistant is not trusted: it has to be analyzed again
const reading = (r) => (r.agentReading?.agent === "verity" ? r.agentReading : null);

export function approvalBlock(r) {
  const a = reading(r);
  if (!a) return null;
  if (!a.readable) return "The analyst could not read this as a medical document, so it cannot be approved.";
  if (a.stampPresent === false) return "The excuse has no medical stamp, so it cannot be approved. Reject it and tell the student why.";
  if (a.matchesStudent === false) return "The dates in the excuse do not match the dates the student entered, so it cannot be approved. Reject it and tell the student why.";
  return null;
}

async function runAnalysis(r) {
  const full = await AccommodationRequest.findById(r._id).select("+evidence.data").lean();
  if (!full?.evidence?.data) return null;
  const raw = await analyzeExcuse({ buffer: Buffer.from(full.evidence.data.buffer ?? full.evidence.data), mimetype: full.evidence.mime });
  const emergency = r.kind === "emergency";
  const check = raw.found && emergency ? checkDates(raw.startDate, raw.endDate) : null;
  const reading = {
    ...raw,
    agent: "verity",
    accepted: check ? check.ok : undefined,
    issues: check?.issues ?? [],
    days: raw.found ? Math.round((new Date(raw.endDate) - new Date(raw.startDate)) / 86400000) + 1 : undefined,
    matchesStudent: emergency && raw.found ? raw.startDate === iso(r.startDate) && raw.endDate === iso(r.endDate) : undefined,
    analyzedAt: new Date(),
  };
  await AccommodationRequest.updateOne({ _id: r._id }, { agentReading: reading });
  return reading;
}

const analysisView = (reading) => ({ ...reading, agent: agentCard("verity") });

// Runs only when a reviewer presses Analyze. The answer is kept, so the file is read once.
export async function analyze(user, id, { force = false } = {}) {
  const r = mongoose.isValidObjectId(id) ? await AccommodationRequest.findById(id) : null;
  if (!r || user.role === "student" || !(await access(user, r)).see) fail(404, "NOT_FOUND", "That request does not exist.");
  if (reading(r) && !force) return { analysis: analysisView(r.agentReading.toObject()), approvalBlock: approvalBlock(r) };
  try {
    const reading = await runAnalysis(r);
    if (!reading) return { analysis: null, approvalBlock: null };
    r.agentReading = reading;
    return { analysis: analysisView(reading), approvalBlock: approvalBlock(r) };
  } catch (error) {
    if (error instanceof AiUnavailableError) return { analysis: { agent: agentCard("verity"), unavailable: true }, approvalBlock: null };
    throw error;
  }
}

/* ------------------------------------------------------------------------------------ student */

export async function submit(user, body, file) {
  if (user.role !== "student") fail(403, "FORBIDDEN", "Only students can ask for special arrangements.");
  const kind = body.kind;
  if (!["planned", "emergency"].includes(kind)) fail(400, "INVALID_KIND", "Choose planned or emergency.");
  if (body.condition === undefined || body.condition === "") body = { ...body, condition: "Other medical reason" };
  if (!CONDITIONS.includes(body.condition)) fail(400, "INVALID_CONDITION", "Choose the reason from the list.");
  const needs = [].concat(body.needs ?? []).filter(Boolean);
  if (!needs.length || needs.some((n) => !NEEDS.includes(n))) fail(400, "INVALID_NEEDS", "Choose at least one thing you need.");
  const details = String(body.details ?? "").trim();
  if (details.length < 10) fail(400, "DETAILS_TOO_SHORT", "Tell us a little more (at least 10 characters).");
  if (details.length > 1000) fail(400, "DETAILS_TOO_LONG", "Keep the explanation under 1000 characters.");

  const term = await currentTerm();
  const now = new Date();
  let startDate;
  let endDate;
  if (kind === "planned") {
    if (now > term.swapDeadline) fail(409, "AFTER_SWAP_DEADLINE", `Planned requests close on ${day(term.swapDeadline)}. Make an emergency request instead.`);
    startDate = term.teachingStart;
    endDate = term.teachingEnd;
  } else {
    const check = checkDates(body.startDate, body.endDate, now);
    if (!check.ok) fail(400, "INVALID_DATES", check.issues[0]);
    startDate = new Date(body.startDate);
    endDate = new Date(body.endDate);
  }

  checkFile(file);
  const me = await User.findById(user._id).select("assignedAdvisor").lean();
  if (!me?.assignedAdvisor) fail(409, "NO_ADVISOR", "You have no advisor yet, so there is nobody to review the request.");

  const open = await AccommodationRequest.findOne({ student: user._id, status: { $in: ["Pending", "Approved"] }, endDate: { $gte: startDate }, startDate: { $lte: endDate } });
  if (open) fail(409, "ALREADY_OPEN", `You already have request ${open.requestId} for these dates.`);

  const request = await AccommodationRequest.create({
    requestId: await nextId(),
    student: user._id,
    term: term._id,
    kind,
    condition: body.condition,
    needs,
    details,
    startDate,
    endDate,
    ...(file ? { evidence: { fileName: file.originalname.slice(0, 120), mime: file.mimetype, size: file.size, data: file.buffer } } : {}),
  });

  await createNotification({ recipient: me.assignedAdvisor, title: kind === "emergency" ? "Emergency arrangement request" : "Arrangement request", message: `${user.fullName} asked for special arrangements (${request.requestId}).`, type: "accommodation", link: link(request._id) });
  if (kind === "emergency") await notifyRole("coordinator", { title: "Emergency arrangement request", message: `${user.fullName} made an emergency request (${request.requestId}). You can grant it right away.`, type: "accommodation", link: link(request._id) });
  return { request: view(request) };
}

export async function listMine(user) {
  const requests = await AccommodationRequest.find({ student: user._id }).sort({ submittedAt: -1 }).lean();
  return requests.map((r) => view(r));
}

export async function cancel(user, id) {
  const r = mongoose.isValidObjectId(id) ? await AccommodationRequest.findOne({ _id: id, student: user._id }) : null;
  if (!r) fail(404, "NOT_FOUND", "That request does not exist.");
  if (!["Pending", "Approved"].includes(r.status)) fail(409, "NOT_CANCELLABLE", "This request is already closed.");
  if (r.status === "Approved" && new Date(r.endDate) < new Date()) fail(409, "NOT_CANCELLABLE", "This arrangement has already ended.");
  r.status = "Cancelled";
  r.awaiting = null;
  await r.save();
  return { request: view(r) };
}

/* ------------------------------------------------------------------------------------ reviewers */

async function myStudents(user) {
  const students = await User.find({ assignedAdvisor: user._id }).select("_id").lean();
  return students.map((s) => s._id);
}

// Whether this person may look at the request, and whether it is theirs to decide now
async function access(user, r) {
  if (user.role === "student") return { see: String(r.student) === String(user._id), decide: false };
  if (user.role === "coordinator") return { see: true, decide: r.status === "Pending" && (r.awaiting === "coordinator" || r.kind === "emergency") };
  if (user.role === "advisor") {
    const mine = (await User.exists({ _id: r.student, assignedAdvisor: user._id })) !== null;
    return { see: mine, decide: mine && r.status === "Pending" && r.awaiting === "advisor" };
  }
  return { see: false, decide: false };
}

export async function listForReview(user, scope = "pending") {
  const people = new Map();
  const attach = async (requests) => {
    const users = await User.find({ _id: { $in: requests.map((r) => r.student) } }).select("fullName studentId studentType").lean();
    users.forEach((u) => people.set(String(u._id), u));
    return requests.map((r) => view(r, people.get(String(r.student))));
  };
  if (scope === "accepted" || scope === "rejected") {
    const wanted = scope === "accepted" ? "approved" : "rejected";
    return attach(await AccommodationRequest.find({ approvals: { $elemMatch: { approver: user._id, decision: wanted } } }).sort({ updatedAt: -1 }).limit(100).lean());
  }
  const where = user.role === "coordinator" ? { status: "Pending", $or: [{ awaiting: "coordinator" }, { kind: "emergency" }] } : { status: "Pending", awaiting: "advisor", student: { $in: await myStudents(user) } };
  return attach(await AccommodationRequest.find(where).sort({ kind: 1, submittedAt: 1 }).lean());
}

export async function getOne(user, id) {
  const r = mongoose.isValidObjectId(id) ? await AccommodationRequest.findById(id).lean() : null;
  if (!r) fail(404, "NOT_FOUND", "That request does not exist.");
  const a = await access(user, r);
  if (!a.see) fail(404, "NOT_FOUND", "That request does not exist.");
  const student = await User.findById(r.student).select("fullName studentId studentType").lean();
  const names = new Map((await User.find({ _id: { $in: r.approvals.map((x) => x.approver) } }).select("fullName").lean()).map((u) => [String(u._id), u.fullName]));
  const staff = user.role !== "student";
  return { request: { ...view(r, student), approvals: r.approvals.map((x) => ({ ...x, approverName: names.get(String(x.approver)) ?? "" })) }, analysis: staff && reading(r) ? analysisView(r.agentReading) : null, approvalBlock: staff ? approvalBlock(r) : null, canDecide: a.decide, canGrantNow: a.decide && user.role === "coordinator" && r.kind === "emergency" && r.awaiting === "advisor" };
}

export async function decide(user, id, { decision, note }) {
  const r = mongoose.isValidObjectId(id) ? await AccommodationRequest.findById(id) : null;
  if (!r) fail(404, "NOT_FOUND", "That request does not exist.");
  const a = await access(user, r);
  if (!a.see) fail(404, "NOT_FOUND", "That request does not exist.");
  if (!a.decide) fail(409, "NOT_YOURS", "This request is not waiting for you.");
  const text = String(note ?? "").trim();
  if (!["approved", "rejected"].includes(decision)) fail(400, "INVALID_DECISION", "Choose approve or reject.");
  if (decision === "rejected" && (text.length < 5 || text.length > 500)) fail(400, "REASON_REQUIRED", "Give a reason of 5 to 500 characters.");
  if (text.length > 500) fail(400, "NOTE_TOO_LONG", "Keep the note under 500 characters.");

  if (decision === "approved" && approvalBlock(r)) fail(409, "EXCUSE_NOT_VALID", approvalBlock(r));

  const role = user.role;
  r.approvals.push({ role, approver: user._id, decision, note: text, decidedAt: new Date() });
  if (decision === "rejected") {
    r.status = "Rejected";
    r.awaiting = null;
  } else if (role === "advisor") {
    r.awaiting = "coordinator";
  } else {
    r.status = "Approved";
    r.awaiting = null;
    r.provisional = r.kind === "emergency" && !r.approvals.some((x) => x.role === "advisor");
  }
  await r.save();

  const closed = r.status !== "Pending";
  if (closed) {
    await createNotification({ recipient: r.student, title: r.status === "Approved" ? "Special arrangements approved" : "Special arrangements declined", message: r.status === "Approved" ? `Your request ${r.requestId} was approved for ${day(r.startDate)} to ${day(r.endDate)}.` : `Your request ${r.requestId} was declined: ${text}`, type: "accommodation", link: link(r._id) });
    if (r.provisional) {
      const advisor = (await User.findById(r.student).select("assignedAdvisor").lean())?.assignedAdvisor;
      if (advisor) await createNotification({ recipient: advisor, title: "Emergency arrangement granted", message: `The Coordinator granted ${r.requestId} for one of your students straight away.`, type: "accommodation", link: link(r._id) });
    }
    if (r.status === "Approved") {
      // once the arrangement is approved, look at the student's classes: tell them only if one cannot be reached
      try {
        const owner = await User.findById(r.student).select("studentType").lean();
        const check = owner?.studentType === "normal" ? await scheduleCheck({ role: "coordinator", _id: user._id }, String(r.student), "") : null;
        if (check && check.summary.problems > 0) await createNotification({ recipient: r.student, title: "Some classes are hard to reach", message: `With your arrangement, ${check.summary.problems} of your classes are hard to reach. Open your request to attend another group with the same instructor.`, type: "accommodation", link: link(r._id) });
      } catch (error) {
        console.error("Schedule check after approval failed:", error.message);
      }
    }
  } else {
    await notifyRole("coordinator", { title: "Arrangement request needs you", message: `The advisor approved ${r.requestId}. It is now with you.`, type: "accommodation", link: link(r._id) });
  }
  return getOne(user, id);
}

export async function evidenceFor(user, id) {
  const r = mongoose.isValidObjectId(id) ? await AccommodationRequest.findById(id).select("+evidence.data student evidence.fileName evidence.mime").lean() : null;
  if (!r?.evidence?.data) fail(404, "NOT_FOUND", "There is no file for that request.");
  if (!(await access(user, r)).see) fail(404, "NOT_FOUND", "There is no file for that request.");
  return { name: r.evidence.fileName, mime: r.evidence.mime, data: r.evidence.data.buffer ?? r.evidence.data };
}

// The arrangements in force for a student on a date: used later when placing slots and exams
export async function activeFor(studentId, date = new Date()) {
  return AccommodationRequest.find({ student: studentId, status: "Approved", startDate: { $lte: date }, endDate: { $gte: date } }).lean();
}
