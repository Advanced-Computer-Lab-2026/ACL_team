import crypto from "node:crypto";

import PDFDocument from "pdfkit";
import QRCode from "qrcode";

import AcademicRecord from "../models/AcademicRecord.js";
import Course from "../models/Course.js";
import DocumentCounter from "../models/DocumentCounter.js";
import DocumentEvent from "../models/DocumentEvent.js";
import DocumentRequest from "../models/DocumentRequest.js";
import DocumentTemplate from "../models/DocumentTemplate.js";
import { DISCLOSURE_FIELDS } from "../models/DocumentType.js";
import GraduationPlan from "../models/GraduationPlan.js";
import IssuedDocument from "../models/IssuedDocument.js";
import StudentSchedule from "../models/StudentSchedule.js";
import User from "../models/User.js";
import mongoose from "mongoose";
import { DocumentError } from "./documentConfigService.js";
import { currentTerm } from "./documentEligibilityService.js";
import { createNotification } from "./notificationService.js";
import { tutoringCertificateFacts } from "./peerTutoringService.js";

/*
| Feature 4: making, keeping and checking the official documents.
|   issue    a finished PDF with a unique ID, the issue date, who issued it and a QR code, kept with its SHA-256 fingerprint
|   verify   the public check behind the QR code: valid, expired, revoked or replaced, and only the facts the type allows
|   revoke / replace   the Administrator withdraws a document (with a reason) or issues a corrected one under a new ID
|   sweepExpiry        warns the student a week before a document expires and again when it has
*/

const fail = (status, code, message) => {
  throw new DocumentError(status, code, message);
};

const DAY = 24 * 60 * 60 * 1000;
const WARN_BEFORE_DAYS = 7;
const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
const longDate = (d) => `${d.getDate()} ${MONTHS[d.getMonth()]} ${d.getFullYear()}`;
const verifyBase = () => (process.env.PUBLIC_VERIFY_URL || process.env.FRONTEND_URL || "http://localhost:5173").replace(/\/$/, "");
export const verifyUrl = (code) => `${verifyBase()}/verify/${code}`;

const log = (type, summary, doc, actor, metadata) =>
  DocumentEvent.create({ document: doc._id, request: doc.request, eventType: type, actor, summary: `${doc.documentId}: ${summary}`, ...(metadata ? { metadata } : {}) });

// Expired is a matter of date, never stored
export function effectiveStatus(doc, now = new Date()) {
  if (doc.status === "Revoked") return "Revoked";
  if (doc.status === "Replaced") return "Replaced";
  if (doc.expiresAt && doc.expiresAt <= now) return "Expired";
  return "Active";
}

async function nextDocumentId(now = new Date()) {
  const counter = await DocumentCounter.findOneAndUpdate({ name: `issuedDocument-${now.getFullYear()}` }, { $inc: { seq: 1 } }, { upsert: true, returnDocument: "after" });
  return `GUC-${now.getFullYear()}-${String(counter.seq).padStart(6, "0")}`;
}

/* ---------------------------------------------------------------------------------- the content */

async function transcriptRows(studentId) {
  const records = await AcademicRecord.find({ student: studentId, status: { $in: ["passed", "failed"] }, grade: { $exists: true } }).sort({ academicYear: 1, semester: 1, courseCode: 1 }).lean();
  const courses = await Course.find({ _id: { $in: records.map((r) => r.course) } }).select("name").lean();
  const names = new Map(courses.map((c) => [String(c._id), c.name]));
  return [["Term", "Code", "Course", "Grade", "Credits"], ...records.map((r) => [`${r.academicYear} ${String(r.season).replace("First Makeup", "1st Makeup").replace("Second Makeup", "2nd Makeup")}`, r.courseCode, names.get(String(r.course)) ?? "", r.grade, String(r.creditHours)])];
}

async function registeredCourses(studentId) {
  const term = await currentTerm();
  const schedule = term ? await StudentSchedule.findOne({ student: studentId, term: term._id }).select("courses").lean() : null;
  const courses = await Course.find({ _id: { $in: schedule?.courses ?? [] } }).select("code name").sort({ code: 1 }).lean();
  return courses.map((c) => `${c.code} - ${c.name}`).join("\n");
}

