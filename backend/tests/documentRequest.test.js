import { after, before, describe, test } from "node:test";
import assert from "node:assert/strict";
import express from "express";
import mongoose from "mongoose";
import { MongoMemoryServer } from "mongodb-memory-server";
import crypto from "node:crypto";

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
import paymobCallbackRoutes from "../routes/paymobCallbackRoutes.js";
import { resetPaymobTestOverrides, setPaymobTestOverrides } from "../services/paymobAdapter.js";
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
    process.env.NODE_ENV = "test";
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

    server = express().use(express.json()).use("/api/payments/paymob", paymobCallbackRoutes).use(authenticate).use("/api/documents", documentRoutes).listen(0);
    await new Promise((resolve) => server.once("listening", resolve));
    baseUrl = `http://127.0.0.1:${server.address().port}`;
  });

  after(async () => {
    resetPaymobTestOverrides();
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


  /* ---------------------------------------------------------------------------- card payment (Paymob) */
  const CONFIG = { secretKey: "sk_test", publicKey: "pk_test", hmacSecret: "hmac_test_secret", integrationId: 4242, notificationUrl: "https://example.test/api/payments/paymob/callback", redirectionUrl: "https://example.test/return", billingPhone: "+201000000000", baseUrl: "https://paymob.test", checkoutBase: "https://checkout.paymob.test/" };
  let intentionBodies = [];
  let paymobDown = false;
  let counter = 100;
  const fakeFetch = async (url, options) => {
    if (paymobDown) throw new Error("network");
    intentionBodies.push(JSON.parse(options.body));
    counter += 1;
    return { ok: true, status: 201, json: async () => ({ client_secret: `cs_${counter}`, id: counter, intention_order_id: 9000 + counter }) };
  };
  const HMAC_FIELDS = [["amount_cents"], ["created_at"], ["currency"], ["error_occured"], ["has_parent_transaction"], ["id"], ["integration_id"], ["is_3d_secure"], ["is_auth"], ["is_capture"], ["is_refunded"], ["is_standalone_payment"], ["is_voided"], ["order", "id"], ["owner"], ["pending"], ["source_data", "pan"], ["source_data", "sub_type"], ["source_data", "type"], ["success"]];
  const sign = (t) => crypto.createHmac("sha512", CONFIG.hmacSecret).update(HMAC_FIELDS.map((path) => String(path.reduce((o, k) => o?.[k], t))).join("")).digest("hex");
  const transactionFor = (request, extra = {}) => ({
    amount_cents: request.gateway.amountPiastres, created_at: "2026-12-07T10:00:00", currency: "EGP", error_occured: false, has_parent_transaction: false, id: 5550001 + Math.floor(Math.random() * 1000),
    integration_id: CONFIG.integrationId, is_3d_secure: true, is_auth: false, is_capture: false, is_refunded: false, is_standalone_payment: true, is_voided: false,
    order: { id: Number(request.gateway.orderId), merchant_order_id: request.gateway.reference }, owner: 1, pending: false,
    source_data: { pan: "2346", sub_type: "Visa", type: "card" }, success: true, ...extra,
  });
  const callback = async (transaction, hmac = sign(transaction)) => {
    const response = await fetch(`${baseUrl}/api/payments/paymob/callback?hmac=${hmac}`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ type: "TRANSACTION", obj: transaction }) });
    return { status: response.status, body: await response.json() };
  };
  const stored = (requestId) => DocumentRequest.findOne({ requestId });
  const payByCard = (email, typeKey, extra = {}) => ask(email, typeKey, { paymentMethod: "card", ...extra });

  test("card payment is refused with a clear message while Paymob is not configured", async () => {
    const res = await payByCard(PROB, "paid-b");
    assert.equal(res.status, 503);
    assert.equal(res.body.error.code, "CARD_UNAVAILABLE");
    assert.equal(await DocumentRequest.countDocuments({ typeKey: "paid-b" }), 0);
    assert.equal((await call("GET", "/catalogue/paid-b", PROB)).body.document.cardAvailable, false);
    setPaymobTestOverrides({ config: CONFIG, fetchImpl: fakeFetch });
    assert.equal((await call("GET", "/catalogue/paid-b", PROB)).body.document.cardAvailable, true);
  });

  test("paying by card sends the student to Paymob and waits, without touching the wallet", async () => {
    await User.updateOne({ email: PROB }, { walletBalance: 77 });
    const res = await payByCard(PROB, "paid-b");
    assert.equal(res.status, 201);
    const r = res.body.request;
    assert.equal(r.status, "AwaitingPayment");
    assert.equal(r.paymentStatus, "Pending");
    assert.equal(r.paymentMethod, "card");
    assert.equal(r.awaiting, null);
    assert.deepEqual(r.steps.map((x) => x.label), ["Submitted", "Card payment", "Document issued"]);
    const url = new URL(res.body.checkoutUrl);
    assert.equal(url.origin, "https://checkout.paymob.test");
    assert.equal(url.searchParams.get("publicKey"), "pk_test");
    assert.match(url.searchParams.get("clientSecret"), /^cs_/);
    // what was sent to Paymob: the fee in piastres, our reference, and no card data at all
    const sent = intentionBodies.at(-1);
    assert.equal(sent.amount, 15000);
    assert.equal(sent.currency, "EGP");
    assert.equal(sent.special_reference, `DOC-${r.requestId}`);
    assert.deepEqual(sent.payment_methods, [4242]);
    assert.equal(JSON.stringify(sent).includes("cvc"), false);
    assert.equal(await wallet(PROB), 77);
    assert.equal((await stored(r.requestId)).gateway.orderId.startsWith("9"), true);
    assert.equal(await Notification.countDocuments({ title: "Document request to review", message: new RegExp(r.requestId) }), 0);
  });

  test("card details are never accepted by this server", async () => {
    const res = await payByCard(READY, "paid-a", { card: { number: "4242424242424242" } });
    assert.equal(res.status, 400);
    assert.equal(res.body.error.code, "PAYMENT_DETAILS_NOT_ACCEPTED");
  });

  test("while a card payment is open the same document cannot be requested again", async () => {
    assert.equal((await ask(PROB, "paid-b")).status, 409);
    assert.equal((await payByCard(PROB, "paid-b")).status, 409);
  });

  test("a payment with a bad signature or the wrong amount is ignored", async () => {
    const r = await DocumentRequest.findOne({ typeKey: "paid-b", status: "AwaitingPayment" });
    const t = transactionFor(r);
    assert.equal((await callback(t, "deadbeef")).status, 401);
    const wrongAmount = transactionFor(r, { amount_cents: 100 });
    assert.equal((await callback(wrongAmount)).status, 422);
    const unknown = transactionFor(r, { order: { id: 1, merchant_order_id: "DOC-REQ-0000-000000" } });
    assert.equal((await callback(unknown)).status, 422);
    assert.equal((await DocumentRequest.findById(r._id)).status, "AwaitingPayment");
  });

  test("a payment that is still pending changes nothing", async () => {
    const r = await DocumentRequest.findOne({ typeKey: "paid-b", status: "AwaitingPayment" });
    const res = await callback(transactionFor(r, { pending: true }));
    assert.equal(res.status, 200);
    assert.equal((await DocumentRequest.findById(r._id)).status, "AwaitingPayment");
  });

  test("when Paymob confirms the payment the request moves on, and a repeat of the same message does nothing more", async () => {
    const r = await DocumentRequest.findOne({ typeKey: "paid-b", status: "AwaitingPayment" });
    const t = transactionFor(r);
    const res = await callback(t);
    assert.equal(res.status, 200);
    assert.equal(res.body.status, "paid");
    const done = await DocumentRequest.findById(r._id);
    assert.equal(done.paymentStatus, "Paid");
    assert.equal(done.amountPaid, 150);
    assert.equal(done.status, "Approved");
    assert.equal(done.cardLast4, "2346");
    assert.equal(done.cardBrand, "Visa");
    assert.equal(done.gateway.transactionId, String(t.id));
    const received = await DocumentEvent.countDocuments({ request: r._id, eventType: "Payment received" });
    const notes = await Notification.countDocuments({ title: "Document request received", message: new RegExp(r.requestId) });
    assert.equal(received, 1);
    assert.equal(notes, 1);
    // Paymob may deliver the same result twice
    assert.equal((await callback(t)).status, 200);
    assert.equal(await DocumentEvent.countDocuments({ request: r._id, eventType: "Payment received" }), 1);
    assert.equal(await Notification.countDocuments({ title: "Document request received", message: new RegExp(r.requestId) }), 1);
    assert.equal(await wallet(PROB), 77);
  });

  test("a card payment for a document that needs approval is routed to the approver once paid", async () => {
    await User.updateOne({ email: BARE }, { walletBalance: 0 });
    const res = await payByCard(READY, "needs-advisor");
    assert.equal(res.status, 201);
    const r = await stored(res.body.request.requestId);
    assert.equal(r.status, "AwaitingPayment");
    assert.equal(r.awaiting, null);
    assert.equal(await Notification.countDocuments({ recipient: advisor._id, message: new RegExp(r.requestId) }), 0);
    await callback(transactionFor(r));
    const done = await stored(r.requestId);
    assert.equal(done.status, "Pending");
    assert.equal(done.awaiting, "advisor");
    assert.equal(await Notification.countDocuments({ recipient: advisor._id, message: new RegExp(r.requestId) }), 1);
  });

  test("a failed card payment cancels the request, tells the student, and lets them ask again", async () => {
    await DocumentRequest.updateOne({ typeKey: "paid-b" }, { open: false, status: "Issued" });
    const res = await payByCard(PROB, "paid-b");
    const r = await stored(res.body.request.requestId);
    const out = await callback(transactionFor(r, { success: false, error_occured: false }));
    assert.equal(out.body.status, "failed");
    const failed = await stored(r.requestId);
    assert.equal(failed.status, "Cancelled");
    assert.equal(failed.paymentStatus, "Failed");
    assert.equal(failed.open, false);
    assert.equal(await Notification.countDocuments({ title: "Card payment failed", message: new RegExp(r.requestId) }), 1);
    assert.equal((await payByCard(PROB, "paid-b")).status, 201);
  });

  test("if Paymob cannot be reached the request is removed and nothing is charged", async () => {
    await DocumentRequest.updateOne({ typeKey: "paid-a", student: ready._id }, { open: false });
    paymobDown = true;
    const before = await DocumentRequest.countDocuments();
    const res = await payByCard(READY, "paid-a");
    paymobDown = false;
    assert.equal(res.status, 502);
    assert.equal(res.body.error.code, "PAYMENT_PAGE_UNAVAILABLE");
    assert.equal(await DocumentRequest.countDocuments(), before);
    assert.equal(await wallet(READY), 50);
  });

  test("an unpaid card request clears itself after 30 minutes and no longer blocks the student", async () => {
    const res = await payByCard(READY, "paid-a");
    assert.equal(res.status, 201);
    await DocumentRequest.updateOne({ requestId: res.body.request.requestId }, { submittedAt: new Date(Date.now() - 31 * 60 * 1000) });
    const mine = (await call("GET", "/requests", READY)).body.requests.find((x) => x.requestId === res.body.request.requestId);
    assert.equal(mine.status, "Cancelled");
    assert.equal(mine.paymentStatus, "Failed");
    assert.ok(await DocumentEvent.findOne({ eventType: "Payment not completed" }));
    assert.equal((await payByCard(READY, "paid-a")).status, 201);
  });

  test("a card payment that lands after the request was cancelled is flagged for a refund, not silently kept", async () => {
    const r = await DocumentRequest.findOne({ typeKey: "paid-a", status: "AwaitingPayment", student: ready._id });
    const cancel = await call("POST", `/requests/${r._id}/cancel`, READY);
    assert.equal(cancel.status, 200);
    assert.equal(cancel.body.request.status, "Cancelled");
    const late = await callback(transactionFor(r));
    assert.equal(late.body.status, "needsRefund");
    assert.equal((await DocumentRequest.findById(r._id)).status, "Cancelled");
    assert.ok(await DocumentEvent.findOne({ eventType: "Payment needs attention" }));
    const admin = await User.findOne({ role: "administrator" });
    assert.equal(await Notification.countDocuments({ recipient: admin._id, title: "Card payment needs a refund" }), 1);
  });

  test("only an unpaid card request can be cancelled by the student", async () => {
    const approved = await DocumentRequest.findOne({ student: ready._id, status: "Approved" });
    assert.equal((await call("POST", `/requests/${approved._id}/cancel`, READY)).status, 409);
    assert.equal((await call("POST", `/requests/${approved._id}/cancel`, PROB)).status, 409);
  });

  test("the page a student returns to can read one of their own requests, and nobody else's", async () => {
    const mine = await DocumentRequest.findOne({ student: ready._id });
    assert.equal((await call("GET", `/requests/${mine._id}`, READY)).body.request.requestId, mine.requestId);
    assert.equal((await call("GET", `/requests/${mine._id}`, PROB)).status, 404);
  });

  test("a free document needs no payment method, even if a card is asked for", async () => {
    const res = await payByCard(BARE, "enrollment-certificate");
    assert.equal(res.status, 201);
    assert.equal(res.body.request.paymentMethod, "none");
    assert.equal(res.body.request.paymentStatus, "NotRequired");
    assert.equal(res.body.checkoutUrl, undefined);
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
    assert.equal(res.body.document.walletBalance, 50);
    assert.equal(res.body.document.fee, 150);
    assert.equal((await call("GET", "/catalogue/nothing", READY)).status, 404);
  });
});
