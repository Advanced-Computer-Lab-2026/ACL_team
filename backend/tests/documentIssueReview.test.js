import { after, before, describe, test } from "node:test";
import assert from "node:assert/strict";
import crypto from "node:crypto";
import express from "express";
import mongoose from "mongoose";
import { MongoMemoryServer } from "mongodb-memory-server";

import User from "../models/User.js";
import Course from "../models/Course.js";
import AcademicTerm from "../models/AcademicTerm.js";
import AcademicRecord from "../models/AcademicRecord.js";
import GraduationPlan from "../models/GraduationPlan.js";
import StudentSchedule from "../models/StudentSchedule.js";
import Notification from "../models/Notification.js";
import WalletTransaction from "../models/WalletTransaction.js";
import DocumentEvent from "../models/DocumentEvent.js";
import DocumentRequest from "../models/DocumentRequest.js";
import DocumentTemplate from "../models/DocumentTemplate.js";
import DocumentType from "../models/DocumentType.js";
import IssuedDocument from "../models/IssuedDocument.js";
import documentRoutes from "../routes/documentRoutes.js";
import verifyRoutes from "../routes/verifyRoutes.js";
import authenticate from "../middleware/authenticate.js";
import { signToken } from "../services/authService.js";
import { resetPaymobTestOverrides, setPaymobTestOverrides } from "../services/paymobAdapter.js";
import { qrText, sweepExpiry } from "../services/documentIssueService.js";
import { DOCUMENTS } from "../seed/documents/catalogue.js";

