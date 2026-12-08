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
import Notification from "../models/Notification.js";

import courseProjectRoutes from "../routes/courseProjectRoutes.js";
import authenticate from "../middleware/authenticate.js";
import { signToken } from "../services/authService.js";
import { syncProjectStatuses } from "../services/courseProjectService.js";

/* Feature 3, step 2 (F3-06, F3-07, F3-09, F3-13, F3-14, F3-15): students forming groups. In-memory MongoDB only. */
describe("Project groups - create, invite, join, leave", { concurrency: false }, () => {
  let mongo;
  let server;
  let baseUrl;
  let project;
  let closedProject;

  const students = ["ana", "ben", "cai", "dia", "eli", "fay"]; // all take CSEN 603; "zed" takes nothing

  async function request(method, path, { asEmail, body } = {}) {
    const headers = {};
    if (body !== undefined) headers["Content-Type"] = "application/json";
    if (asEmail) headers.Authorization = `Bearer ${signToken(await User.findOne({ email: asEmail }))}`;
    const response = await fetch(`${baseUrl}/api/course-projects${path}`, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) });
    const text = await response.text();
    return { status: response.status, body: text ? JSON.parse(text) : null };
  }
  const as = (name) => (method, path, body) => request(method, path, { asEmail: `${name}@student.guc.edu.eg`, body });
  const sid = (name) => `64-9${String(students.indexOf(name) + 1).padStart(4, "0")}`;

  const day = 24 * 60 * 60 * 1000;

  before(async () => {
    process.env.JWT_SECRET = process.env.JWT_SECRET || "project-groups-test-secret";
    mongo = await MongoMemoryServer.create();
    await mongoose.connect(mongo.getUri());
    await Promise.all([GroupMember.init(), GroupInvitation.init(), ProjectGroup.init(), CourseProject.init()]);

    await User.create([
      { fullName: "Coordinator", email: "coord@guc.edu.eg", password: "x", role: "coordinator", active: true },
      ...[...students, "zed"].map((name, i) => ({ fullName: name.toUpperCase(), email: `${name}@student.guc.edu.eg`, password: "x", role: "student", studentType: "advising", studentId: `64-9${String(i + 1).padStart(4, "0")}`, active: true })),
    ]);
    const [se, ai] = await Course.create([
      { code: "CSEN 603", name: "Software Engineering", creditHours: 4 },
      { code: "CSEN 901", name: "Artificial Intelligence", creditHours: 4 },
    ]);
    const term = await AcademicTerm.create({
      academicYear: "2026/2027", season: "Winter",
      termStart: new Date(Date.now() - 30 * day), termEnd: new Date(Date.now() + 90 * day),
      teachingStart: new Date(Date.now() - 20 * day), teachingEnd: new Date(Date.now() + 80 * day),
      advisingDeadline: new Date(Date.now() + 10 * day), swapDeadline: new Date(Date.now() + 20 * day),
    });
    const coordinator = await User.findOne({ email: "coord@guc.edu.eg" });

    // everyone except zed takes CSEN 603; ana also takes CSEN 901 (a project that is still closed to groups)
    for (const name of students) {
      const user = await User.findOne({ email: `${name}@student.guc.edu.eg` });
      await StudentSchedule.create({ student: user._id, term: term._id, studentType: "advising", status: "Draft", courses: name === "ana" ? [se._id, ai._id] : [se._id] });
    }

    [project, closedProject] = await CourseProject.create([
      { course: se._id, courseCode: "CSEN 603", term: term._id, title: "SE", minTeamSize: 2, maxTeamSize: 3, formationOpensAt: new Date(Date.now() - day), formationDeadline: new Date(Date.now() + 5 * day), status: "Open", createdBy: coordinator._id },
      { course: ai._id, courseCode: "CSEN 901", term: term._id, title: "AI", minTeamSize: 2, maxTeamSize: 3, formationOpensAt: new Date(Date.now() + day), formationDeadline: new Date(Date.now() + 9 * day), status: "Scheduled", createdBy: coordinator._id },
    ]);

    server = express().use(express.json()).use(authenticate).use("/api/course-projects", courseProjectRoutes).listen(0);
    await new Promise((resolve) => server.once("listening", resolve));
    baseUrl = `http://127.0.0.1:${server.address().port}`;
  });

  after(async () => {
    server?.close();
    await mongoose.disconnect();
    await mongo?.stop();
  });

  let groupId;

  describe("F3-06 create a group", () => {
    test("only students taking the course can create one, and only while the project is open", async () => {
      assert.equal((await as("zed")("POST", `/${project._id}/groups`, {})).body.error.code, "NOT_ELIGIBLE");
      assert.equal((await as("ana")("POST", `/${closedProject._id}/groups`, {})).body.error.code, "PROJECT_NOT_OPEN");
      assert.equal((await request("POST", `/${project._id}/groups`, { asEmail: "coord@guc.edu.eg", body: {} })).status, 403);
    });

    test("the creator becomes the leader of a one-member group", async () => {
      const response = await as("ana")("POST", `/${project._id}/groups`, { name: "Team Ana" });

      assert.equal(response.status, 201);
      assert.equal(response.body.myRole, "leader");
      assert.equal(response.body.group.name, "Team Ana");
      assert.equal(response.body.group.memberCount, 1);
      assert.equal(response.body.group.seatsLeft, 2);
      assert.equal(response.body.group.complete, false);
      groupId = response.body.group.id;
    });

    test("a student cannot be in two groups of the same project", async () => {
      const again = await as("ana")("POST", `/${project._id}/groups`, {});
      assert.equal(again.body.error.code, "ALREADY_IN_GROUP");
    });
  });

  describe("F3-07 and F3-13 invite and answer", () => {
    test("the classmate finder lists students of the course who are not in a group, with name and ID only", async () => {
      const found = (await as("ana")("GET", `/${project._id}/classmates`)).body.students;
      assert.deepEqual(found.map((s) => s.fullName).sort(), ["BEN", "CAI", "DIA", "ELI", "FAY"]);
      assert.deepEqual(Object.keys(found[0]).sort(), ["fullName", "id", "studentId"]);
      assert.deepEqual((await as("ana")("GET", `/${project._id}/classmates?q=ben`)).body.students.map((s) => s.fullName), ["BEN"]);
    });

    test("only the leader invites, and only a classmate who takes the course and is free", async () => {
      assert.equal((await as("ben")("POST", `/groups/${groupId}/invitations`, { studentId: sid("cai") })).body.error.code, "NOT_LEADER");
      assert.equal((await as("ana")("POST", `/groups/${groupId}/invitations`, { studentId: "64-99999" })).body.error.code, "STUDENT_NOT_FOUND");
      assert.equal((await as("ana")("POST", `/groups/${groupId}/invitations`, { studentId: "64-90007" })).body.error.code, "INVITEE_NOT_ELIGIBLE");

      const sent = await as("ana")("POST", `/groups/${groupId}/invitations`, { studentId: sid("ben") });
      assert.equal(sent.status, 201);
      assert.equal(sent.body.sentInvitations.length, 1);
      assert.equal((await as("ana")("POST", `/groups/${groupId}/invitations`, { studentId: sid("ben") })).body.error.code, "ALREADY_INVITED");
    });

    test("the invited student is notified and sees the invitation on their project", async () => {
      const ben = await User.findOne({ email: "ben@student.guc.edu.eg" });
      assert.equal(await Notification.countDocuments({ recipient: ben._id, type: "groupInvitation" }), 1);

      const mine = (await as("ben")("GET", "/my")).body.projects.find((p) => p.courseCode === "CSEN 603");
      assert.equal(mine.pendingInvitations, 1);
      assert.equal(mine.myGroup, null);
      const workspace = (await as("ben")("GET", `/${project._id}/mine`)).body;
      assert.equal(workspace.invitationsForMe[0].groupName, "Team Ana");
    });

    test("an invitation can be cancelled by the leader only, and then it cannot be accepted", async () => {
      await as("ana")("POST", `/groups/${groupId}/invitations`, { studentId: sid("cai") });
      const invitation = await GroupInvitation.findOne({ invitedStudent: (await User.findOne({ email: "cai@student.guc.edu.eg" }))._id });

      assert.equal((await as("ben")("POST", `/invitations/${invitation._id}/cancel`)).body.error.code, "NOT_LEADER");
      assert.equal((await as("ana")("POST", `/invitations/${invitation._id}/cancel`)).status, 200);
      assert.equal((await as("cai")("POST", `/invitations/${invitation._id}/accept`)).body.error.code, "INVITATION_CLOSED");
    });

    test("only the invited student can answer; accepting joins the group and tells the leader", async () => {
      const invitation = await GroupInvitation.findOne({ invitedStudent: (await User.findOne({ email: "ben@student.guc.edu.eg" }))._id, status: "Pending" });

      assert.equal((await as("dia")("POST", `/invitations/${invitation._id}/accept`)).body.error.code, "INVITATION_NOT_FOUND");

      const accepted = await as("ben")("POST", `/invitations/${invitation._id}/accept`);
      assert.equal(accepted.status, 200);
      assert.equal(accepted.body.myRole, "member");
      assert.equal(accepted.body.group.memberCount, 2);
      assert.equal(accepted.body.group.complete, true);

      const ana = await User.findOne({ email: "ana@student.guc.edu.eg" });
      assert.equal(await Notification.countDocuments({ recipient: ana._id, title: "Someone joined your group" }), 1);
    });

    test("declining just closes the invitation", async () => {
      await as("ana")("POST", `/groups/${groupId}/invitations`, { studentId: sid("dia") });
      const invitation = await GroupInvitation.findOne({ invitedStudent: (await User.findOne({ email: "dia@student.guc.edu.eg" }))._id, status: "Pending" });

      assert.equal((await as("dia")("POST", `/invitations/${invitation._id}/decline`)).status, 200);
      assert.equal((await GroupInvitation.findById(invitation._id)).status, "Declined");
      assert.equal((await GroupMember.countDocuments({ group: groupId, membershipStatus: "Active" })), 2);
    });

    test("a student already in a group cannot be invited, and members' names are visible to members only", async () => {
      assert.equal((await as("ana")("POST", `/groups/${groupId}/invitations`, { studentId: sid("ben") })).body.error.code, "INVITEE_IN_GROUP");
      const mine = (await as("ana")("GET", `/${project._id}/mine`)).body;
      assert.deepEqual(mine.group.members.map((m) => m.fullName), ["ANA", "BEN"]);
      assert.equal((await as("eli")("GET", `/${project._id}/mine`)).body.group, null);
    });
  });

  describe("invitations stay after creating a group of your own", () => {
    test("a student who made a group and is still alone in it keeps the invitation and can switch to the inviting group", async () => {
      // the invitation arrives first, then the student makes a group of their own
      await as("ana")("POST", `/groups/${groupId}/invitations`, { studentId: sid("cai") });
      const invitation = await GroupInvitation.findOne({ invitedStudent: (await User.findOne({ email: "cai@student.guc.edu.eg" }))._id, status: "Pending" });
      const team = (await as("cai")("POST", `/${project._id}/groups`, { name: "Cai's own" })).body.group;

      // creating the group did not touch the invitation, and the project still counts it
      assert.equal((await GroupInvitation.findById(invitation._id)).status, "Pending");
      assert.equal((await as("cai")("GET", "/my")).body.projects.find((p) => p.courseCode === "CSEN 603").pendingInvitations, 1);
      assert.equal((await as("cai")("GET", `/${project._id}/mine`)).body.invitationsForMe.length, 1);

      const accepted = await as("cai")("POST", `/invitations/${invitation._id}/accept`);
      assert.equal(accepted.status, 200);
      assert.equal(accepted.body.group.name, "Team Ana");
      assert.equal((await ProjectGroup.findById(team.id)).status, "Disbanded");

      // put things back for the tests below: cai leaves Team Ana
      await as("cai")("POST", `/groups/${groupId}/leave`);
    });

    test("a student whose own group has other members must leave it first", async () => {
      await as("ana")("POST", `/groups/${groupId}/invitations`, { studentId: sid("dia") });
      const invitation = await GroupInvitation.findOne({ invitedStudent: (await User.findOne({ email: "dia@student.guc.edu.eg" }))._id, group: groupId, status: "Pending" });
      const mine = (await as("dia")("POST", `/${project._id}/groups`, { name: "Dia's own" })).body.group;
      await as("dia")("POST", `/groups/${mine.id}/invitations`, { studentId: sid("eli") });
      await as("eli")("POST", `/invitations/${(await GroupInvitation.findOne({ group: mine.id, status: "Pending" }))._id}/accept`);

      assert.equal((await as("dia")("POST", `/invitations/${invitation._id}/accept`)).body.error.code, "ALREADY_IN_GROUP");
      assert.equal((await GroupInvitation.findById(invitation._id)).status, "Pending");

      // tidy up for the tests below
      await GroupInvitation.updateOne({ _id: invitation._id }, { status: "Cancelled" });
      await as("eli")("POST", `/groups/${mine.id}/leave`);
      await as("dia")("POST", `/groups/${mine.id}/leave`);
    });
  });

  describe("F3-14 a group never goes over its maximum", () => {
    test("an invitation cannot be sent to a full group, and a full group cannot take another member", async () => {
      await as("ana")("POST", `/groups/${groupId}/invitations`, { studentId: sid("eli") });
      await as("ana")("POST", `/groups/${groupId}/invitations`, { studentId: sid("fay") }); // both pending while there is one seat left
      const eli = await GroupInvitation.findOne({ invitedStudent: (await User.findOne({ email: "eli@student.guc.edu.eg" }))._id, status: "Pending" });
      const fay = await GroupInvitation.findOne({ invitedStudent: (await User.findOne({ email: "fay@student.guc.edu.eg" }))._id, status: "Pending" });

      // two students take the last seat at the very same moment
      const [a, b] = await Promise.all([as("eli")("POST", `/invitations/${eli._id}/accept`), as("fay")("POST", `/invitations/${fay._id}/accept`)]);

      assert.deepEqual([a.status, b.status].sort(), [200, 409]);
      assert.equal([a, b].find((r) => r.status === 409).body.error.code, "GROUP_FULL");
      assert.equal(await GroupMember.countDocuments({ group: groupId, membershipStatus: "Active" }), 3);
      assert.equal((await ProjectGroup.findById(groupId)).memberCount, 3);
      assert.equal((await as("ana")("POST", `/groups/${groupId}/invitations`, { studentId: sid("fay") })).body.error.code, "GROUP_FULL");
    });

    test("the database itself refuses a second active membership of the same student in a project", async () => {
      const ana = await User.findOne({ email: "ana@student.guc.edu.eg" });
      await assert.rejects(GroupMember.create({ group: groupId, project: project._id, student: ana._id, role: "member" }), /duplicate key/);
    });
  });

  describe("F3-09 leaving", () => {
    test("the leader leaving hands the group to the member who has been in it longest", async () => {
      const response = await as("ana")("POST", `/groups/${groupId}/leave`);

      assert.equal(response.status, 200);
      assert.equal(response.body.group, null);
      assert.equal((await ProjectGroup.findById(groupId)).leader.toString(), (await User.findOne({ email: "ben@student.guc.edu.eg" }))._id.toString());
      assert.equal((await as("ben")("GET", `/${project._id}/mine`)).body.myRole, "leader");
      assert.equal((await ProjectGroup.findById(groupId)).memberCount, 2);
    });

    test("someone who left can create or join again, and a student outside the group cannot leave it", async () => {
      assert.equal((await as("dia")("POST", `/groups/${groupId}/leave`)).body.error.code, "NOT_A_MEMBER");
      assert.equal((await as("ana")("POST", `/${project._id}/groups`, { name: "Second try" })).status, 201);
    });

    test("when the last member leaves the group is disbanded and its invitations are cancelled", async () => {
      const second = await ProjectGroup.findOne({ name: "Second try" });
      await as("ana")("POST", `/groups/${second._id}/invitations`, { studentId: sid("dia") });

      await as("ana")("POST", `/groups/${second._id}/leave`);

      assert.equal((await ProjectGroup.findById(second._id)).status, "Disbanded");
      assert.equal(await GroupInvitation.countDocuments({ group: second._id, status: "Pending" }), 0);
    });

    test("once the deadline passes nothing about a group can change", async () => {
      await CourseProject.updateOne({ _id: project._id }, { formationDeadline: new Date(Date.now() - 1000) });
      await syncProjectStatuses();

      assert.equal((await as("ben")("POST", `/groups/${groupId}/leave`)).body.error.code, "PROJECT_NOT_OPEN");
      assert.equal((await as("dia")("POST", `/${project._id}/groups`, {})).body.error.code, "PROJECT_NOT_OPEN");
      assert.equal((await as("ben")("POST", `/groups/${groupId}/invitations`, { studentId: sid("dia") })).body.error.code, "PROJECT_NOT_OPEN");
    });
  });
});