async function expectedGraduation(studentId) {
  const plan = await GraduationPlan.findOne({ student: studentId, status: "Accepted" }).populate("assignments.term").lean();
  const terms = (plan?.assignments ?? []).map((a) => a.term).filter(Boolean).sort((a, b) => new Date(b.termEnd) - new Date(a.termEnd));
  return terms[0] ? `${terms[0].season} ${terms[0].academicYear}` : "";
}

// Fill the active wording with this student's real records
async function buildContent({ request, student, documentId, issuedAt, recommendationText }) {
  const template = await DocumentTemplate.findOne({ key: request.templateKey, active: true }).lean();
  if (!template) fail(409, "NO_TEMPLATE", "This document has no wording to issue it with.");
  const advisor = student.assignedAdvisor ? await User.findById(student.assignedAdvisor).select("fullName").lean() : null;
  const term = await currentTerm();
  const gpa = typeof student.gpa === "number" ? student.gpa.toFixed(2) : "";
  const text = {
    studentName: student.fullName,
    studentId: student.studentId ?? "",
    faculty: student.faculty ?? "",
    currentTerm: term ? `${term.season} ${term.academicYear}` : "",
    issueDate: longDate(issuedAt),
    documentId,
    purpose: request.purpose || "personal records",
    gpa,
    standing: "Good Academic Standing",
    advisorName: advisor?.fullName ?? "",
    recommendationText: recommendationText ?? "",
  };
  if (template.body.includes("{{registeredCourses}}")) text.registeredCourses = await registeredCourses(student._id);
  if (template.body.includes("{{expectedGraduation}}")) text.expectedGraduation = await expectedGraduation(student._id);
  if (/\{\{tutoring\w+\}\}/.test(template.body)) Object.assign(text, await tutoringCertificateFacts(student._id));

  const paragraphs = [];
  let table;
  for (const block of template.body.split(/\n\s*\n/)) {
    if (block.trim() === "{{transcriptTable}}") {
      table = await transcriptRows(student._id);
      continue;
    }
    paragraphs.push(block.replace(/\{\{(\w+)\}\}/g, (_, key) => text[key] ?? "").trim());
  }
  return { template, title: template.title, paragraphs: paragraphs.filter(Boolean), table };
}

/* --------------------------------------------------------------------------------------- the PDF */

// What a phone shows when it scans the code: the facts the document type allows, then the link that proves it
export function qrText({ doc, typeName, disclosed, verification }) {
  return ["GUC Official Document", typeName, `ID: ${doc.documentId}`, ...disclosed.map((d) => `${d.label}: ${d.value}`), `Check it: ${verification}`].join("\n");
}

