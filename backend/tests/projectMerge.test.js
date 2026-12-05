import { after, before, describe, test } from "node:test";
import assert from "node:assert/strict";
import express from "express";
import mongoose from "mongoose";
import { MongoMemoryServer } from "mongodb-memory-server";

import User from "../models/User.js";
import Course from "../models/Course.js";
import AcademicTerm from "../models/AcademicTerm.js";
import CourseProject from "../models/CourseProject.js";
import StudentSchedule from "../models/StudentSchedule.js";
import ProjectGroup from "../models/ProjectGroup.js";
import GroupMember from "../models/GroupMember.js";
import GroupInvitation from "../models/GroupInvitation.js";
import JoinRequest from "../models/JoinRequest.js";
import MergeProposal from "../models/MergeProposal.js";
import Notification from "../models/Notification.js";

import courseProjectRoutes from "../routes/courseProjectRoutes.js";
import authenticate from "../middleware/authenticate.js";
import { signToken } from "../services/authService.js";

/* Feature 3, step 3 extra: the Group Finder suggests merging groups that fit together. In-memory MongoDB only. */
describe("Group Finder - merging groups that fit together", { concurrency: false }, () => {
  let mongo;
  let server;
  let baseUrl;
  let project;

  async function request(method, path, { asEmail, body } = {}) {
    const headers = {};
    if (body !== undefined) headers["Content-Type"] = "application/json";
    if (asEmail) headers.Authorization = `Bearer ${signToken(await User.findOne({ email: asEmail }))}`;
    const response = await fetch(`${baseUrl}/api/course-projects${path}`, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) });
    const text = await response.text();
    return { status: response.status, body: text ? JSON.parse(text) : null };
  }
  const as = (name) => (method, path, body) => request(method, path, { asEmail: `${name}@student.guc.edu.eg`, body });
  const sid = (name) => `64-7${String(names.indexOf(name) + 1).padStart(4, "0")}`;
  const names = ["l1", "m1", "l2", "m2", "l3", "m3", "m4", "solo"]; // projects of 2 to 4
  const day = 24 * 60 * 60 * 1000;

  // makes a group led by `leader` with the given members, joined through invitations
  async function team(leader, members, name) {
    const group = (await as(leader)("POST", `/${project._id}/groups`, { name })).body.group;
    for (const m of members) {
      await as(leader)("POST", `/groups/${group.id}/invitations`, { studentId: sid(m) });
      const invitation = await GroupInvitation.findOne({ invitedStudent: (await User.findOne({ email: `${m}@student.guc.edu.eg` }))._id, group: group.id, status: "Pending" });
      await as(m)("POST", `/invitations/${invitation._id}/accept`);
    }
    return group.id;
  }

  before(async () => {
    process.env.JWT_SECRET = process.env.JWT_SECRET || "project-merge-test-secret";
    mongo = await MongoMemoryServer.create();
    await mongoose.connect(mongo.getUri());
    await Promise.all([GroupMember.init(), GroupInvitation.init(), ProjectGroup.init(), JoinRequest.init(), MergeProposal.init()]);

    await User.create([
      { fullName: "Coordinator", email: "coord@guc.edu.eg", password: "x", role: "coordinator", active: true },
      ...names.map((n, i) => ({ fullName: n.toUpperCase(), email: `${n}@student.guc.edu.eg`, password: "x", role: "student", studentType: "advising", studentId: `64-7${String(i + 1).padStart(4, "0")}`, active: true })),
    ]);
    const course = await Course.create({ code: "CSEN 603", name: "Software Engineering", creditHours: 4 });
    const term = await AcademicTerm.create({
      academicYear: "2026/2027", season: "Winter",
      termStart: new Date(Date.now() - 30 * day), termEnd: new Date(Date.now() + 90 * day),
      teachingStart: new Date(Date.now() - 20 * day), teachingEnd: new Date(Date.now() + 80 * day),
      advisingDeadline: new Date(Date.now() + 10 * day), swapDeadline: new Date(Date.now() + 20 * day),
    });
    for (const n of names) await StudentSchedule.create({ student: (await User.findOne({ email: `${n}@student.guc.edu.eg` }))._id, term: term._id, studentType: "advising", status: "Draft", courses: [course._id] });
    const coordinator = await User.findOne({ email: "coord@guc.edu.eg" });
    project = await CourseProject.create({ course: course._id, courseCode: "CSEN 603", term: term._id, title: "SE", minTeamSize: 2, maxTeamSize: 4, formationOpensAt: new Date(Date.now() - day), formationDeadline: new Date(Date.now() + 5 * day), status: "Open", requireLeaderApproval: true, createdBy: coordinator._id });

    server = express().use(express.json()).use(authenticate).use("/api/course-projects", courseProjectRoutes).listen(0);
    await new Promise((resolve) => server.once("listening", resolve));
    baseUrl = `http://127.0.0.1:${server.address().port}`;
  });

  after(async () => {
    server?.close();
    await mongoose.disconnect();
    await mongo?.stop();
  });

  let g1;
  let g2;
  let g3;

  test("only groups that fit together within the maximum are suggested, smaller ones that help reach the minimum first", async () => {
    g1 = await team("l1", ["m1"], "One"); // 2 members
    g2 = await team("l2", ["m2"], "Two"); // 2 members
    g3 = await team("l3", ["m3", "m4"], "Three"); // 3 members
    const solo = (await as("solo")("POST", `/${project._id}/groups`, { name: "Solo" })).body.group.id; // 1 member

    const merges = (await as("l1")("GET", "/finder")).body.merges;
    assert.equal(merges.length, 1);
    assert.equal(merges[0].myGroup.name, "One");
    // 2 + 2 = 4 fits and 2 + 1 = 3 fits, but 2 + 3 = 5 is over the maximum of 4
    const suggested = merges[0].suggestions.map((s) => [s.group.name, s.combined]);
    assert.deepEqual(suggested.sort(), [["Solo", 3], ["Two", 4]]);
    assert.equal(merges[0].suggestions[0].group.name, "Solo"); // the group below the minimum comes first
    assert.equal(merges[0].suggestions[0].helps, true);
    assert.deepEqual(Object.keys(merges[0].suggestions[0].group.members[0]).sort(), ["fullName", "id", "role", "studentId"]);

    // a student without a group has no suggestions
    await GroupMember.updateOne({ student: (await User.findOne({ email: "solo@student.guc.edu.eg" }))._id }, { membershipStatus: "Left" });
    assert.deepEqual((await as("solo")("GET", "/finder")).body.merges, []);
    await GroupMember.updateOne({ student: (await User.findOne({ email: "solo@student.guc.edu.eg" }))._id }, { membershipStatus: "Active" });
    assert.ok(solo);
  });

  test("only a leader can propose, and only to a group it fits with", async () => {
    assert.equal((await as("m1")("POST", `/groups/${g2}/merge-proposals`)).body.error.code, "NOT_LEADER");
    assert.equal((await as("l1")("POST", `/groups/${g3}/merge-proposals`)).body.error.code, "MERGE_TOO_BIG");
    assert.equal((await as("l1")("POST", `/groups/${g1}/merge-proposals`)).body.error.code, "INVALID_MERGE");
  });

  test("a proposal reaches the other leader, who sees the members that would join", async () => {
    assert.equal((await as("l1")("POST", `/groups/${g2}/merge-proposals`)).status, 201);
    assert.equal((await as("l1")("POST", `/groups/${g2}/merge-proposals`)).body.error.code, "ALREADY_PROPOSED");
    assert.equal(await Notification.countDocuments({ recipient: (await User.findOne({ email: "l2@student.guc.edu.eg" }))._id, type: "groupMerge" }), 1);

    const incoming = (await as("l2")("GET", "/finder")).body.merges[0].incoming;
    assert.equal(incoming.length, 1);
    assert.equal(incoming[0].from.name, "One");
    assert.deepEqual(incoming[0].from.members.map((m) => m.fullName), ["L1", "M1"]);
    assert.equal(incoming[0].fits, true);
    assert.equal((await as("l1")("GET", "/finder")).body.merges[0].suggestions.find((s) => s.group.name === "Two").proposalId !== null, true);
  });

  test("only the receiving leader answers; declining tells the proposer and changes nothing", async () => {
    const proposal = await MergeProposal.findOne({ status: "Pending" });
    assert.equal((await as("l1")("POST", `/merge-proposals/${proposal._id}/accept`)).body.error.code, "NOT_LEADER");
    assert.equal((await as("m2")("POST", `/merge-proposals/${proposal._id}/accept`)).body.error.code, "NOT_LEADER");

    assert.equal((await as("l2")("POST", `/merge-proposals/${proposal._id}/decline`)).status, 200);
    assert.equal((await MergeProposal.findById(proposal._id)).status, "Declined");
    assert.equal((await ProjectGroup.findById(g1)).memberCount, 2);
    assert.equal(await Notification.countDocuments({ recipient: (await User.findOne({ email: "l1@student.guc.edu.eg" }))._id, title: "Merge declined" }), 1);
  });

  test("the proposer can withdraw", async () => {
    await as("l1")("POST", `/groups/${g2}/merge-proposals`);
    const proposal = await MergeProposal.findOne({ status: "Pending" });
    assert.equal((await as("l2")("POST", `/merge-proposals/${proposal._id}/withdraw`)).status, 404);
    assert.equal((await as("l1")("POST", `/merge-proposals/${proposal._id}/withdraw`)).status, 200);
    assert.equal((await MergeProposal.findById(proposal._id)).status, "Withdrawn");
  });

  test("accepting moves the members into the other group, closes the old one and tells everyone", async () => {
    await as("l1")("POST", `/groups/${g2}/merge-proposals`);
    const proposal = await MergeProposal.findOne({ status: "Pending" });

    assert.equal((await as("l2")("POST", `/merge-proposals/${proposal._id}/accept`)).status, 200);

    assert.equal((await ProjectGroup.findById(g1)).status, "Disbanded");
    assert.equal((await ProjectGroup.findById(g2)).memberCount, 4);
    const members = await GroupMember.find({ group: g2, membershipStatus: "Active" }).populate("student", "fullName");
    assert.deepEqual(members.map((m) => m.student.fullName).sort(), ["L1", "L2", "M1", "M2"]);
    assert.equal(members.filter((m) => m.role === "leader").length, 1);
    for (const n of ["l1", "m1"]) assert.equal(await Notification.countDocuments({ recipient: (await User.findOne({ email: `${n}@student.guc.edu.eg` }))._id, title: "Your group merged" }), 1);
    // the merged group is now full
    assert.equal(await GroupMember.countDocuments({ project: project._id, membershipStatus: "Active" }), 4 + 3 + 1);
    assert.equal((await as("l1")("GET", `/${project._id}/mine`)).body.group.name, "Two");
  });

  test("two proposals into one group that can only take one of them: one merges, the other is told it no longer fits", async () => {
    // Three is 3 members (room for 1); Solo is 1 member; a second solo group is made from l1 (now in "Two") — use a fresh pair
    await GroupMember.updateMany({ group: g2 }, { membershipStatus: "Left" });
    await ProjectGroup.updateOne({ _id: g2 }, { status: "Disbanded", memberCount: 0 });
    const a = await team("l1", [], "A"); // 1
    const b = await team("l2", [], "B"); // 1
    await GroupMember.updateOne({ student: (await User.findOne({ email: "l1@student.guc.edu.eg" }))._id, group: a, membershipStatus: "Active" }, {});
    // g3 has 3 members, so it can take exactly one more
    await as("l1")("POST", `/groups/${g3}/merge-proposals`);
    await as("l2")("POST", `/groups/${g3}/merge-proposals`);
    const proposals = await MergeProposal.find({ toGroup: g3, status: "Pending" });
    assert.equal(proposals.length, 2);

    const answers = await Promise.all(proposals.map((p) => as("l3")("POST", `/merge-proposals/${p._id}/accept`)));

    assert.deepEqual(answers.map((r) => r.status).sort(), [200, 409]);
    assert.equal(answers.find((r) => r.status === 409).body.error.code, "MERGE_TOO_BIG");
    assert.equal((await ProjectGroup.findById(g3)).memberCount, 4);
    assert.equal(await GroupMember.countDocuments({ group: g3, membershipStatus: "Active" }), 4);
    assert.ok(a && b);
  });
});
