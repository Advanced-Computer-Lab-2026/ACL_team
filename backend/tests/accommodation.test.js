import { after, before, describe, test } from "node:test";
import assert from "node:assert/strict";
import express from "express";
import mongoose from "mongoose";
import { MongoMemoryServer } from "mongodb-memory-server";

import User from "../models/User.js";
import AcademicTerm from "../models/AcademicTerm.js";
import AccommodationRequest from "../models/AccommodationRequest.js";
import Notification from "../models/Notification.js";
import accommodationRoutes from "../routes/accommodationRoutes.js";
import authenticate from "../middleware/authenticate.js";
import { signToken } from "../services/authService.js";
import { activeFor } from "../services/accommodationService.js";
import { resetAiTestOverride, setAiTestOverride } from "../services/aiService.js";

/* Accessibility feature, step 2: requests for special arrangements. In-memory MongoDB only. */
describe("Special arrangements requests", { concurrency: false }, () => {
  let mongo;
  let server;
  let baseUrl;
  let term;
  const day = 86400000;
  const S = "s1@student.guc.edu.eg";
  const S2 = "s2@student.guc.edu.eg";
  const ADV = "adv@guc.edu.eg";
  const ADV2 = "adv2@guc.edu.eg";
  const COORD = "coord@guc.edu.eg";
  const iso = (offset) => new Date(Date.now() + offset * day).toISOString().slice(0, 10);

  async function call(method, path, email, body) {
    const form = body instanceof FormData;
    const headers = form ? {} : { "Content-Type": "application/json" };
    if (email) headers.Authorization = `Bearer ${signToken(await User.findOne({ email }))}`;
    const response = await fetch(`${baseUrl}/api/accommodations${path}`, { method, headers, body: body === undefined ? undefined : form ? body : JSON.stringify(body) });
    const text = await response.text();
    return { status: response.status, body: text ? JSON.parse(text) : null };
  }
  const base = { condition: "Injury or surgery", needs: ["stepFree"], details: "Broken leg, walking with crutches." };
  
  const excuse = (text = "excuse") => new Blob([`%PDF-1.4 ${text}`], { type: "application/pdf" });
  function formFor(fields, withFile = true, text) {
    const form = new FormData();
    for (const [k, v] of Object.entries(fields)) [].concat(v).forEach((x) => form.append(k, x));
    if (withFile) form.append("evidence", excuse(text), "excuse.pdf");
    return form;
  }
  const planned = (email = S, withFile = true) => call("POST", "/", email, formFor({ ...base, kind: "planned" }, withFile));
  const emergency = (email = S, extra = {}, withFile = true) => call("POST", "/", email, formFor({ ...base, kind: "emergency", startDate: iso(0), endDate: iso(30), ...extra }, withFile));

  before(async () => {
    process.env.JWT_SECRET = process.env.JWT_SECRET || "accommodation-secret";
    process.env.NODE_ENV = "test";
    mongo = await MongoMemoryServer.create();
    await mongoose.connect(mongo.getUri());
    const [adv, adv2] = await User.create([
      { fullName: "Dr Advisor", email: ADV, password: "x", role: "advisor", active: true },
      { fullName: "Dr Other", email: ADV2, password: "x", role: "advisor", active: true },
    ]);
    await User.create({ fullName: "Dr Coordinator", email: COORD, password: "x", role: "coordinator", active: true });
    await User.create([
      { fullName: "Student One", email: S, password: "x", role: "student", studentType: "advising", studentId: "64-90001", assignedAdvisor: adv._id, active: true },
      { fullName: "Student Two", email: S2, password: "x", role: "student", studentType: "advising", studentId: "64-90002", assignedAdvisor: adv2._id, active: true },
    ]);
    term = await AcademicTerm.create({
      academicYear: "2026/2027", season: "Winter",
      termStart: new Date(Date.now() - 30 * day), termEnd: new Date(Date.now() + 90 * day),
      teachingStart: new Date(Date.now() - 20 * day), teachingEnd: new Date(Date.now() + 80 * day),
      advisingDeadline: new Date(Date.now() - 25 * day), swapDeadline: new Date(Date.now() + 5 * day),
    });
    server = express().use(express.json()).use(authenticate).use("/api/accommodations", accommodationRoutes).listen(0);
    await new Promise((resolve) => server.once("listening", resolve));
    baseUrl = `http://127.0.0.1:${server.address().port}`;
  });

  after(async () => {
    resetAiTestOverride();
    server?.close();
    await mongoose.disconnect();
    await mongo?.stop();
  });

  test("checks the form", async () => {
    assert.equal((await call("POST", "/", S, { ...base, kind: "planned", needs: [] })).body.error.code, "INVALID_NEEDS");
    assert.equal((await call("POST", "/", S, { ...base, kind: "planned", details: "short" })).body.error.code, "DETAILS_TOO_SHORT");
    assert.equal((await emergency(S, { startDate: iso(5), endDate: iso(1) })).body.error.code, "INVALID_DATES");
    assert.equal((await emergency(S, {}, false)).body.error.code, "FILE_REQUIRED");
    assert.equal((await planned(S, false)).body.error.code, "FILE_REQUIRED");
    assert.equal((await emergency(S, { endDate: iso(400) })).body.error.code, "INVALID_DATES");
    assert.equal((await emergency(S, { startDate: iso(-20), endDate: iso(-5) })).body.error.code, "INVALID_DATES");
    assert.equal((await emergency(S, { startDate: iso(90), endDate: iso(100) })).body.error.code, "INVALID_DATES");
    assert.equal((await planned(COORD)).status, 403);
  });

  test("planned request goes advisor then coordinator and becomes active", async () => {
    const made = await planned();
    assert.equal(made.status, 200);
    const id = made.body.request.id;
    assert.equal(made.body.request.awaiting, "advisor");
    assert.equal((await planned()).body.error.code, "ALREADY_OPEN");

    // someone else's advisor cannot see or decide it
    assert.equal((await call("GET", `/${id}`, ADV2)).status, 404);
    assert.equal((await call("POST", `/${id}/decision`, ADV2, { decision: "approved" })).status, 404);
    // the coordinator cannot skip the advisor for a planned request
    assert.equal((await call("POST", `/${id}/decision`, COORD, { decision: "approved" })).body.error.code, "NOT_YOURS");

    assert.equal((await call("POST", `/${id}/decision`, ADV, { decision: "approved" })).body.request.awaiting, "coordinator");
    const done = await call("POST", `/${id}/decision`, COORD, { decision: "approved" });
    assert.equal(done.body.request.status, "Approved");
    assert.equal(done.body.request.shownStatus, "Active");
    assert.equal(done.body.request.provisional, false);

    const student = await User.findOne({ email: S });
    assert.equal((await activeFor(student._id)).length, 1);
    assert.ok(await Notification.findOne({ recipient: student._id, title: "Special arrangements approved" }));
  });

  test("planned requests close after the swap deadline, emergencies do not", async () => {
    await AccommodationRequest.deleteMany({});
    await AcademicTerm.updateOne({ _id: term._id }, { swapDeadline: new Date(Date.now() - day) });
    assert.equal((await planned()).body.error.code, "AFTER_SWAP_DEADLINE");
    assert.equal((await emergency()).status, 200);
  });

  test("the coordinator can grant an emergency right away and the advisor is told", async () => {
    await AccommodationRequest.deleteMany({});
    const id = (await emergency()).body.request.id;
    const view = await call("GET", `/${id}`, COORD);
    assert.equal(view.body.canGrantNow, true);
    const granted = await call("POST", `/${id}/decision`, COORD, { decision: "approved", note: "Urgent" });
    assert.equal(granted.body.request.status, "Approved");
    assert.equal(granted.body.request.provisional, true);
    const adv = await User.findOne({ email: ADV });
    assert.ok(await Notification.findOne({ recipient: adv._id, title: "Emergency arrangement granted" }));
  });

  test("rejecting needs a reason and the student can cancel", async () => {
    await AccommodationRequest.deleteMany({});
    const id = (await emergency()).body.request.id;
    assert.equal((await call("POST", `/${id}/decision`, ADV, { decision: "rejected" })).body.error.code, "REASON_REQUIRED");
    const rej = await call("POST", `/${id}/decision`, ADV, { decision: "rejected", note: "No supporting document" });
    assert.equal(rej.body.request.status, "Rejected");
    const again = (await emergency()).body.request.id;
    assert.equal((await call("POST", `/${again}/cancel`, S)).body.request.status, "Cancelled");
    assert.equal((await call("POST", `/${again}/cancel`, S)).status, 409);
  });

  test("review lists respect each reviewer's own students", async () => {
    await AccommodationRequest.deleteMany({});
    await emergency(S);
    await emergency(S2);
    assert.equal((await call("GET", "/review", ADV)).body.requests.length, 1);
    assert.equal((await call("GET", "/review", COORD)).body.requests.length, 2);
    assert.equal((await call("GET", "/review", S)).status, 403);
  });

  const good = (extra = {}) => async () => ({ readable: true, startDate: iso(1), endDate: iso(15), confidence: "high", stampPresent: true, stampNote: "Round clinic stamp", signaturePresent: true, issuer: "Al Nour Clinic", summary: "An injury, rest advised.", ...extra });
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));

  test("the student never talks to the analyst, the reviewers see its analysis", async () => {
    await AccommodationRequest.deleteMany({});
    let calls = 0;
    setAiTestOverride(async (...a) => { calls += 1; return good()(...a); });
    const made = await call("POST", "/", S, formFor({ ...base, kind: "emergency", startDate: iso(1), endDate: iso(15) }, true, "a"));
    assert.equal(made.status, 200);
    assert.equal((await fetch(`${baseUrl}/api/accommodations/read-excuse`, { method: "POST" })).status, 404);
    await wait(300);
    // the student sees nothing of it
    const mine = await call("GET", `/${made.body.request.id}`, S);
    assert.equal(mine.body.analysis, null);
    assert.equal(mine.body.approvalBlock, null);
    // nothing is read until a reviewer presses Analyze
    assert.equal(calls, 0);
    assert.equal((await call("GET", `/${made.body.request.id}`, ADV)).body.analysis, null);
    // the advisor does, and it was read only once
    const seen = await call("POST", `/${made.body.request.id}/analyze`, ADV, {});
    assert.equal(seen.body.analysis.agent.name, "Verity");
    assert.equal(seen.body.analysis.stampPresent, true);
    assert.equal(seen.body.analysis.accepted, true);
    assert.equal(seen.body.analysis.matchesStudent, true);
    assert.equal(calls, 1);
    // another advisor, and the student, cannot ask for it
    assert.equal((await call("POST", `/${made.body.request.id}/analyze`, ADV2, {})).status, 404);
    assert.equal((await call("POST", `/${made.body.request.id}/analyze`, S, {})).status, 403);
  });

  test("an excuse without a medical stamp can only be rejected", async () => {
    await AccommodationRequest.deleteMany({});
    setAiTestOverride(good({ stampPresent: false, stampNote: "Only a letterhead" }));
    const id = (await emergency()).body.request.id;
    await wait(300);
    const a = await call("POST", `/${id}/analyze`, COORD, {});
    assert.equal(a.body.analysis.stampPresent, false);
    assert.match(a.body.approvalBlock, /no medical stamp/);
    assert.equal((await call("GET", `/${id}`, COORD)).body.approvalBlock.includes("no medical stamp"), true);
    const tried = await call("POST", `/${id}/decision`, ADV, { decision: "approved" });
    assert.equal(tried.body.error.code, "EXCUSE_NOT_VALID");
    assert.equal((await call("POST", `/${id}/decision`, COORD, { decision: "approved" })).body.error.code, "EXCUSE_NOT_VALID");
    const rej = await call("POST", `/${id}/decision`, ADV, { decision: "rejected", note: "The excuse has no medical stamp." });
    assert.equal(rej.body.request.status, "Rejected");
  });

  test("dates that differ from the student's, or break the rules, are flagged", async () => {
    await AccommodationRequest.deleteMany({});
    setAiTestOverride(good({ startDate: iso(1), endDate: iso(10) }));
    const id = (await emergency(S, { startDate: iso(1), endDate: iso(20) })).body.request.id;
    await wait(300);
    const a = await call("POST", `/${id}/analyze`, ADV, {});
    assert.equal(a.body.analysis.matchesStudent, false);
    assert.equal(a.body.analysis.accepted, true);
    assert.match(a.body.approvalBlock, /do not match/);
    assert.equal((await call("POST", `/${id}/decision`, ADV, { decision: "approved" })).body.error.code, "EXCUSE_NOT_VALID");
    setAiTestOverride(good({ startDate: iso(-30), endDate: iso(-10) }));
    const again = await call("POST", `/${id}/analyze`, ADV, { force: true });
    assert.equal(again.body.analysis.accepted, false);
    assert.match(again.body.analysis.issues[0], /ended on/);
  });

  test("an unreadable file blocks approval, and a missing assistant blocks nothing", async () => {
    await AccommodationRequest.deleteMany({});
    setAiTestOverride(good({ readable: false }));
    const id = (await emergency()).body.request.id;
    await wait(300);
    await call("POST", `/${id}/analyze`, ADV, {});
    assert.equal((await call("POST", `/${id}/decision`, ADV, { decision: "approved" })).body.error.code, "EXCUSE_NOT_VALID");
    await AccommodationRequest.deleteMany({});
    resetAiTestOverride();
    delete process.env.GEMINI_API_KEY;
    delete process.env.ANTHROPIC_API_KEY;
    const id2 = (await emergency()).body.request.id;
    await wait(300);
    const down = await call("POST", `/${id2}/analyze`, ADV, {});
    assert.equal(down.body.analysis.unavailable, true);
    assert.equal((await call("POST", `/${id2}/decision`, ADV, { decision: "approved" })).status, 200);
  });
});