async function makePdf({ doc, title, paragraphs, table, verification, disclosed = [] }) {
  const qr = await QRCode.toBuffer(qrText({ doc, typeName: title, disclosed, verification }), { margin: 1, width: 300, errorCorrectionLevel: "M" });
  const pdf = new PDFDocument({ size: "A4", margin: 56, info: { Title: `${title} ${doc.documentId}`, Author: "German University in Cairo", CreationDate: doc.issuedAt, Producer: "GUC Official Documents" } });
  const chunks = [];
  pdf.on("data", (c) => chunks.push(c));
  const done = new Promise((resolve) => pdf.on("end", () => resolve(Buffer.concat(chunks))));
  const left = pdf.page.margins.left;
  const width = pdf.page.width - left * 2;

  pdf.fillColor("#6b1f2a").font("Helvetica-Bold").fontSize(20).text("German University in Cairo", { align: "center" });
  pdf.moveDown(0.2).fillColor("#555").font("Helvetica").fontSize(10).text("Office of Student Affairs", { align: "center" });
  pdf.moveTo(left, pdf.y + 10).lineTo(left + width, pdf.y + 10).strokeColor("#6b1f2a").lineWidth(1.5).stroke();
  pdf.moveDown(2).fillColor("#000").font("Helvetica-Bold").fontSize(16).text(title.toUpperCase(), { align: "center" });
  pdf.moveDown(1.2).font("Helvetica").fontSize(11.5);
  for (const p of paragraphs) pdf.fillColor("#111").text(p, { align: "left", lineGap: 3 }).moveDown(0.8);

  if (table) {
    const cols = [105, 62, width - 105 - 62 - 45 - 50, 45, 50];
    const row = (cells, bold) => {
      if (pdf.y > pdf.page.height - 200) pdf.addPage();
      const y = pdf.y;
      let x = left;
      pdf.font(bold ? "Helvetica-Bold" : "Helvetica").fontSize(9.5).fillColor("#111");
      cells.forEach((c, i) => {
        pdf.text(c, x + 2, y, { width: cols[i] - 4, lineBreak: false, ellipsis: true });
        x += cols[i];
      });
      pdf.y = y + 15;
      pdf.moveTo(left, pdf.y - 2).lineTo(left + width, pdf.y - 2).strokeColor(bold ? "#6b1f2a" : "#ddd").lineWidth(0.5).stroke();
    };
    table.forEach((cells, i) => row(cells, i === 0));
    pdf.moveDown(1).font("Helvetica").fontSize(11.5);
  }

  // the seal block: who, when, ID and the QR code to check it
  if (pdf.y > pdf.page.height - 190) pdf.addPage();
  const top = pdf.page.height - 170;
  pdf.moveTo(left, top - 8).lineTo(left + width, top - 8).strokeColor("#ccc").lineWidth(0.7).stroke();
  pdf.image(qr, left + width - 100, top, { width: 100 });
  pdf.font("Helvetica-Bold").fontSize(9.5).fillColor("#111").text(`Document ID: ${doc.documentId}`, left, top, { width: width - 115 });
  pdf.font("Helvetica").fontSize(9).fillColor("#333");
  pdf.text(`Issued: ${longDate(doc.issuedAt)}${doc.expiresAt ? `   Valid until: ${longDate(doc.expiresAt)}` : "   Does not expire"}`, { width: width - 115 });
  pdf.text(`Issued by: ${doc.issuer}`, { width: width - 115 });
  pdf.moveDown(0.5).fillColor("#6b1f2a").text("To check that this document is genuine, scan the QR code or open:", { width: width - 115 });
  pdf.fillColor("#1a4fa3").text(verification, { width: width - 115 });
  pdf.end();
  return done;
}

/* ----------------------------------------------------------------------------------------- issue */

function disclosedFor(fields, { student, issuedAt, expiresAt }) {
  const values = { studentName: student.fullName, studentId: student.studentId ?? "", faculty: student.faculty ?? "", issueDate: longDate(issuedAt), expiryDate: expiresAt ? longDate(expiresAt) : "No expiry" };
  return fields.filter((f) => DISCLOSURE_FIELDS[f]).map((f) => ({ label: DISCLOSURE_FIELDS[f], value: values[f] }));
}

async function createDocument({ request, student, issuer, recommendationText, replaces }) {
  const issuedAt = new Date();
  const documentId = await nextDocumentId(issuedAt);
  const expiresAt = request.validityDays ? new Date(issuedAt.getTime() + request.validityDays * DAY) : null;
  const { template, title, paragraphs, table } = await buildContent({ request, student, documentId, issuedAt, recommendationText });
  const verificationCode = crypto.randomBytes(18).toString("base64url");
  const base = { documentId, issuedAt, expiresAt, issuer };
  const disclosed = disclosedFor(request.disclosedFields ?? [], { student, issuedAt, expiresAt });
  const pdf = await makePdf({ doc: base, title, paragraphs, table, disclosed, verification: verifyUrl(verificationCode) });
  return IssuedDocument.create({
    documentId,
    verificationCode,
    request: request._id,
    student: student._id,
    typeKey: request.typeKey,
    typeName: request.typeName,
    templateKey: template.key,
    templateVersion: template.version,
    language: request.language,
    title,
    paragraphs,
    table,
    disclosed,
    issuer,
    issuedAt,
    expiresAt,
    pdf,
    pdfHash: crypto.createHash("sha256").update(pdf).digest("hex"),
    ...(replaces ? { replaces } : {}),
  });
}

