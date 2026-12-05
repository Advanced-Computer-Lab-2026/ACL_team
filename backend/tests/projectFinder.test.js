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
import Notification from "../models/Notification.js";

import courseProjectRoutes from "../routes/courseProjectRoutes.js";
import authenticate from "../middleware/authenticate.js";
import { signToken } from "../services/authService.js";
import { syncProjectStatuses } from "../services/courseProjectService.js";

/* Feature 3, step 3 (F3-08, F3-10, F3-11, F3-12): the Group Finder and join requests. In-memory MongoDB only. */
describe("Group Finder - finding a group and asking to join", { concurrency: false }, () => {
  let mongo;
  let server;
  let baseUrl;
  let se; // CSEN 603: leader approves, groups of 2-3, taken by p1-p6
  let ai; // CSEN 901: anyone can join a free seat, groups of 2, taken by p1-p3

  async function request(method, path, { asEmail, body } = {}) {
    const headers = {};
    if (body !== undefined) headers["Content-Type"] = "application/json";
    if (asEmail) headers.Authorization = `Bearer ${signToken(await User.findOne({ email: asEmail }))}`;
    const response = await fetch(`${baseUrl}/api/course-projects${path}`, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) });
    const text = await response.text();
    return { status: response.status, body: text ? JSON.parse(text) : null };
  }
  const as = (name) => (method, path, body) => request(method, path, { asEmail: `${name}@student.guc.edu.eg`, body });
  const userId = async (name) => (await User.findOne({ email: `${name}@student.guc.edu.eg` }))._id;
  const day = 24 * 60 * 60 * 1000;

  before(async () => {
    process.env.JWT_SECRET = process.env.JWT_SECRET || "group-finder-test-secret";
    mongo = await MongoMemoryServer.create();
    await mongoose.connect(mongo.getUri());
    await Promise.all([GroupMember.init(), GroupInvitation.init(), ProjectGroup.init(), JoinRequest.init()]);

    const names = ["p1", "p2", "p3", "p4", "p5", "p6", "zed"];
    await User.create([
      { fullName: "Coordinator", email: "coord@guc.edu.eg", password: "x", role: "coordinator", active: true },
      ...names.map((n, i) => ({ fullName: n.toUpperCase(), email: `${n}@student.guc.edu.eg`, password: "x", role: "student", studentType: "advising", studentId: `64-8${String(i + 1).padStart(4, "0")}`, active: true })),
    ]);
    const [seCourse, aiCourse] = await Course.create([
      { code: "CSEN 603", name: "Software Engineering", creditHours: 4 },
      { code: "CSEN 901", name: "Artificial Intelligence", creditHours: 4 },
    ]);
    const term = await AcademicTerm.create({
      academicYear: "2026/2027", season: "Winter",
      termStart: new Date(Date.now() - 30 * day), termEnd: new Date(Date.now() + 90 * day),
      teachingStart: new Date(Date.now() - 20 * day), teachingEnd: new Date(Date.now() + 80 * day),
      advisingDeadline: new Date(Date.now() + 10 * day), swapDeadline: new Date(Date.now() + 20 * day),
    });
    for (const n of names.slice(0, 6)) {
      const courses = ["p1", "p2", "p3"].includes(n) ? [seCourse._id, aiCourse._id] : [seCourse._id];
      await StudentSchedule.create({ student: await userId(n), term: term._id, studentType: "advising", status: "Draft", courses });
    }
    const coordinator = await User.findOne({ email: "coord@guc.edu.eg" });
    [se, ai] = await CourseProject.create([
      { course: seCourse._id, courseCode: "CSEN 603", term: term._id, title: "SE", minTeamSize: 2, maxTeamSize: 3, formationOpensAt: new Date(Date.now() - day), formationDeadline: new Date(Date.now() + 5 * day), status: "Open", requireLeaderApproval: true, createdBy: coordinator._id },
      { course: aiCourse._id, courseCode: "CSEN 901", term: term._id, title: "AI", minTeamSize: 2, maxTeamSize: 2, formationOpensAt: new Date(Date.now() - day), formationDeadline: new Date(Date.now() + 5 * day), status: "Open", requireLeaderApproval: false, createdBy: coordinator._id },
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

  let alpha;
  let beta;
  const seat = async () => (await ProjectGroup.findById(alpha)).memberCount;

  describe("F3-10 and F3-11 the finder", () => {
    before(async () => {
      alpha = (await as("p1")("POST", `/${se._id}/groups`, { name: "Alpha" })).body.group.id;
      beta = (await as("p2")("POST", `/${se._id}/groups`, { name: "Beta" })).body.group.id;
    });

    test("only students, and only students who take a project's course, find groups", async () => {
      assert.equal((await request("GET", "/finder", { asEmail: "coord@guc.edu.eg" })).status, 403);
      const none = (await as("zed")("GET", "/finder")).body;
      assert.deepEqual(none.groups, []);
      assert.deepEqual(none.projects, []);
    });

    test("a group shows its name, size, seats, join rule and its members' names and IDs, and nothing else about them", async () => {
      const { groups } = (await as("p3")("GET", "/finder")).body;
      const group = groups.find((g) => g.name === "Alpha");

      assert.equal(group.seatsLeft, 2);
      assert.equal(group.memberCount, 1);
      assert.equal(group.requireLeaderApproval, true);
      assert.equal(group.courseCode, "CSEN 603");
      assert.deepEqual(group.members.map((m) => [m.fullName, m.role]), [["P1", "leader"]]);
      assert.deepEqual(Object.keys(group.members[0]).sort(), ["fullName", "role", "studentId"]);
      for (const forbidden of ["leader", "leaderId", "leaderName", "students"]) assert.equal(forbidden in group, false, forbidden);
    });

    test("the list can be filtered by project, and a student in a group sees no groups of that project", async () => {
      assert.deepEqual((await as("p3")("GET", `/finder?project=${ai._id}`)).body.groups, []); // nobody has made an AI group yet
      assert.deepEqual((await as("p3")("GET", `/finder?project=${se._id}`)).body.groups.map((g) => g.name).sort(), ["Alpha", "Beta"]);

      const own = (await as("p1")("GET", "/finder")).body;
      assert.equal(own.projects.find((p) => p.courseCode === "CSEN 603").inGroup, true);
      assert.equal(own.groups.filter((g) => g.courseCode === "CSEN 603").length, 0);
    });
  });

  describe("F3-11 one waiting request per project", () => {
    test("asking a second group while one request is waiting is refused until it is withdrawn", async () => {
      const first = await as("p3")("POST", `/groups/${alpha}/join`, { message: "I can do the backend" });
      assert.equal(first.status, 201);
      assert.equal(first.body.joined, false);

      assert.equal((await as("p3")("POST", `/groups/${beta}/join`, {})).body.error.code, "ALREADY_REQUESTED");
      const finder = (await as("p3")("GET", "/finder")).body.groups;
      assert.equal(finder.find((g) => g.name === "Alpha").myRequestId, first.body.requestId);
      assert.equal(finder.find((g) => g.name === "Beta").blockedByOtherRequest, true);

      assert.equal((await as("p3")("POST", `/requests/${first.body.requestId}/withdraw`)).status, 200);
      assert.equal((await as("p3")("POST", `/groups/${beta}/join`, {})).status, 201);
    });

    test("the workspace shows the applicant their own request and the leader the requests waiting", async () => {
      assert.equal((await as("p3")("GET", `/${se._id}/mine`)).body.myRequest.groupName, "Beta");
      const leader = (await as("p2")("GET", `/${se._id}/mine`)).body;
      assert.equal(leader.joinRequests.length, 1);
      assert.equal(leader.joinRequests[0].student.fullName, "P3");
      assert.equal((await as("p1")("GET", `/${se._id}/mine`)).body.joinRequests.length, 0);
      assert.equal((await as("p2")("GET", "/my")).body.projects.find((p) => p.courseCode === "CSEN 603").myGroup.pendingRequests, 1);
    });
  });

  describe("F3-08 and F3-12 the leader decides", () => {
    test("only the leader of that group can answer", async () => {
      const request = await JoinRequest.findOne({ student: await userId("p3"), status: "Pending" });
      assert.equal((await as("p1")("POST", `/requests/${request._id}/accept`)).body.error.code, "NOT_LEADER");
      assert.equal((await as("p4")("POST", `/requests/${request._id}/reject`)).body.error.code, "NOT_LEADER");
    });

    test("rejecting records the reason and tells the applicant", async () => {
      const request = await JoinRequest.findOne({ student: await userId("p3"), status: "Pending" });
      const response = await as("p2")("POST", `/requests/${request._id}/reject`, { reason: "We already have a backend person" });

      assert.equal(response.status, 200);
      const stored = await JoinRequest.findById(request._id);
      assert.equal(stored.status, "Rejected");
      assert.equal(stored.decisionReason, "We already have a backend person");
      const note = await Notification.findOne({ recipient: await userId("p3"), title: "Request not accepted" });
      assert.match(note.message, /already have a backend person/);
      assert.equal((await as("p2")("POST", `/requests/${request._id}/accept`)).body.error.code, "REQUEST_CLOSED");
    });

    test("accepting adds the student, closes their other requests and tells them", async () => {
      const asked = await as("p3")("POST", `/groups/${alpha}/join`, {});
      const accepted = await as("p1")("POST", `/requests/${asked.body.requestId}/accept`);

      assert.equal(accepted.status, 200);
      assert.equal(accepted.body.group.memberCount, 2);
      assert.equal(await seat(), 2);
      assert.equal((await as("p3")("GET", `/${se._id}/mine`)).body.myRole, "member");
      assert.equal(await Notification.countDocuments({ recipient: await userId("p3"), title: "You joined a group" }), 1);
    });

    test("two requests for the last seat accepted at the same moment: one wins, the other is told the group filled up", async () => {
      await as("p4")("POST", `/groups/${alpha}/join`, {});
      await as("p5")("POST", `/groups/${alpha}/join`, {});
      const [r4, r5] = await Promise.all([JoinRequest.findOne({ student: await userId("p4"), status: "Pending" }), JoinRequest.findOne({ student: await userId("p5"), status: "Pending" })]);

      const answers = await Promise.all([as("p1")("POST", `/requests/${r4._id}/accept`), as("p1")("POST", `/requests/${r5._id}/accept`)]);

      assert.deepEqual(answers.map((a) => a.status).sort(), [200, 409]);
      assert.equal(answers.find((a) => a.status === 409).body.error.code, "GROUP_FULL");
      assert.equal(await seat(), 3);
      assert.equal(await GroupMember.countDocuments({ group: alpha, membershipStatus: "Active" }), 3);

      const loser = [r4, r5].find((r) => answers[[r4, r5].indexOf(r)].status === 409);
      assert.equal((await JoinRequest.findById(loser._id)).status, "Rejected");
      assert.equal(await Notification.countDocuments({ recipient: loser.student, message: /filled up/ }), 1);
    });

    test("a full group cannot be asked, and the finder lists it last, marked full", async () => {
      assert.equal((await as("p6")("POST", `/groups/${alpha}/join`, {})).body.error.code, "GROUP_FULL");
      const groups = (await as("p6")("GET", "/finder")).body.groups.filter((g) => g.courseCode === "CSEN 603");
      assert.deepEqual(groups.map((g) => [g.name, g.full]), [["Beta", false], ["Alpha", true]]);
    });
  });

  describe("F3-12 a seat that just opened", () => {
    test("when a member leaves, the group's seat is highlighted in the finder", async () => {
      await as("p3")("POST", `/groups/${alpha}/leave`);

      const groups = (await as("p6")("GET", "/finder")).body.groups.filter((g) => g.courseCode === "CSEN 603");
      assert.equal(groups.find((g) => g.name === "Alpha").recentlyOpened, true);
      assert.equal(groups.find((g) => g.name === "Beta").recentlyOpened, false);
      assert.equal(groups[0].name, "Alpha"); // highlighted seats come first
    });
  });

  describe("a project where anyone can take a free seat", () => {
    test("asking joins at once, and the capacity guard still holds", async () => {
      const made = await as("p1")("POST", `/${ai._id}/groups`, { name: "AI Crew" });
      const group = made.body.group.id;

      const joined = await as("p2")("POST", `/groups/${group}/join`, {});
      assert.equal(joined.status, 201);
      assert.equal(joined.body.joined, true);
      assert.equal(joined.body.workspace.group.memberCount, 2);

      assert.equal((await as("p3")("POST", `/groups/${group}/join`, {})).body.error.code, "GROUP_FULL");
      assert.equal(await Notification.countDocuments({ recipient: await userId("p1"), message: /P2 joined/ }), 1);
    });
  });

  describe("after the deadline", () => {
    test("requests can no longer be sent or answered", async () => {
      await as("p6")("POST", `/groups/${beta}/join`, {});
      const pending = await JoinRequest.findOne({ student: await userId("p6"), status: "Pending" });

      await CourseProject.updateOne({ _id: se._id }, { formationDeadline: new Date(Date.now() - 1000) });
      await syncProjectStatuses();

      assert.equal((await as("p2")("POST", `/requests/${pending._id}/accept`)).body.error.code, "PROJECT_NOT_OPEN");
      assert.equal((await as("p6")("POST", `/groups/${alpha}/join`, {})).body.error.code, "PROJECT_NOT_OPEN");
      assert.deepEqual((await as("p6")("GET", "/finder")).body.groups.filter((g) => g.courseCode === "CSEN 603"), []);
    });
  });
});
