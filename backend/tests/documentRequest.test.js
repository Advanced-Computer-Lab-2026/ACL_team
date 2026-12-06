import { after, before, describe, test } from "node:test";
import assert from "node:assert/strict";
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
import documentRoutes from "../routes/documentRoutes.js";
import authenticate from "../middleware/authenticate.js";
import { signToken } from "../services/authService.js";
import { DOCUMENTS } from "../seed/documents/catalogue.js";

/* Feature 4, step 3: asking for a document - eligibility, payment from the wallet, and routing. In-memory MongoDB only. */
describe("Official documents - requests", { concurrency: false }, () => {
  let mongo;
  let server;
  let baseUrl;
  let ready;
  let advisor;

  async function call(method, path, email, body) {
    const headers = { "Content-Type": "application/json" };
    if (email) headers.Authorization = `Bearer ${signToken(await User.findOne({ email }))}`;
    const response = await fetch(`${baseUrl}/api/documents${path}`, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) });
    const text = await response.text();
    return { status: response.status, body: text ? JSON.parse(text) : null };
  }
  const ask = (email, typeKey, extra = {}) => call("POST", "/requests", email, { typeKey, purpose: "Visa application", ...extra });
  const wallet = async (email) => (await User.findOne({ email })).walletBalance;

  const day = 24 * 60 * 60 * 1000;
  const READY = "ready@student.guc.edu.eg";
  const PROB = "prob@student.guc.edu.eg";
  const BARE = "bare@student.guc.edu.eg";

  before(async () => {
    process.env.JWT_SECRET = process.env.JWT_SECRET || "documents-request-secret";
    mongo = await MongoMemoryServer.create();
    await mongoose.connect(mongo.getUri());
    await Promise.all([DocumentRequest.init(), DocumentType.init(), DocumentTemplate.init()]);

    advisor = await User.create({ fullName: "Dr Advisor", email: "adv@guc.edu.eg", password: "x", role: "advisor", active: true });
    await User.create([
      { fullName: "Coordinator", email: "coord@guc.edu.eg", password: "x", role: "coordinator", active: true },
      { fullName: "Coordinator Two", email: "coord2@guc.edu.eg", password: "x", role: "coordinator", active: true },
      { fullName: "Admin", email: "admin@guc.edu.eg", password: "x", role: "administrator", active: true },
    ]);
    [ready] = await User.create([
      { fullName: "Ready Student", email: READY, password: "x", role: "student", studentType: "advising", studentId: "64-80001", gpa: 1.9, academicStanding: "Good Academic Standing", enrollmentStatus: "active", assignedAdvisor: advisor._id, walletBalance: 1000, active: true },
      { fullName: "Probation Student", email: PROB, password: "x", role: "student", studentType: "advising", studentId: "64-80002", gpa: 3.9, academicStanding: "Probation", enrollmentStatus: "active", assignedAdvisor: advisor._id, walletBalance: 500, active: true },
      { fullName: "New Student", email: BARE, password: "x", role: "student", studentType: "normal", studentId: "64-80003", enrollmentStatus: "active", walletBalance: 0, active: true },
    ]);

    const course = await Course.create({ code: "CSEN 603", name: "Software Engineering", creditHours: 4 });
    const term = await AcademicTerm.create({
      academicYear: "2026/2027", season: "Winter",
      termStart: new Date(Date.now() - 30 * day), termEnd: new Date(Date.now() + 90 * day),
      teachingStart: new Date(Date.now() - 20 * day), teachingEnd: new Date(Date.now() + 80 * day),
      advisingDeadline: new Date(Date.now() + 10 * day), swapDeadline: new Date(Date.now() + 20 * day),
    });
    for (const email of [READY, PROB]) {
      const s = await User.findOne({ email });
      await StudentSchedule.create({ student: s._id, term: term._id, studentType: "advising", status: "Draft", courses: [course._id] });
      await AcademicRecord.create({ student: s._id, course: course._id, courseCode: "CSEN 603", academicYear: "2025/2026", season: "Winter", status: "passed", grade: "B", gradePoints: 2.7, creditHours: 4 });
    }
    await GraduationPlan.create({ student: ready._id, advisor: advisor._id, status: "Accepted", assignments: [] });

    for (const d of DOCUMENTS) {
      const { template, ...config } = d;
      await DocumentTemplate.create({ key: d.key, version: 1, title: template.title, body: template.body });
      await DocumentType.create({ ...config, templateKey: d.key });
    }
    // two extra paid documents for the race test, and one that needs an advisor but does not check for one
    await DocumentTemplate.create([
      { key: "paid-a", version: 1, title: "Paid A", body: "{{studentName}} holds the first paid document." },
      { key: "paid-b", version: 1, title: "Paid B", body: "{{studentName}} holds the second paid document." },
      { key: "needs-advisor", version: 1, title: "Needs advisor", body: "{{studentName}} needs an advisor for this one." },
    ]);
    await DocumentType.create([
      { key: "paid-a", name: "Paid A", fee: 150, eligibility: ["activeStudent"], approvalFlow: [], templateKey: "paid-a" },
      { key: "paid-b", name: "Paid B", fee: 150, eligibility: ["activeStudent"], approvalFlow: [], templateKey: "paid-b" },
      { key: "needs-advisor", name: "Needs advisor", fee: 40, eligibility: ["activeStudent"], approvalFlow: ["advisor"], templateKey: "needs-advisor" },
    ]);

    server = express().use(express.json()).use(authenticate).use("/api/documents", documentRoutes).listen(0);
    await new Promise((resolve) => server.once("listening", resolve));
    baseUrl = `http://127.0.0.1:${server.address().port}`;
  });

  after(async () => {
    server?.close();
    await mongoose.disconnect();
    await mongo?.stop();
  });

  test("only a student can ask for a document", async () => {
    assert.equal((await call("POST", "/requests", undefined, { typeKey: "enrollment-certificate", purpose: "Visa" })).status, 401);
    assert.equal((await ask("admin@guc.edu.eg", "enrollment-certificate")).status, 403);
    assert.equal((await ask("adv@guc.edu.eg", "enrollment-certificate")).status, 403);
  });

  test("a free document that needs no approval is accepted at once and nothing is charged", async () => {
    const res = await ask(READY, "enrollment-certificate");
    assert.equal(res.status, 201);
    const r = res.body.request;
    assert.match(r.requestId, /^REQ-\d{4}-\d{6}$/);
    assert.equal(r.status, "Approved");
    assert.equal(r.awaiting, null);
    assert.equal(r.paymentStatus, "NotRequired");
    assert.equal(await wallet(READY), 1000);
    assert.deepEqual(r.steps.map((s) => s.label), ["Submitted", "Document issued"]);
    assert.equal(await Notification.countDocuments({ recipient: ready._id, title: "Document request received" }), 1);
    assert.ok(await DocumentEvent.findOne({ eventType: "Approved automatically" }));
  });

  test("a paid document takes the fee from the wallet once, and records the payment", async () => {
    const res = await ask(READY, "good-standing-certificate");
    assert.equal(res.status, 201);
    assert.equal(res.body.request.paymentStatus, "Paid");
    assert.equal(await wallet(READY), 950);
    const tx = await WalletTransaction.findOne({ relatedType: "documentRequest" });
    assert.equal(tx.type, "debit");
    assert.equal(tx.amount, 50);
    assert.equal(tx.balanceAfter, 950);
    const stored = await DocumentRequest.findOne({ requestId: res.body.request.requestId });
    assert.equal(stored.amountPaid, 50);
    assert.equal(String(stored.paymentTransaction), String(tx._id));
    assert.ok(await DocumentEvent.findOne({ eventType: "Payment received" }));
  });

  test("request numbers are unique and increasing", async () => {
    const numbers = (await DocumentRequest.find().sort({ createdAt: 1 })).map((r) => r.requestId);
    assert.equal(new Set(numbers).size, numbers.length);
    assert.ok(numbers.every((n, i) => i === 0 || n > numbers[i - 1]));
  });

  test("a document reviewed by the Coordinator goes to the Coordinators", async () => {
    const res = await ask(READY, "official-transcript");
    assert.equal(res.status, 201);
    assert.equal(res.body.request.status, "Pending");
    assert.equal(res.body.request.awaiting, "coordinator");
    assert.deepEqual(res.body.request.steps.map((s) => [s.label, s.state]), [["Submitted", "done"], ["Coordinator review", "current"], ["Document issued", "todo"]]);
    assert.equal(await wallet(READY), 800);
    const coordinators = await User.find({ role: "coordinator" });
    for (const c of coordinators) assert.equal(await Notification.countDocuments({ recipient: c._id, title: "Document request to review" }), 1);
  });

  test("a document with two approvals starts with the student's own advisor", async () => {
    const res = await ask(READY, "expected-graduation-letter");
    assert.equal(res.status, 201);
    assert.equal(res.body.request.awaiting, "advisor");
    assert.deepEqual(res.body.request.steps.map((s) => s.label), ["Submitted", "Advisor review", "Coordinator review", "Document issued"]);
    assert.equal(await Notification.countDocuments({ recipient: advisor._id, title: "Document request to review" }), 1);
    assert.equal(await wallet(READY), 700);
  });

  test("the same document cannot be requested twice while the first is still open, and the second is not charged", async () => {
    const before = await wallet(READY);
    const res = await ask(READY, "official-transcript");
    assert.equal(res.status, 409);
    assert.equal(res.body.error.code, "ALREADY_REQUESTED");
    assert.equal(await wallet(READY), before);
    assert.equal(await DocumentRequest.countDocuments({ student: ready._id, typeKey: "official-transcript" }), 1);
  });

  test("a student who does not qualify is told why and is not charged", async () => {
    const res = await ask(PROB, "good-standing-certificate");
    assert.equal(res.status, 422);
    assert.equal(res.body.error.code, "NOT_ELIGIBLE");
    assert.match(res.body.error.message, /probation/i);
    assert.equal(await wallet(PROB), 500);
    assert.equal(await DocumentRequest.countDocuments({ student: (await User.findOne({ email: PROB }))._id }), 0);
  });

  test("a student with too little in the wallet is refused and nothing changes", async () => {
    const res = await ask(PROB, "official-transcript");
    assert.equal(res.status, 201);
    await User.updateOne({ email: PROB }, { walletBalance: 20 });
    const poor = await ask(PROB, "paid-a");
    assert.equal(poor.status, 402);
    assert.equal(poor.body.error.code, "INSUFFICIENT_FUNDS");
    assert.equal(await wallet(PROB), 20);
    assert.equal(await DocumentRequest.countDocuments({ typeKey: "paid-a" }), 0);
  });

  test("a document that needs an advisor is refused, before charging, when the student has none", async () => {
    await User.updateOne({ email: BARE }, { walletBalance: 100 });
    const res = await ask(BARE, "needs-advisor");
    assert.equal(res.status, 422);
    assert.equal(res.body.error.code, "NO_ADVISOR");
    assert.equal(await wallet(BARE), 100);
  });

  test("the purpose and the language are checked", async () => {
    assert.equal((await ask(READY, "paid-a", { purpose: "" })).body.error.code, "PURPOSE_REQUIRED");
    assert.equal((await ask(READY, "paid-a", { purpose: "ab" })).body.error.code, "PURPOSE_REQUIRED");
    assert.equal((await ask(READY, "paid-a", { language: "ar" })).body.error.code, "LANGUAGE_NOT_OFFERED");
    assert.equal(await DocumentRequest.countDocuments({ typeKey: "paid-a" }), 0);
  });

  test("a document that is hidden or does not exist cannot be requested", async () => {
    assert.equal((await ask(READY, "no-such-document")).status, 404);
    await DocumentType.updateOne({ key: "paid-b" }, { active: false });
    assert.equal((await ask(READY, "paid-b")).status, 404);
    await DocumentType.updateOne({ key: "paid-b" }, { active: true });
  });

  test("two requests made at the same moment cannot spend more than the wallet holds", async () => {
    await User.updateOne({ email: READY }, { walletBalance: 200 });
    const [a, b] = await Promise.all([ask(READY, "paid-a"), ask(READY, "paid-b")]);
    assert.deepEqual([a.status, b.status].sort(), [201, 402]);
    assert.equal(await wallet(READY), 50);
    assert.equal(await DocumentRequest.countDocuments({ typeKey: { $in: ["paid-a", "paid-b"] } }), 1);
  });


  const card = (number = "4242 4242 4242 4242", extra = {}) => ({ number, expMonth: 12, expYear: new Date().getFullYear() + 2, cvc: "123", holder: "Ready Student", ...extra });

  test("a document can be paid by card instead of the wallet, and the card itself is never kept", async () => {
    await User.updateOne({ email: BARE }, { walletBalance: 5 });
    const eligible = await User.findOne({ email: PROB });
    await User.updateOne({ _id: eligible._id }, { walletBalance: 77 });
    const txBefore = await WalletTransaction.countDocuments({ student: eligible._id, relatedType: "documentRequest" });
    const res = await ask(PROB, "paid-b", { paymentMethod: "card", card: card() });
    assert.equal(res.status, 201);
    assert.equal(res.body.request.paymentMethod, "card");
    assert.equal(res.body.request.cardLast4, "4242");
    assert.equal(res.body.request.cardBrand, "Visa");
    assert.equal(res.body.request.paymentStatus, "Paid");
    // the wallet was not touched and no wallet transaction was written
    assert.equal(await wallet(PROB), 77);
    assert.equal(await WalletTransaction.countDocuments({ student: eligible._id, relatedType: "documentRequest" }), txBefore);
    const stored = await DocumentRequest.findOne({ requestId: res.body.request.requestId });
    assert.match(stored.paymentReference, /^CARD-[0-9A-F]{10}$/);
    // nothing in the database or the log holds the card number or code
    const everything = JSON.stringify([await DocumentRequest.find().lean(), await DocumentEvent.find().lean(), await Notification.find().lean()]);
    assert.equal(everything.includes("4242424242424242"), false);
    assert.equal(everything.includes("4242 4242 4242 4242"), false);
    assert.ok(await DocumentEvent.findOne({ summary: /card ending 4242/ }));
  });

  test("a declined card, a bad number and an expired card stop the request without charging anything", async () => {
    const others = await User.findOne({ email: READY });
    await User.updateOne({ _id: others._id }, { walletBalance: 900 });
    const declined = await ask(READY, "paid-a", { paymentMethod: "card", card: card("4000 0000 0000 0002") });
    assert.equal(declined.status, 402);
    assert.equal(declined.body.error.code, "CARD_DECLINED");
    const noFunds = await ask(READY, "paid-a", { paymentMethod: "card", card: card("4000000000009995") });
    assert.equal(noFunds.body.error.code, "CARD_DECLINED");
    assert.equal((await ask(READY, "paid-a", { paymentMethod: "card", card: card("1234 5678 9012 3456") })).body.error.code, "CARD_INVALID");
    assert.equal((await ask(READY, "paid-a", { paymentMethod: "card", card: card("4242424242424242", { expYear: 2020 }) })).body.error.code, "CARD_INVALID");
    assert.equal((await ask(READY, "paid-a", { paymentMethod: "card", card: card("4242424242424242", { cvc: "1" }) })).body.error.code, "CARD_INVALID");
    assert.equal((await ask(READY, "paid-a", { paymentMethod: "card" })).body.error.code, "CARD_INVALID");
    assert.equal(await wallet(READY), 900);
    assert.equal(await DocumentRequest.countDocuments({ student: others._id, typeKey: "paid-a" }), 0);
  });

  test("a free document needs no payment method, even if a card is sent", async () => {
    const res = await ask(BARE, "enrollment-certificate", { paymentMethod: "card", card: card() });
    assert.equal(res.status, 201);
    assert.equal(res.body.request.paymentMethod, "none");
    assert.equal(res.body.request.paymentStatus, "NotRequired");
  });

  test("a student who pays by card does not need money in the wallet", async () => {
    const res = await ask(BARE, "paid-a", { paymentMethod: "card", card: card() });
    assert.equal(res.status, 201);
    assert.equal(await wallet(BARE), 5);
  });

  test("a student sees only their own requests, newest first, with where each one stands", async () => {
    const mine = (await call("GET", "/requests", READY)).body.requests;
    assert.ok(mine.length >= 4);
    assert.ok(mine.every((r) => r.typeName));
    assert.ok(mine.some((r) => r.status === "Pending" && r.awaiting === "advisor"));
    for (let i = 1; i < mine.length; i++) assert.ok(new Date(mine[i - 1].submittedAt) >= new Date(mine[i].submittedAt));
    const bare = (await call("GET", "/requests", BARE)).body.requests;
    assert.equal(bare.length, await DocumentRequest.countDocuments({ student: (await User.findOne({ email: BARE }))._id }));
    assert.ok(bare.every((r) => !mine.some((m) => m.id === r.id)));
    assert.equal((await call("GET", "/requests", "admin@guc.edu.eg")).status, 403);
  });

  test("the request form can read one document with the student's wallet", async () => {
    const res = await call("GET", "/catalogue/official-transcript", READY);
    assert.equal(res.status, 200);
    assert.equal(res.body.document.walletBalance, 900);
    assert.equal(res.body.document.fee, 150);
    assert.equal((await call("GET", "/catalogue/nothing", READY)).status, 404);
  });
});