// Who is named as the issuer: the people who approved it, or the system when nobody had to
async function issuerOf(request) {
  const people = await User.find({ _id: { $in: (request.approvals ?? []).filter((a) => a.decision === "approved").map((a) => a.approver) } }).select("fullName").lean();
  const byId = new Map(people.map((p) => [String(p._id), p.fullName]));
  const named = (request.approvals ?? []).filter((a) => a.decision === "approved").map((a) => `${byId.get(String(a.approver)) ?? "Staff"} (${a.role === "advisor" ? "Advisor" : "Coordinator"})`);
  return named.length ? `Approved by ${named.join(" and ")}` : "GUC Official Documents System (issued automatically)";
}

// Called when a request is fully approved, or needs no approval. Safe to call twice.
export async function issueForRequest(requestOrId) {
  const request = requestOrId?._id ? requestOrId : await DocumentRequest.findById(requestOrId);
  if (!request) fail(404, "REQUEST_NOT_FOUND", "That request does not exist.");
  const existing = await IssuedDocument.findOne({ request: request._id, replaces: { $exists: false } });
  if (existing) return existing;
  if (request.status !== "Approved") fail(409, "NOT_APPROVED", "Only an approved request can be issued.");

  const student = await User.findById(request.student).lean();
  const recommendationText = request.approvals?.find((a) => a.role === "advisor" && a.decision === "approved")?.recommendationText ?? "";
  const doc = await createDocument({ request, student, issuer: await issuerOf(request), recommendationText });

  await DocumentRequest.updateOne({ _id: request._id }, { $set: { status: "Issued", open: false, awaiting: null, issuedDocument: doc._id } });
  request.status = "Issued";
  request.issuedDocument = doc._id;
  await log("Document issued", `"${doc.typeName}" issued to ${student.fullName}.`, doc, null, { requestId: request.requestId, pdfHash: doc.pdfHash });
  await createNotification({ recipient: student._id, title: "Your document is ready", message: `"${doc.typeName}" (${doc.documentId}) has been issued. You can download it from My documents.`, type: "document", link: "/documents?tab=documents" });
  return doc;
}

/* -------------------------------------------------------------------------------- student & admin */

export function documentView(doc) {
  const status = effectiveStatus(doc);
  return {
    id: String(doc._id),
    documentId: doc.documentId,
    typeKey: doc.typeKey,
    typeName: doc.typeName,
    issuedAt: doc.issuedAt,
    expiresAt: doc.expiresAt,
    status,
    statusReason: status === "Revoked" || status === "Replaced" ? doc.statusReason : "",
    issuer: doc.issuer,
    pdfHash: doc.pdfHash,
    verifyUrl: verifyUrl(doc.verificationCode),
    replacedBy: doc.replacedBy ? String(doc.replacedBy) : null,
    replaces: doc.replaces ? String(doc.replaces) : null,
    ...(doc.studentName ? { studentName: doc.studentName, studentId: doc.studentNumber } : {}),
  };
}

export async function listMyDocuments(user) {
  const docs = await IssuedDocument.find({ student: user._id }).sort({ issuedAt: -1 }).lean();
  return docs.map(documentView);
}

// One document with everything on it, for the page that opens when a student clicks a certificate
export async function getDocumentDetail(user, id) {
  const doc = mongoose.isValidObjectId(id) ? await IssuedDocument.findById(id).populate("student", "fullName studentId").lean() : null;
  const mine = doc && String(doc.student?._id) === String(user._id);
  if (!doc || (!mine && user.role !== "administrator")) fail(404, "DOCUMENT_NOT_FOUND", "That document does not exist.");
  const verification = verifyUrl(doc.verificationCode);
  const qr = await QRCode.toDataURL(qrText({ doc, typeName: doc.typeName, disclosed: doc.disclosed, verification }), { margin: 1, width: 300, errorCorrectionLevel: "M" });
  return { document: { ...documentView({ ...doc, studentName: doc.student?.fullName, studentNumber: doc.student?.studentId }), title: doc.title, paragraphs: doc.paragraphs, table: doc.table ?? null, disclosed: doc.disclosed, qr } };
}

