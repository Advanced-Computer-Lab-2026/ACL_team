import { after, before, describe, test } from "node:test";
import assert from "node:assert/strict";
import express from "express";
import mongoose from "mongoose";
import { MongoMemoryServer } from "mongodb-memory-server";

import User from "../models/User.js";
import DocumentEvent from "../models/DocumentEvent.js";
import DocumentTemplate, { PLACEHOLDERS } from "../models/DocumentTemplate.js";
import DocumentType from "../models/DocumentType.js";
import documentRoutes from "../routes/documentRoutes.js";
import authenticate from "../middleware/authenticate.js";
import { signToken } from "../services/authService.js";
import { placeholdersIn } from "../services/documentConfigService.js";
import { DOCUMENTS } from "../seed/documents/catalogue.js";

/* Feature 4, step 1: the Administrator configures document types and templates. In-memory MongoDB only. */
describe("Official documents - configuration", { concurrency: false }, () => {
  let mongo;
  let server;
  let baseUrl;

  async function request(method, path, { asEmail, body } = {}) {
    const headers = {};
    if (body !== undefined) headers["Content-Type"] = "application/json";
    if (asEmail) headers.Authorization = `Bearer ${signToken(await User.findOne({ email: asEmail }))}`;
    const response = await fetch(`${baseUrl}/api/documents${path}`, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) });
    const text = await response.text();
    return { status: response.status, body: text ? JSON.parse(text) : null };
  }
  const admin = (method, path, body) => request(method, path, { asEmail: "admin@guc.edu.eg", body });

  const baseType = { name: "Library Clearance", description: "Shows you returned every book.", fee: 25, eligibility: ["activeStudent"], approvalFlow: [], template: { title: "Library Clearance", body: "{{studentName}} has no books outstanding as of {{issueDate}}." } };

  before(async () => {
    process.env.JWT_SECRET = process.env.JWT_SECRET || "documents-test-secret";
    mongo = await MongoMemoryServer.create();
    await mongoose.connect(mongo.getUri());
    await Promise.all([DocumentType.init(), DocumentTemplate.init()]);

    await User.create([
      { fullName: "Admin", email: "admin@guc.edu.eg", password: "x", role: "administrator", active: true },
      { fullName: "Coordinator", email: "coord@guc.edu.eg", password: "x", role: "coordinator", active: true },
      { fullName: "Student", email: "student@student.guc.edu.eg", password: "x", role: "student", studentType: "advising", studentId: "64-90001", active: true },
    ]);

    const app = express();
    app.use(express.json());
    app.use(authenticate);
    app.use("/api/documents", documentRoutes);
    await new Promise((resolve) => { server = app.listen(0, resolve); });
    baseUrl = `http://127.0.0.1:${server.address().port}`;
  });

  after(async () => {
    await new Promise((resolve) => server.close(resolve));
    await mongoose.disconnect();
    await mongo.stop();
  });

  test("the starting catalogue is valid: every template only uses data its document type guarantees", () => {
    assert.equal(DOCUMENTS.length, 6);
    for (const d of DOCUMENTS) {
      for (const name of placeholdersIn(`${d.template.title} ${d.template.body}`)) {
        const p = PLACEHOLDERS[name];
        assert.ok(p, `${d.key}: unknown placeholder ${name}`);
        if (p.needsRule) assert.ok(d.eligibility.includes(p.needsRule), `${d.key}: {{${name}}} needs ${p.needsRule}`);
        if (p.needsApprover) assert.ok(d.approvalFlow.includes(p.needsApprover), `${d.key}: {{${name}}} needs the ${p.needsApprover}`);
      }
      assert.ok(placeholdersIn(d.template.body).includes("studentName"), `${d.key} names the student`);
    }
  });

  test("only the Administrator can configure; the others cannot", async () => {
    assert.equal((await request("POST", "/types", { asEmail: "coord@guc.edu.eg", body: baseType })).status, 403);
    assert.equal((await request("POST", "/types", { asEmail: "student@student.guc.edu.eg", body: baseType })).status, 403);
    assert.equal((await request("GET", "/meta", { asEmail: "student@student.guc.edu.eg" })).status, 403);
    assert.equal((await request("POST", "/types", { body: baseType })).status, 401);
  });

  test("the Administrator creates a type with a new template, and both are stored and logged", async () => {
    const res = await admin("POST", "/types", baseType);
    assert.equal(res.status, 201);
    assert.equal(res.body.type.key, "library-clearance");
    assert.equal(res.body.type.autoIssue, true);
    assert.equal(res.body.type.fee, 25);
    assert.equal(res.body.type.template.version, 1);
    assert.ok(await DocumentEvent.findOne({ eventType: "Document type created" }));
    assert.ok(await DocumentEvent.findOne({ eventType: "Template created" }));
  });

  test("a type needs a unique key, a sensible fee, known rules and a valid approval flow", async () => {
    assert.equal((await admin("POST", "/types", baseType)).body.error.code, "DUPLICATE_TYPE");
    const other = { ...baseType, name: "Other Document", template: undefined, templateKey: "library-clearance" };
    assert.equal((await admin("POST", "/types", { ...other, fee: -5 })).body.error.code, "INVALID_FEE");
    assert.equal((await admin("POST", "/types", { ...other, fee: 999999 })).body.error.code, "INVALID_FEE");
    assert.equal((await admin("POST", "/types", { ...other, eligibility: ["isRich"] })).body.error.code, "INVALID_RULE");
    assert.equal((await admin("POST", "/types", { ...other, approvalFlow: ["student"] })).body.error.code, "INVALID_APPROVAL_FLOW");
    assert.equal((await admin("POST", "/types", { ...other, approvalFlow: ["advisor", "advisor"] })).body.error.code, "INVALID_APPROVAL_FLOW");
    assert.equal((await admin("POST", "/types", { ...other, validityDays: 0 })).body.error.code, "INVALID_VALIDITY");
    assert.equal((await admin("POST", "/types", { ...other, name: "ab" })).body.error.code, "INVALID_NAME");
    assert.equal((await admin("POST", "/types", { ...other, disclosedFields: ["gpa"] })).body.error.code, "INVALID_DISCLOSURE");
  });

  test("a template cannot use unknown placeholders, must name the student, and cannot promise data the type does not check", async () => {
    const t = (body) => admin("POST", "/types", { ...baseType, name: "Probe Document", template: { title: "Probe", body } });
    assert.equal((await t("{{studentName}} owes {{money}} to the library today.")).body.error.code, "UNKNOWN_PLACEHOLDER");
    assert.equal((await t("This document does not name anybody at all, sadly.")).body.error.code, "STUDENT_NAME_REQUIRED");
    assert.equal((await t("{{studentName}} has a broken {{placeholder here.")).body.error.code, "BROKEN_PLACEHOLDER");
    // {{gpa}} needs the rule "has graded courses"; the recommendation text needs the advisor to approve
    assert.equal((await t("{{studentName}} has a GPA of {{gpa}} this term.")).body.error.code, "TEMPLATE_NEEDS_CONFIGURATION");
    assert.equal((await t("{{studentName}} is described as follows: {{recommendationText}}")).body.error.code, "TEMPLATE_NEEDS_CONFIGURATION");
    const ok = await admin("POST", "/types", { ...baseType, name: "Probe Document", eligibility: ["activeStudent", "hasGradedCourses"], template: { title: "Probe", body: "{{studentName}} has a GPA of {{gpa}} this term." } });
    assert.equal(ok.status, 201);
  });

  test("editing a type changes only what was sent, keeps the key, and is logged", async () => {
    const id = (await admin("GET", "/types")).body.types.find((t) => t.key === "library-clearance").id;
    const res = await admin("PATCH", `/types/${id}`, { fee: 40, approvalFlow: ["coordinator"], validityDays: 30 });
    assert.equal(res.status, 200);
    assert.equal(res.body.type.fee, 40);
    assert.equal(res.body.type.autoIssue, false);
    assert.deepEqual(res.body.type.approvalFlow, ["coordinator"]);
    assert.equal(res.body.type.name, "Library Clearance");
    assert.equal(res.body.type.validityDays, 30);
    assert.equal((await admin("PATCH", `/types/${id}`, { key: "something-else" })).body.error.code, "KEY_LOCKED");
    const event = await DocumentEvent.findOne({ eventType: "Document type updated" }).sort({ createdAt: -1 });
    assert.match(event.summary, /fee/);
    assert.match(event.summary, /approvals/);
    // no change, no log entry
    const before = await DocumentEvent.countDocuments();
    await admin("PATCH", `/types/${id}`, { fee: 40 });
    assert.equal(await DocumentEvent.countDocuments(), before);
    // validity can be removed
    assert.equal((await admin("PATCH", `/types/${id}`, { validityDays: null })).body.type.validityDays, null);
  });

  test("removing a rule that the template depends on is refused", async () => {
    const probe = (await admin("GET", "/types")).body.types.find((t) => t.key === "probe-document");
    const res = await admin("PATCH", `/types/${probe.id}`, { eligibility: ["activeStudent"] });
    assert.equal(res.status, 400);
    assert.equal(res.body.error.code, "TEMPLATE_NEEDS_CONFIGURATION");
    assert.deepEqual((await admin("GET", "/types")).body.types.find((t) => t.key === "probe-document").eligibility, ["activeStudent", "hasGradedCourses"]);
  });

  test("saving a template creates a new version, keeps the old one, and refuses a no-op", async () => {
    const same = await admin("POST", "/templates/library-clearance", { title: "Library Clearance", body: "{{studentName}} has no books outstanding as of {{issueDate}}." });
    assert.equal(same.body.error.code, "TEMPLATE_UNCHANGED");

    const res = await admin("POST", "/templates/library-clearance", { title: "Library Clearance Certificate", body: "The library confirms that {{studentName}} ({{studentId}}) has returned all books as of {{issueDate}}.", note: "clearer wording" });
    assert.equal(res.status, 201);
    assert.equal(res.body.version, 2);

    const versions = (await admin("GET", "/templates/library-clearance/versions")).body.versions;
    assert.deepEqual(versions.map((v) => [v.version, v.active]), [[2, true], [1, false]]);
    assert.equal(await DocumentTemplate.countDocuments({ key: "library-clearance", active: true }), 1);
    assert.equal((await admin("GET", "/types")).body.types.find((t) => t.key === "library-clearance").template.version, 2);
    assert.equal((await admin("GET", "/templates")).body.templates.find((t) => t.key === "library-clearance").versions, 2);
    assert.equal((await admin("POST", "/templates/nothing-here", { title: "Nothing", body: "{{studentName}} is nothing at all, really." })).status, 404);
  });

  test("a template change that a document type cannot support is refused", async () => {
    const res = await admin("POST", "/templates/library-clearance", { title: "Library Clearance", body: "{{studentName}} is {{standing}} in the library." });
    assert.equal(res.body.error.code, "TEMPLATE_NEEDS_CONFIGURATION");
  });

  test("a hidden type disappears for students but stays for the Administrator, and can come back", async () => {
    const all = (await admin("GET", "/types")).body.types;
    const lib = all.find((t) => t.key === "library-clearance");
    await admin("POST", `/types/${lib.id}/deactivate`);
    const asStudent = (await request("GET", "/types", { asEmail: "student@student.guc.edu.eg" })).body.types;
    assert.equal(asStudent.some((t) => t.key === "library-clearance"), false);
    assert.equal((await admin("GET", "/types")).body.types.find((t) => t.key === "library-clearance").active, false);
    await admin("POST", `/types/${lib.id}/activate`);
    assert.equal((await request("GET", "/types", { asEmail: "student@student.guc.edu.eg" })).body.types.some((t) => t.key === "library-clearance"), true);
  });

  test("the Administrator sees the activity log and the form options", async () => {
    const events = (await admin("GET", "/events")).body.events;
    assert.ok(events.length >= 5);
    assert.equal(events[0].actor.name, "Admin");
    const meta = (await admin("GET", "/meta")).body;
    assert.ok(meta.eligibilityRules.some((r) => r.key === "goodStanding"));
    assert.ok(meta.placeholders.some((p) => p.key === "studentName"));
    assert.deepEqual(meta.approverRoles, ["advisor", "coordinator"]);
  });
});