/* Feature 4, steps 4 to 8: reviewing, issuing, the public check, revoking, replacing and expiry. In-memory MongoDB only. */
describe("Official documents - review and issue", { concurrency: false }, () => {
  let mongo;
  let server;
  let baseUrl;
  let advisor;
  let otherAdvisor;
  let ready;
  let term;
  let course;
  const day = 24 * 60 * 60 * 1000;
  const S = "ready@student.guc.edu.eg";
  const S2 = "second@student.guc.edu.eg";
  const ADV = "adv@guc.edu.eg";
  const ADV2 = "adv2@guc.edu.eg";
  const COORD = "coord@guc.edu.eg";
  const ADMIN = "admin@guc.edu.eg";

  async function call(method, path, email, body, prefix = "/api/documents") {
    const headers = { "Content-Type": "application/json" };
    if (email) headers.Authorization = `Bearer ${signToken(await User.findOne({ email }))}`;
    const response = await fetch(`${baseUrl}${prefix}${path}`, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) });
    const type = response.headers.get("content-type") ?? "";
    if (type.includes("pdf")) return { status: response.status, pdf: Buffer.from(await response.arrayBuffer()), type };
    const text = await response.text();
    return { status: response.status, body: text ? JSON.parse(text) : null };
  }
  const ask = (email, typeKey) => call("POST", "/requests", email, { typeKey, purpose: "Visa application" });
  const decide = (email, id, body) => call("POST", `/review/${id}/decision`, email, body);
  const wallet = async (email) => (await User.findOne({ email })).walletBalance;

  before(async () => {
    process.env.JWT_SECRET = process.env.JWT_SECRET || "documents-issue-secret";
    process.env.NODE_ENV = "test";
    process.env.FRONTEND_URL = "http://localhost:5173";
    mongo = await MongoMemoryServer.create();
    await mongoose.connect(mongo.getUri());
    await Promise.all([DocumentRequest.init(), DocumentType.init(), DocumentTemplate.init(), IssuedDocument.init()]);

    [advisor, otherAdvisor] = await User.create([
      { fullName: "Dr Sara Advisor", email: ADV, password: "x", role: "advisor", active: true },
      { fullName: "Dr Other Advisor", email: ADV2, password: "x", role: "advisor", active: true },
    ]);
    await User.create([
      { fullName: "Dr Coordinator", email: COORD, password: "x", role: "coordinator", active: true },
      { fullName: "Admin", email: ADMIN, password: "x", role: "administrator", active: true },
    ]);
    [ready] = await User.create([
      { fullName: "Ready Student", email: S, password: "x", role: "student", studentType: "advising", studentId: "64-80001", faculty: "Media Engineering and Technology", gpa: 1.9, academicStanding: "Good Academic Standing", enrollmentStatus: "active", assignedAdvisor: advisor._id, walletBalance: 2000, active: true },
      { fullName: "Second Student", email: S2, password: "x", role: "student", studentType: "advising", studentId: "64-80002", gpa: 2.0, enrollmentStatus: "active", assignedAdvisor: otherAdvisor._id, walletBalance: 500, active: true },
    ]);

    course = await Course.create({ code: "CSEN 603", name: "Software Engineering", creditHours: 4 });
    term = await AcademicTerm.create({
      academicYear: "2026/2027", season: "Winter",
      termStart: new Date(Date.now() - 30 * day), termEnd: new Date(Date.now() + 90 * day),
      teachingStart: new Date(Date.now() - 20 * day), teachingEnd: new Date(Date.now() + 80 * day),
      advisingDeadline: new Date(Date.now() + 10 * day), swapDeadline: new Date(Date.now() + 20 * day),
    });
    for (const s of [ready, await User.findOne({ email: S2 })]) {
      await StudentSchedule.create({ student: s._id, term: term._id, studentType: "advising", status: "Draft", courses: [course._id] });
      await AcademicRecord.create({ student: s._id, course: course._id, courseCode: "CSEN 603", academicYear: "2025/2026", season: "Winter", status: "passed", grade: "B", gradePoints: 2.7, creditHours: 4 });
    }
    await GraduationPlan.create({ student: ready._id, advisor: advisor._id, status: "Accepted", assignments: [{ course: course._id, courseCode: "CSEN 603", term: term._id }] });

    for (const d of DOCUMENTS) {
      const { template, ...config } = d;
      await DocumentTemplate.create({ key: d.key, version: 1, title: template.title, body: template.body });
      await DocumentType.create({ ...config, templateKey: d.key });
    }
    await DocumentTemplate.create({ key: "needs-advisor", version: 1, title: "Needs advisor", body: "{{studentName}} needs an advisor for this one." });
    await DocumentType.create({ key: "needs-advisor", name: "Needs advisor", fee: 40, eligibility: ["activeStudent"], approvalFlow: ["advisor"], templateKey: "needs-advisor", validityDays: 30 });

    server = express().use(express.json()).use("/api/verify", verifyRoutes).use(authenticate).use("/api/documents", documentRoutes).listen(0);
    await new Promise((resolve) => server.once("listening", resolve));
    baseUrl = `http://127.0.0.1:${server.address().port}`;
  });

  after(async () => {
    resetPaymobTestOverrides();
    server?.close();
    await mongoose.disconnect();
    await mongo?.stop();
  });

  test("a document that needs no approval is issued at once as a real PDF with a fingerprint", async () => {
    const res = await ask(S, "enrollment-certificate");
    assert.equal(res.status, 201);
    assert.equal(res.body.request.status, "Issued");
    const doc = await IssuedDocument.findOne({ typeKey: "enrollment-certificate" }).select("+pdf");
    assert.match(doc.documentId, /^GUC-\d{4}-\d{6}$/);
    assert.equal(doc.pdf.subarray(0, 4).toString(), "%PDF");
    assert.equal(doc.pdfHash, crypto.createHash("sha256").update(doc.pdf).digest("hex"));
    assert.equal(doc.issuer, "GUC Official Documents System (issued automatically)");
    assert.ok(doc.paragraphs.join(" ").includes("Ready Student"));
    assert.ok(doc.paragraphs.join(" ").includes(doc.documentId));
    assert.ok(doc.expiresAt > new Date());
    assert.ok(await Notification.findOne({ recipient: ready._id, title: "Your document is ready" }));
    assert.ok(await DocumentEvent.findOne({ eventType: "Document issued" }));
  });

  test("the QR code carries the document's facts, only the allowed ones, and the link", async () => {
    const doc = await IssuedDocument.findOne({ typeKey: "enrollment-certificate" });
    const text = qrText({ doc, typeName: doc.typeName, disclosed: doc.disclosed, verification: `http://x/verify/${doc.verificationCode}` });
    assert.ok(text.includes("Enrollment Certificate") && text.includes(`ID: ${doc.documentId}`) && text.includes("Student name: Ready Student"));
    assert.ok(text.includes(`http://x/verify/${doc.verificationCode}`));
    assert.ok(!text.toLowerCase().includes("gpa"));
  });

  test("the student downloads it; nobody else can", async () => {
    const mine = (await call("GET", "/my-documents", S)).body.documents;
    assert.equal(mine.length, 1);
    assert.equal(mine[0].status, "Active");
    const ok = await call("GET", `/my-documents/${mine[0].id}/download`, S);
    assert.equal(ok.status, 200);
    assert.ok(ok.type.includes("application/pdf"));
    assert.equal(ok.pdf.subarray(0, 4).toString(), "%PDF");
    assert.equal(crypto.createHash("sha256").update(ok.pdf).digest("hex"), mine[0].pdfHash);
    const detail = await call("GET", `/my-documents/${mine[0].id}`, S);
    assert.equal(detail.status, 200);
    assert.ok(detail.body.document.qr.startsWith("data:image/png;base64,"));
    assert.ok(detail.body.document.paragraphs.join(" ").includes("Ready Student"));
    assert.equal((await call("GET", `/my-documents/${mine[0].id}`, S2)).status, 404);
    assert.equal((await call("GET", `/my-documents/${mine[0].id}/download`, S2)).status, 404);
    assert.equal((await call("GET", `/my-documents/${mine[0].id}/download`, ADV)).status, 403);
    assert.equal((await call("GET", "/my-documents", undefined)).status, 401);
  });

  test("anyone can check a document from its code, and sees only what the type allows", async () => {
    const doc = await IssuedDocument.findOne({ typeKey: "enrollment-certificate" });
    const res = await call("GET", `/${doc.verificationCode}`, undefined, undefined, "/api/verify");
    assert.equal(res.status, 200);
    assert.equal(res.body.state, "active");
    assert.equal(res.body.typeName, "Enrollment Certificate");
    const labels = res.body.disclosed.map((d) => d.label);
    assert.ok(labels.includes("Student name"));
    assert.ok(!JSON.stringify(res.body).toLowerCase().includes("gpa"));
    assert.ok(!JSON.stringify(res.body).includes("pdf\":"));
    assert.equal((await call("GET", `/${doc.documentId}`, undefined, undefined, "/api/verify")).body.state, "active");
    const bad = await call("GET", "/not-a-real-code", undefined, undefined, "/api/verify");
    assert.equal(bad.body.state, "invalid");
    assert.ok(await DocumentEvent.findOne({ eventType: "Document verified" }));
  });

  test("a coordinator-only document is invisible to the advisor and shows up for the coordinator", async () => {
    const res = await ask(S, "official-transcript");
    assert.equal(res.status, 201);
    assert.equal(res.body.request.status, "Pending");
    assert.equal((await call("GET", "/review", ADV)).body.requests.length, 0);
    const queue = (await call("GET", "/review", COORD)).body.requests;
    assert.equal(queue.length, 1);
    assert.equal(queue[0].studentName, "Ready Student");
    assert.equal((await call("GET", `/review/${res.body.request.id}`, ADV2)).status, 404);
    const detail = (await call("GET", `/review/${res.body.request.id}`, COORD)).body;
    assert.equal(detail.canAct, true);
    assert.equal(detail.student.studentId, "64-80001");
    assert.ok(detail.checks.every((c) => c.met));
    assert.equal((await call("GET", "/review", S)).status, 403);
  });

  test("approving issues the transcript with its table and names the approver", async () => {
    const req = await DocumentRequest.findOne({ typeKey: "official-transcript" });
    const res = await decide(COORD, req._id, { decision: "approve" });
    assert.equal(res.status, 200);
    assert.equal(res.body.request.status, "Issued");
    const doc = await IssuedDocument.findOne({ typeKey: "official-transcript" });
    assert.equal(doc.table[0][0], "Term");
    assert.equal(doc.table[1][1], "CSEN 603");
    assert.ok(doc.issuer.includes("Dr Coordinator"));
    assert.equal((await decide(COORD, req._id, { decision: "approve" })).status, 409);
    assert.equal((await call("GET", "/review?scope=accepted", COORD)).body.requests.length, 1);
    assert.equal((await call("GET", "/review?scope=rejected", COORD)).body.requests.length, 0);
  });

  test("a recommendation letter needs the advisor's own text, and prints it", async () => {
    const res = await ask(S, "recommendation-letter");
    assert.equal(res.status, 201);
    assert.equal((await decide(ADV2, res.body.request.id, { decision: "approve" })).status, 404);
    const missing = await decide(ADV, res.body.request.id, { decision: "approve" });
    assert.equal(missing.status, 400);
    assert.equal(missing.body.error.code, "RECOMMENDATION_REQUIRED");
    const text = "Ready Student was an engaged and reliable member of my advising group and I recommend them without reservation.";
    assert.equal((await decide(ADV, res.body.request.id, { decision: "approve", recommendationText: text })).body.request.status, "Issued");
    const doc = await IssuedDocument.findOne({ typeKey: "recommendation-letter" });
    assert.ok(doc.paragraphs.join(" ").includes("engaged and reliable"));
    assert.ok(doc.paragraphs.join(" ").includes("Dr Sara Advisor"));
  });

  test("two approvals in turn: advisor first, then the Coordinator, and the graduation term is filled in", async () => {
    const res = await ask(S, "expected-graduation-letter");
    assert.equal(res.status, 201);
    const id = res.body.request.id;
    assert.equal((await decide(COORD, id, { decision: "approve" })).status, 409);
    const first = await decide(ADV, id, { decision: "approve" });
    assert.equal(first.body.request.status, "Pending");
    assert.equal(first.body.request.awaiting, "coordinator");
    assert.ok(await Notification.findOne({ title: "Request approved by the advisor", recipient: ready._id }));
    assert.equal((await decide(ADV, id, { decision: "approve" })).status, 409);
    assert.equal((await decide(COORD, id, { decision: "approve" })).body.request.status, "Issued");
    const doc = await IssuedDocument.findOne({ typeKey: "expected-graduation-letter" });
    assert.ok(doc.paragraphs.join(" ").includes("Winter 2026/2027"));
    assert.ok(doc.issuer.includes("Dr Sara Advisor") && doc.issuer.includes("Dr Coordinator"));
  });

  test("a rejection needs a reason and gives the wallet fee back", async () => {
    const before = await wallet(S);
    const res = await ask(S, "needs-advisor");
    assert.equal(await wallet(S), before - 40);
    assert.equal((await decide(ADV, res.body.request.id, { decision: "reject", reason: "no" })).status, 400);
    const done = await decide(ADV, res.body.request.id, { decision: "reject", reason: "This document is not needed for your case." });
    assert.equal(done.body.request.status, "Rejected");
    assert.equal(done.body.request.paymentStatus, "Refunded");
    assert.equal(done.body.request.lastDecision.reason, "This document is not needed for your case.");
    assert.equal(await wallet(S), before);
    const credit = await WalletTransaction.findOne({ student: ready._id, type: "credit", relatedType: "documentRequest" });
    assert.equal(credit.amount, 40);
    assert.ok(await Notification.findOne({ recipient: ready._id, title: "Request rejected" }));
    assert.equal((await ask(S, "needs-advisor")).status, 201);
  });

  test("asking for more information pauses the request until the student answers", async () => {
    const open = await DocumentRequest.findOne({ typeKey: "needs-advisor", status: "Pending" });
    const asked = await decide(ADV, open._id, { decision: "moreInfo", reason: "Which office asked you for this?" });
    assert.equal(asked.body.request.status, "MoreInfoNeeded");
    assert.equal(asked.body.request.lastDecision.reason, "Which office asked you for this?");
    assert.equal((await decide(ADV, open._id, { decision: "approve" })).status, 409);
    assert.equal((await call("POST", `/requests/${open._id}/reply`, S2, { message: "hello" })).status, 404);
    assert.equal((await call("POST", `/requests/${open._id}/reply`, S, { message: "x" })).status, 400);
    const replied = await call("POST", `/requests/${open._id}/reply`, S, { message: "The embassy asked for it." });
    assert.equal(replied.body.request.status, "Pending");
    assert.equal((await call("POST", `/requests/${open._id}/reply`, S, { message: "again again" })).status, 409);
    assert.equal((await decide(ADV, open._id, { decision: "approve" })).body.request.status, "Issued");
  });

  test("a rejected card payment is refunded through Paymob, and a failed refund is flagged for the admin", async () => {
    const calls = [];
    const make = (ok) => async (url, init) => {
      calls.push({ url, body: JSON.parse(init.body) });
      return { ok, status: ok ? 200 : 500, json: async () => ({ success: ok }) };
    };
    const config = { secretKey: "sk", publicKey: "pk", hmacSecret: "h", integrationId: 1, notificationUrl: "https://x/cb", redirectionUrl: "https://x/r", billingPhone: "+201", baseUrl: "https://paymob.test", checkoutBase: "https://c.test/" };
    const type = await DocumentType.findOne({ key: "official-transcript" });
    const mk = async (n) => {
      const student = await User.findOne({ email: S2 });
      return DocumentRequest.create({ requestId: `REQ-T-${n}`, student: student._id, documentType: type._id, typeKey: "official-transcript", typeName: type.name, templateKey: type.templateKey, fee: 150, approvalFlow: ["coordinator"], status: "Pending", awaiting: "coordinator", paymentStatus: "Paid", amountPaid: 150, paymentMethod: "card", gateway: { reference: `DOC-T-${n}`, amountPiastres: 15000, transactionId: String(900 + n) }, open: true });
    };
    setPaymobTestOverrides({ config, fetchImpl: make(true) });
    const a = await mk(1);
    const ok = await decide(COORD, a._id, { decision: "reject", reason: "Records do not match." });
    assert.equal(ok.body.request.paymentStatus, "Refunded");
    assert.equal(calls[0].url, "https://paymob.test/api/acceptance/void_refund/refund");
    assert.deepEqual(calls[0].body, { transaction_id: 901, amount_cents: 15000 });

    setPaymobTestOverrides({ config, fetchImpl: make(false) });
    const b = await mk(2);
    const bad = await decide(COORD, b._id, { decision: "reject", reason: "Records do not match." });
    assert.equal(bad.body.request.status, "Rejected");
    assert.equal(bad.body.request.paymentStatus, "Paid");
    assert.ok(await DocumentEvent.findOne({ eventType: "Refund needs attention" }));
    assert.ok(await Notification.findOne({ title: "Card refund needs attention" }));
  });

  test("only the administrator can revoke, a reason is required, and the check then says revoked", async () => {
    const doc = await IssuedDocument.findOne({ typeKey: "recommendation-letter" });
    assert.equal((await call("POST", `/issued/${doc._id}/revoke`, S, { reason: "I changed my mind" })).status, 403);
    assert.equal((await call("POST", `/issued/${doc._id}/revoke`, ADMIN, { reason: "no" })).status, 400);
    const res = await call("POST", `/issued/${doc._id}/revoke`, ADMIN, { reason: "Issued by mistake." });
    assert.equal(res.body.document.status, "Revoked");
    assert.equal((await call("POST", `/issued/${doc._id}/revoke`, ADMIN, { reason: "Issued by mistake." })).status, 409);
    const check = await call("GET", `/${doc.verificationCode}`, undefined, undefined, "/api/verify");
    assert.equal(check.body.state, "revoked");
    assert.ok(await Notification.findOne({ recipient: ready._id, title: "A document was revoked" }));
    assert.ok(await DocumentEvent.findOne({ eventType: "Document revoked" }));
  });

  test("replacing issues a new ID, retires the old one and points to the new one", async () => {
    const old = await IssuedDocument.findOne({ typeKey: "enrollment-certificate" });
    const res = await call("POST", `/issued/${old._id}/replace`, ADMIN, { reason: "The faculty name was wrong." });
    assert.equal(res.status, 200);
    assert.notEqual(res.body.document.documentId, old.documentId);
    assert.equal(res.body.document.status, "Active");
    const check = await call("GET", `/${old.verificationCode}`, undefined, undefined, "/api/verify");
    assert.equal(check.body.state, "replaced");
    assert.equal(check.body.replacedBy, res.body.document.documentId);
    const fresh = await IssuedDocument.findOne({ documentId: res.body.document.documentId }).select("+pdf");
    assert.equal(fresh.pdf.subarray(0, 4).toString(), "%PDF");
    assert.equal((await call("POST", `/issued/${old._id}/replace`, ADMIN, { reason: "Again please" })).status, 409);
    const all = (await call("GET", "/issued?search=Ready", ADMIN)).body.documents;
    assert.ok(all.length >= 4);
  });

  test("an expired document is reported as expired, and the student is warned once before and once after", async () => {
    const doc = await IssuedDocument.findOne({ typeKey: "official-transcript" });
    await IssuedDocument.updateOne({ _id: doc._id }, { expiresAt: new Date(Date.now() + 3 * day) });
    const first = await sweepExpiry();
    assert.equal(first.warned, 1);
    assert.equal((await sweepExpiry()).warned, 0);
    await IssuedDocument.updateOne({ _id: doc._id }, { expiresAt: new Date(Date.now() - 1000) });
    const check = await call("GET", `/${doc.verificationCode}`, undefined, undefined, "/api/verify");
    assert.equal(check.body.state, "expired");
    assert.equal((await sweepExpiry()).expired, 1);
    assert.equal((await sweepExpiry()).expired, 0);
    assert.equal((await call("GET", "/my-documents", S)).body.documents.find((d) => d.id === String(doc._id)).status, "Expired");
    assert.ok(await Notification.findOne({ recipient: ready._id, title: "A document has expired" }));
  });
});