export async function downloadDocument(user, id) {
  const doc = mongoose.isValidObjectId(id) ? await IssuedDocument.findById(id).select("+pdf").lean() : null;
  const mine = doc && String(doc.student) === String(user._id);
  if (!doc || (!mine && user.role !== "administrator")) fail(404, "DOCUMENT_NOT_FOUND", "That document does not exist.");
  await DocumentEvent.create({ document: doc._id, request: doc.request, eventType: "Document downloaded", actor: user._id, summary: `${doc.documentId}: downloaded by ${user.fullName ?? "a user"}.` });
  return { filename: `${doc.documentId}.pdf`, pdf: Buffer.from(doc.pdf.buffer ?? doc.pdf) };
}

export async function listAllDocuments({ search = "", status = "" } = {}) {
  const query = {};
  const text = String(search).trim();
  if (text) {
    const students = await User.find({ $or: [{ fullName: new RegExp(text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "i") }, { studentId: text }] }).select("_id").lean();
    query.$or = [{ documentId: text.toUpperCase() }, { student: { $in: students.map((s) => s._id) } }];
  }
  const docs = await IssuedDocument.find(query).sort({ issuedAt: -1 }).limit(200).populate("student", "fullName studentId").lean();
  const views = docs.map((d) => documentView({ ...d, studentName: d.student?.fullName, studentNumber: d.student?.studentId }));
  return status ? views.filter((v) => v.status === status) : views;
}

async function load(id) {
  const doc = mongoose.isValidObjectId(id) ? await IssuedDocument.findById(id) : null;
  if (!doc) fail(404, "DOCUMENT_NOT_FOUND", "That document does not exist.");
  return doc;
}

const needReason = (reason) => {
  const text = String(reason ?? "").trim();
  if (text.length < 5 || text.length > 300) fail(400, "REASON_REQUIRED", "Give a reason of 5 to 300 characters.");
  return text;
};

export async function revokeDocument(admin, id, reason) {
  const text = needReason(reason);
  const doc = await load(id);
  if (doc.status !== "Active") fail(409, "NOT_ACTIVE", `This document is already ${doc.status.toLowerCase()}.`);
  doc.set({ status: "Revoked", statusReason: text, statusChangedAt: new Date(), statusChangedBy: admin._id });
  await doc.save();
  await log("Document revoked", `Revoked: ${text}`, doc, admin._id);
  await createNotification({ recipient: doc.student, title: "A document was revoked", message: `"${doc.typeName}" (${doc.documentId}) is no longer valid. Reason: ${text}`, type: "document", link: "/documents?tab=documents" });
  return documentView(doc);
}

// Issue a corrected document from the current records, under a new ID. The old one stops being valid.
export async function replaceDocument(admin, id, reason) {
  const text = needReason(reason);
  const old = await load(id);
  if (old.status !== "Active") fail(409, "NOT_ACTIVE", `This document is already ${old.status.toLowerCase()}.`);
  const request = await DocumentRequest.findById(old.request);
  const student = await User.findById(old.student).lean();
  if (!request || !student) fail(409, "CANNOT_REPLACE", "The request behind this document no longer exists.");
  const recommendationText = request.approvals?.find((a) => a.role === "advisor" && a.decision === "approved")?.recommendationText ?? "";
  const fresh = await createDocument({ request, student, issuer: old.issuer, recommendationText, replaces: old._id });
  old.set({ status: "Replaced", statusReason: text, statusChangedAt: new Date(), statusChangedBy: admin._id, replacedBy: fresh._id });
  await old.save();
  await log("Document replaced", `Replaced by ${fresh.documentId}: ${text}`, old, admin._id, { replacedBy: fresh.documentId });
  await log("Document issued", `Issued as the replacement of ${old.documentId}.`, fresh, admin._id, { pdfHash: fresh.pdfHash });
  await createNotification({ recipient: student._id, title: "A document was replaced", message: `"${old.typeName}" (${old.documentId}) was replaced by ${fresh.documentId}. Reason: ${text}`, type: "document", link: "/documents?tab=documents" });
  return documentView(fresh);
}

