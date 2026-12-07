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

  test("Nour reads the excuse and the dates are kept for the reviewers", async () => {
    await AccommodationRequest.deleteMany({});
    setAiTestOverride(async () => ({ readable: true, startDate: iso(1), endDate: iso(15), confidence: "high", summary: "An injury, rest advised." }));
    const read = await call("POST", "/read-excuse", S, formFor({}, true, "a"));
    assert.equal(read.body.agent.name, "Nour");
    assert.equal(read.body.found, true);
    assert.equal(read.body.startDate, iso(1));
    assert.equal(read.body.accepted, true);
    assert.equal(read.body.days, 15);

    // the student keeps Nour's dates
    const kept = await call("POST", "/", S, formFor({ ...base, kind: "emergency", startDate: iso(1), endDate: iso(15) }, true, "a"));
    assert.equal(kept.status, 200);
    assert.equal(kept.body.request.agentReading.edited, false);
    assert.equal(kept.body.request.agentReading.agent.name, "Nour");
    await AccommodationRequest.deleteMany({});
    // the student changes them: the reviewers can see it
    const changed = await call("POST", "/", S, formFor({ ...base, kind: "emergency", startDate: iso(1), endDate: iso(40) }, true, "a"));
    assert.equal(changed.body.request.agentReading.edited, true);
  });

  test("a made-up or unreadable answer from the model is not trusted", async () => {
    setAiTestOverride(async () => ({ readable: true, startDate: "next week", endDate: iso(3), confidence: "high", summary: "x" }));
    const bad = await call("POST", "/read-excuse", S, formFor({}, true, "b"));
    assert.equal(bad.body.found, false);
    assert.equal(bad.body.startDate, null);
    setAiTestOverride(async () => ({ readable: true, startDate: iso(9), endDate: iso(2), confidence: "high", summary: "x" }));
    assert.equal((await call("POST", "/read-excuse", S, formFor({}, true, "c"))).body.found, false);
  });

  test("when the assistant is down the student can still enter dates", async () => {
    resetAiTestOverride();
    delete process.env.ANTHROPIC_API_KEY;
    const down = await call("POST", "/read-excuse", S, formFor({}, true, "d"));
    assert.equal(down.status, 200);
    assert.equal(down.body.unavailable, true);
    await AccommodationRequest.deleteMany({});
    assert.equal((await emergency()).status, 200);
  });

  test("dates that break the rules are read but not accepted, with the reason", async () => {
    setAiTestOverride(async () => ({ readable: true, startDate: iso(-30), endDate: iso(-10), confidence: "high", summary: "x" }));
    const old = await call("POST", "/read-excuse", S, formFor({}, true, "e"));
    assert.equal(old.body.found, true);
    assert.equal(old.body.accepted, false);
    assert.match(old.body.issues[0], /ended on/);
    setAiTestOverride(async () => ({ readable: true, startDate: iso(0), endDate: iso(200), confidence: "high", summary: "x" }));
    const long = await call("POST", "/read-excuse", S, formFor({}, true, "f"));
    assert.equal(long.body.accepted, false);
    assert.match(long.body.issues[0], /at most 120/);
  });
});
