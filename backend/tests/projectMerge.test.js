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
  const names = ["a1", "a2", "b1", "b2", "c1", "d1", "x1", "x2", "x3", "y1", "z1"]; // groups of 3 to 4
  const sid = (name) => `64-7${String(names.indexOf(name) + 1).padStart(4, "0")}`;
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
    project = await CourseProject.create({ course: course._id, courseCode: "CSEN 603", term: term._id, title: "SE", minTeamSize: 3, maxTeamSize: 4, formationOpensAt: new Date(Date.now() - day), formationDeadline: new Date(Date.now() + 5 * day), status: "Open", requireLeaderApproval: true, createdBy: coordinator._id });

    server = express().use(express.json()).use(authenticate).use("/api/course-projects", courseProjectRoutes).listen(0);
    await new Promise((resolve) => server.once("listening", resolve));
    baseUrl = `http://127.0.0.1:${server.address().port}`;
  });

  after(async () => {
    server?.close();
    await mongoose.disconnect();
    await mongo?.stop();
  });

  let gA;
  let gB;
  let gC;
  let gX;

  test("a group below the minimum is offered only the groups that would make it a valid size, a complete group none", async () => {
    gA = await team("a1", ["a2"], "A"); // 2 members, below the minimum of 3
    gB = await team("b1", ["b2"], "B"); // 2
    gC = (await as("c1")("POST", `/${project._id}/groups`, { name: "C" })).body.group.id; // 1
    await as("d1")("POST", `/${project._id}/groups`, { name: "D" }); // 1
    gX = await team("x1", ["x2", "x3"], "X"); // 3: complete
    await as("y1")("POST", `/${project._id}/groups`, { name: "Y" }); // 1
    await as("z1")("POST", `/${project._id}/groups`, { name: "Z" }); // 1

    const merge = (await as("a1")("GET", "/finder")).body.merges[0];
    assert.equal(merge.myGroup.incomplete, true);
    assert.equal(merge.myGroup.needs, 1);
    // 2+2=4, 2+1=3 fit a group of 3 to 4; 2+3=5 is over the maximum, so X is not offered
    assert.deepEqual(merge.suggestions.map((s) => [s.group.name, s.combined]).sort(), [["B", 4], ["C", 3], ["D", 3], ["Y", 3], ["Z", 3]]);
    assert.deepEqual(Object.keys(merge.suggestions[0].group.members[0]).sort(), ["fullName", "id", "role", "studentId"]);

    // a member who is not the leader sees no merge panel at all
    assert.deepEqual((await as("a2")("GET", "/finder")).body.merges, []);

    const complete = (await as("x1")("GET", "/finder")).body.merges[0];
    assert.equal(complete.myGroup.incomplete, false);
    assert.deepEqual(complete.suggestions, []);
  });

  test("only a leader of an incomplete group can propose, and only to a group that makes a valid size", async () => {
    assert.equal((await as("a2")("POST", `/groups/${gB}/merge-proposals`)).body.error.code, "NOT_LEADER");
    assert.equal((await as("x1")("POST", `/groups/${gB}/merge-proposals`)).body.error.code, "MERGE_NOT_NEEDED");
    assert.equal((await as("a1")("POST", `/groups/${gX}/merge-proposals`)).body.error.code, "MERGE_TOO_BIG");
    assert.equal((await as("a1")("POST", `/groups/${gA}/merge-proposals`)).body.error.code, "INVALID_MERGE");
    assert.equal((await as("c1")("POST", `/groups/${gC}/merge-proposals`)).body.error.code, "INVALID_MERGE");
  });

  test("a proposal reaches the other leader, and that group is shown once: as the proposal, not also as a suggestion", async () => {
    assert.equal((await as("a1")("POST", `/groups/${gB}/merge-proposals`)).status, 201);
    assert.equal((await as("a1")("POST", `/groups/${gB}/merge-proposals`)).body.error.code, "ALREADY_PROPOSED");
    assert.equal((await as("b1")("POST", `/groups/${gA}/merge-proposals`)).body.error.code, "ALREADY_PROPOSED");
    assert.equal(await Notification.countDocuments({ recipient: (await User.findOne({ email: "b1@student.guc.edu.eg" }))._id, type: "groupMerge" }), 1);

    const merge = (await as("b1")("GET", "/finder")).body.merges[0];
    assert.equal(merge.incoming.length, 1);
    assert.equal(merge.incoming[0].from.name, "A");
    assert.deepEqual(merge.incoming[0].from.members.map((m) => m.fullName), ["A1", "A2"]);
    assert.equal(merge.incoming[0].fits, true);
    assert.equal(merge.suggestions.some((s) => s.group.name === "A"), false);
    assert.deepEqual(merge.suggestions.map((s) => s.group.name).sort(), ["C", "D", "Y", "Z"]);

    const mine = (await as("a1")("GET", "/finder")).body.merges[0];
    assert.equal(mine.suggestions.find((s) => s.group.name === "B").proposalId !== null, true);
    assert.equal(mine.suggestions.filter((s) => s.group.name === "B").length, 1);
  });

  test("only the receiving leader answers; declining tells the proposer and changes nothing", async () => {
    const proposal = await MergeProposal.findOne({ status: "Pending" });
    assert.equal((await as("a1")("POST", `/merge-proposals/${proposal._id}/accept`)).body.error.code, "NOT_LEADER");
    assert.equal((await as("b2")("POST", `/merge-proposals/${proposal._id}/accept`)).body.error.code, "NOT_LEADER");

    assert.equal((await as("b1")("POST", `/merge-proposals/${proposal._id}/decline`)).status, 200);
    assert.equal((await MergeProposal.findById(proposal._id)).status, "Declined");
    assert.equal((await ProjectGroup.findById(gA)).memberCount, 2);
    assert.equal(await Notification.countDocuments({ recipient: (await User.findOne({ email: "a1@student.guc.edu.eg" }))._id, title: "Merge declined" }), 1);
  });

  test("the proposer can withdraw", async () => {
    await as("a1")("POST", `/groups/${gB}/merge-proposals`);
    const proposal = await MergeProposal.findOne({ status: "Pending" });
    assert.equal((await as("b1")("POST", `/merge-proposals/${proposal._id}/withdraw`)).status, 404);
    assert.equal((await as("a1")("POST", `/merge-proposals/${proposal._id}/withdraw`)).status, 200);
    assert.equal((await MergeProposal.findById(proposal._id)).status, "Withdrawn");
  });

  test("accepting moves the members into the other group, closes the old one and tells everyone", async () => {
    await as("a1")("POST", `/groups/${gB}/merge-proposals`);
    const proposal = await MergeProposal.findOne({ status: "Pending" });

    assert.equal((await as("b1")("POST", `/merge-proposals/${proposal._id}/accept`)).status, 200);

    assert.equal((await ProjectGroup.findById(gA)).status, "Disbanded");
    assert.equal((await ProjectGroup.findById(gB)).memberCount, 4);
    const members = await GroupMember.find({ group: gB, membershipStatus: "Active" }).populate("student", "fullName");
    assert.deepEqual(members.map((m) => m.student.fullName).sort(), ["A1", "A2", "B1", "B2"]);
    assert.equal(members.filter((m) => m.role === "leader").length, 1);
    for (const n of ["a1", "a2"]) assert.equal(await Notification.countDocuments({ recipient: (await User.findOne({ email: `${n}@student.guc.edu.eg` }))._id, title: "Your group merged" }), 1);
    assert.equal((await as("a1")("GET", `/${project._id}/mine`)).body.group.name, "B");
  });

  test("two proposals into a group with room for one: one merges, the other is told it no longer fits", async () => {
    // X has 3 members (room for 1); Y and Z are single students who both propose to join it
    await as("y1")("POST", `/groups/${gX}/merge-proposals`);
    await as("z1")("POST", `/groups/${gX}/merge-proposals`);
    const proposals = await MergeProposal.find({ toGroup: gX, status: "Pending" });
    assert.equal(proposals.length, 2);

    const answers = await Promise.all(proposals.map((p) => as("x1")("POST", `/merge-proposals/${p._id}/accept`)));

    assert.deepEqual(answers.map((r) => r.status).sort(), [200, 409]);
    assert.equal(answers.find((r) => r.status === 409).body.error.code, "MERGE_TOO_BIG");
    assert.equal((await ProjectGroup.findById(gX)).memberCount, 4);
    assert.equal(await GroupMember.countDocuments({ group: gX, membershipStatus: "Active" }), 4);
  });
});