/* ------------------------------------------------------------------------------------- the check */

// Public. Says whether a document is genuine and only what its type allows; never grades or anything else.
export async function verifyDocument(key, { source = "qr" } = {}) {
  const value = String(key ?? "").trim();
  const doc = value ? await IssuedDocument.findOne({ $or: [{ verificationCode: value }, { documentId: value.toUpperCase() }] }).lean() : null;
  if (!doc) return { state: "invalid", message: "No document with this code exists. It may be forged or mistyped." };
  const state = effectiveStatus(doc);
  await DocumentEvent.create({ document: doc._id, request: doc.request, eventType: "Document verified", summary: `${doc.documentId}: checked (${state.toLowerCase()}).`, metadata: { state, source } });
  const newer = doc.replacedBy ? await IssuedDocument.findById(doc.replacedBy).select("documentId").lean() : null;
  return {
    state: state.toLowerCase(),
    documentId: doc.documentId,
    typeName: doc.typeName,
    issuedAt: doc.issuedAt,
    expiresAt: doc.expiresAt,
    disclosed: doc.disclosed,
    pdfHash: doc.pdfHash,
    ...(state === "Replaced" && newer ? { replacedBy: newer.documentId } : {}),
  };
}

/* ----------------------------------------------------------------------------------------- expiry */

// Safe to run as often as wanted: each warning goes out once
export async function sweepExpiry(now = new Date()) {
  const soon = new Date(now.getTime() + WARN_BEFORE_DAYS * DAY);
  const warn = await IssuedDocument.find({ status: "Active", expiryWarned: false, expiresAt: { $gt: now, $lte: soon } });
  for (const doc of warn) {
    doc.expiryWarned = true;
    await doc.save();
    await createNotification({ recipient: doc.student, title: "A document expires soon", message: `"${doc.typeName}" (${doc.documentId}) expires on ${longDate(doc.expiresAt)}. Request a new one if you still need it.`, type: "document", link: "/documents?tab=documents" });
  }
  const gone = await IssuedDocument.find({ status: "Active", expiredNotified: false, expiresAt: { $lte: now } });
  for (const doc of gone) {
    doc.expiredNotified = true;
    await doc.save();
    await log("Document expired", `Expired on ${longDate(doc.expiresAt)}.`, doc);
    await createNotification({ recipient: doc.student, title: "A document has expired", message: `"${doc.typeName}" (${doc.documentId}) is no longer valid. You can request a new one.`, type: "document", link: "/documents" });
  }
  return { warned: warn.length, expired: gone.length };
}

// An approved request whose document could not be made (a failure at the moment of issuing) is finished here
export async function issuePendingApproved() {
  const stuck = await DocumentRequest.find({ status: "Approved" }).limit(50);
  let issued = 0;
  for (const request of stuck) {
    try {
      await issueForRequest(request);
      issued += 1;
    } catch (error) {
      console.error(`Issuing ${request.requestId} failed:`, error.message);
    }
  }
  return issued;
}

// Draw the PDF of already issued documents again from what each one stored (same wording, same ID and dates).
// Needed only when the layout of the PDF changes, for example what the QR code carries. The fingerprint is updated.
export async function rebuildPdfs() {
  const docs = await IssuedDocument.find({}).select("+pdf");
  for (const doc of docs) {
    const pdf = await makePdf({ doc, title: doc.title, paragraphs: doc.paragraphs, table: doc.table?.length ? doc.table : undefined, disclosed: doc.disclosed, verification: verifyUrl(doc.verificationCode) });
    doc.pdf = pdf;
    doc.pdfHash = crypto.createHash("sha256").update(pdf).digest("hex");
    await doc.save();
    await log("Document file rebuilt", "The PDF was drawn again from the stored wording; the QR code now carries the document's facts.", doc, null, { pdfHash: doc.pdfHash });
  }
  return docs.length;
}
