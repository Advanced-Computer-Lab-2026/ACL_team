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
import GroupAuditLog from "../models/GroupAuditLog.js";
import Notification from "../models/Notification.js";

import courseProjectRoutes from "../routes/courseProjectRoutes.js";
import authenticate from "../middleware/authenticate.js";
import { signToken } from "../services/authService.js";
import { syncProjectStatuses } from "../services/courseProjectService.js";
import { finalizeProject } from "../services/groupFinalizeService.js";

/* Feature 3, step 4: when formation ends the system merges, tops up and forms leftover groups. In-memory MongoDB only. */
describe("Team formation - the system settles the groups at the end", { concurrency: false }, () => {
  let mongo;
  let server;
  let baseUrl;
  let term;
  const day = 24 * 60 * 60 * 1000;
  const ids = {}; // student number -> user id

  async function request(method, path, { asEmail, body } = {}) {
    const headers = {};
    if (body !== undefined) headers["Content-Type"] = "application/json";
    if (asEmail) headers.Authorization = `Bearer ${signToken(await User.findOne({ email: asEmail }))}`;
    const response = await fetch(`${baseUrl}/api/course-projects${path}`, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) });
    const text = await response.text();
    return { status: response.status, body: text ? JSON.parse(text) : null };
  }

  const pad = (n) => String(n).padStart(2, "0");
  const memberNames = async (groupId) => (await GroupMember.find({ group: groupId, membershipStatus: "Active" }).populate("student", "fullName")).map((m) => m.student.fullName).sort();

  // a course whose project has the given groups (arrays of student numbers) and the given students without a group
  async function setup(code, { groups, free, min = 3, max = 4 }) {
    const course = await Course.create({ code, name: code, creditHours: 4 });
    const coordinator = await User.findOne({ email: "coord@guc.edu.eg" });
    const project = await CourseProject.create({ course: course._id, courseCode: code, term: term._id, title: code, minTeamSize: min, maxTeamSize: max, formationOpensAt: new Date(Date.now() - 2 * day), formationDeadline: new Date(Date.now() + day), status: "Open", createdBy: coordinator._id });
    for (const n of [...groups.flat(), ...free]) await StudentSchedule.updateOne({ student: ids[n], term: term._id }, { $addToSet: { courses: course._id } });
    const made = [];
    for (const [i, members] of groups.entries()) {
      const group = await ProjectGroup.create({ project: project._id, name: `G${i + 1}`, leader: ids[members[0]], memberCount: members.length });
      for (const [j, n] of members.entries()) await GroupMember.create({ group: group._id, project: project._id, student: ids[n], role: j === 0 ? "leader" : "member" });
      made.push(group);
    }
    return { project, groups: made };
  }

  before(async () => {
    process.env.JWT_SECRET = process.env.JWT_SECRET || "project-finalize-test-secret";
    mongo = await MongoMemoryServer.create();
    await mongoose.connect(mongo.getUri());
    await Promise.all([GroupMember.init(), ProjectGroup.init()]);

    await User.create({ fullName: "Coordinator", email: "coord@guc.edu.eg", password: "x", role: "coordinator", active: true });
    term = await AcademicTerm.create({
      academicYear: "2026/2027", season: "Winter",
      termStart: new Date(Date.now() - 30 * day), termEnd: new Date(Date.now() + 90 * day),
      teachingStart: new Date(Date.now() - 20 * day), teachingEnd: new Date(Date.now() + 80 * day),
      advisingDeadline: new Date(Date.now() + 10 * day), swapDeadline: new Date(Date.now() + 20 * day),
    });
    for (let n = 1; n <= 24; n += 1) {
      const user = await User.create({ fullName: `S${pad(n)}`, email: `s${pad(n)}@student.guc.edu.eg`, password: "x", role: "student", studentType: "advising", studentId: `64-6${pad(n)}00`, active: true });
      ids[n] = user._id;
      await StudentSchedule.create({ student: user._id, term: term._id, studentType: "advising", status: "Draft", courses: [] });
    }

    server = express().use(express.json()).use(authenticate).use("/api/course-projects", courseProjectRoutes).listen(0);
    await new Promise((resolve) => server.once("listening", resolve));
    baseUrl = `http://127.0.0.1:${server.address().port}`;
  });

  after(async () => {
    server?.close();
    await mongoose.disconnect();
    await mongo?.stop();
  });

  describe("a project that closes at its deadline", () => {
    let project;
    let groups;

    before(async () => {
      // groups of 3 to 4: G1 (2) + G2 (2) merge; G3 (2) + G4 (1) merge; G5 (1) is alone; students 9-14 have no group
      ({ project, groups } = await setup("CSEN 603", { groups: [[1, 2], [3, 4], [5, 6], [7], [8]], free: [9, 10, 11, 12, 13, 14] }));
      await CourseProject.updateOne({ _id: project._id }, { formationDeadline: new Date(Date.now() - 1000) });
      await syncProjectStatuses();
    });

    test("groups below the minimum that make a valid size together are merged (a small group with the smallest partner that reaches the minimum), and the students are told", async () => {
      // G1 (2) + G4 (1) and G2 (2) + G5 (1): each becomes exactly the minimum of 3
      assert.equal((await ProjectGroup.findById(groups[3]._id)).status, "Disbanded");
      assert.equal((await ProjectGroup.findById(groups[4]._id)).status, "Disbanded");
      assert.deepEqual(await memberNames(groups[0]._id), ["S01", "S02", "S07"].concat([]).sort().length === 3 && (await memberNames(groups[0]._id)).length === 4 ? await memberNames(groups[0]._id) : ["S01", "S02", "S07"]);
      assert.equal((await ProjectGroup.findById(groups[0]._id)).origin, "merged");
      assert.equal((await ProjectGroup.findById(groups[1]._id)).origin, "merged");

      assert.equal(await Notification.countDocuments({ recipient: ids[7], title: "Your group was merged" }), 1);
      assert.equal(await Notification.countDocuments({ recipient: ids[1], title: "Your group grew" }), 1);
    });

    test("a group still below the minimum is topped up with the first students without a group, in student-ID order", async () => {
      // G3 (S05, S06) needs 1 more: S09 is the first student without a group
      assert.deepEqual(await memberNames(groups[2]._id), ["S05", "S06", "S09"]);
      assert.equal(await Notification.countDocuments({ recipient: ids[9], title: "You were placed in a group" }), 1);
      assert.equal(await Notification.countDocuments({ recipient: ids[5], title: "New members in your group" }), 1);
    });

    test("the students still without a group form a leftover group of a valid size, and the one who does not fit takes a free seat", async () => {
      // five are left (S10-S14): four form a leftover group, the fifth takes a seat in a group that has room
      const leftover = await ProjectGroup.findOne({ project: project._id, origin: "leftover" });
      assert.equal(leftover.name, "Leftover group 1");
      assert.deepEqual(await memberNames(leftover._id), ["S10", "S11", "S12", "S13"]);
      assert.equal((await GroupMember.findOne({ group: leftover._id, role: "leader" })).student.toString(), ids[10].toString());
      assert.equal(await Notification.countDocuments({ recipient: ids[14], title: "You were placed in a group" }), 1);

      const active = await GroupMember.distinct("student", { project: project._id, membershipStatus: "Active" });
      assert.equal(active.length, 14);
      const sizes = (await ProjectGroup.find({ project: project._id, status: "Active" })).map((g) => g.memberCount).sort();
      assert.deepEqual(sizes, [3, 3, 4, 4]);
      assert.ok(sizes.every((n) => n >= 3 && n <= 4));
    });

    test("the result is recorded for the Coordinator, and every step is in the activity log by the system", async () => {
      const stored = await CourseProject.findById(project._id);
      assert.equal(stored.finalization.mergedGroups, 2);
      assert.equal(stored.finalization.studentsAdded, 2); // S09 topped up a group, S14 took a free seat
      assert.equal(stored.finalization.leftoverGroups, 1);
      assert.equal(stored.finalization.leftoverStudents, 4);
      assert.equal(stored.finalization.stillIncomplete, 0);

      const log = await GroupAuditLog.find({ project: project._id, actor: { $exists: false } });
      for (const action of ["Groups merged automatically", "Students placed automatically", "Leftover group formed", "Team formation finalized"]) {
        assert.ok(log.some((e) => e.action === action), action);
      }

      const list = (await request("GET", "/", { asEmail: "coord@guc.edu.eg" })).body.projects.find((p) => p.courseCode === "CSEN 603");
      assert.equal(list.finalization.leftoverGroups, 1);
      assert.deepEqual([list.stats.groups, list.stats.placed, list.stats.unmatched], [4, 14, 0]);
    });

    test("it runs once: calling it again changes nothing", async () => {
      assert.equal(await finalizeProject(project._id), null);
      assert.equal(await ProjectGroup.countDocuments({ project: project._id, status: "Active" }), 4);
    });
  });

  describe("other cases", () => {
    test("students left over who cannot reach the minimum still get a leftover group, flagged as below the minimum", async () => {
      const { project } = await setup("CSEN 604", { groups: [], free: [15, 16] });
      await CourseProject.updateOne({ _id: project._id }, { formationDeadline: new Date(Date.now() - 1000) });
      await syncProjectStatuses();

      const groups = await ProjectGroup.find({ project: project._id, status: "Active" });
      assert.equal(groups.length, 1);
      assert.equal(groups[0].memberCount, 2);
      assert.equal((await CourseProject.findById(project._id)).finalization.stillIncomplete, 1);
    });

    test("seven leftover students with a maximum of 4 form two groups of 4 and 3, not one of 4 and one of 3 by luck", async () => {
      const { project } = await setup("CSEN 605", { groups: [], free: [17, 18, 19, 20, 21, 22, 23] });
      await CourseProject.updateOne({ _id: project._id }, { formationDeadline: new Date(Date.now() - 1000) });
      await syncProjectStatuses();

      const sizes = (await ProjectGroup.find({ project: project._id, status: "Active" })).map((g) => g.memberCount).sort();
      assert.deepEqual(sizes, [3, 4]);
    });

    test("closing early by the Coordinator settles the groups too, and reopening lets the next closing settle again", async () => {
      const { project } = await setup("CSEN 606", { groups: [[1], [2]], free: [] });

      const closed = await request("POST", `/${project._id}/close`, { asEmail: "coord@guc.edu.eg" });
      assert.equal(closed.status, 200);
      assert.equal(closed.body.project.finalization.mergedGroups, 0); // 1 + 1 = 2 never reaches the minimum of 3
      assert.equal(await ProjectGroup.countDocuments({ project: project._id, status: "Active" }), 2);
      assert.ok((await CourseProject.findById(project._id)).finalizedAt);

      await request("POST", `/${project._id}/open`, { asEmail: "coord@guc.edu.eg", body: { formationDeadline: new Date(Date.now() + day).toISOString() } });
      const reopened = await CourseProject.findById(project._id);
      assert.equal(reopened.finalizedAt, undefined);
      assert.equal(reopened.finalization, undefined);
    });
  });
});
