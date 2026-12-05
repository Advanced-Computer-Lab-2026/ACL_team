import { after, before, describe, test } from "node:test";
import assert from "node:assert/strict";
import express from "express";
import mongoose from "mongoose";
import { MongoMemoryServer } from "mongodb-memory-server";

import User from "../models/User.js";
import Course from "../models/Course.js";
import Supervisor from "../models/Supervisor.js";
import ProjectTopic from "../models/ProjectTopic.js";
import AllocationRound from "../models/AllocationRound.js";
import ProjectAuditLog from "../models/ProjectAuditLog.js";

import projectAllocationRoutes from "../routes/projectAllocationRoutes.js";
import authenticate from "../middleware/authenticate.js";
import { signToken } from "../services/authService.js";

/*
| Bachelor-project allocation, steps 1 and 2 (F1-01 to F1-05): the round the Coordinator sets up and the topics
| they open for it. In-memory MongoDB only.
*/
describe("Project allocation - rounds and the topic catalogue", { concurrency: false }, () => {
  let mongo;
  let server;
  let baseUrl;
  let sup; // supervisors
  let topic; // topics by short name

  async function request(method, path, { asEmail, body } = {}) {
    const headers = {};
    if (body !== undefined) headers["Content-Type"] = "application/json";
    if (asEmail) headers.Authorization = `Bearer ${signToken(await User.findOne({ email: asEmail }))}`;

    const response = await fetch(`${baseUrl}/api/project-allocation${path}`, {
      method,
      headers,
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    const text = await response.text();

    return { status: response.status, body: text ? JSON.parse(text) : null };
  }

  const coordinator = (method, path, body) => request(method, path, { asEmail: "coord@guc.edu.eg", body });

  const day = 24 * 60 * 60 * 1000;
  const soon = () => new Date(Date.now() + day).toISOString();
  const later = () => new Date(Date.now() + 15 * day).toISOString();

  before(async () => {
    process.env.JWT_SECRET = process.env.JWT_SECRET || "project-allocation-test-secret";
    mongo = await MongoMemoryServer.create();
    await mongoose.connect(mongo.getUri());

    await User.create([
      { fullName: "Coordinator", email: "coord@guc.edu.eg", password: "x", role: "coordinator", active: true },
      { fullName: "Admin", email: "admin@guc.edu.eg", password: "x", role: "administrator", active: true },
      { fullName: "Advisor", email: "advisor@guc.edu.eg", password: "x", role: "advisor", active: true },
      { fullName: "Student", email: "student@student.guc.edu.eg", password: "x", role: "student", studentType: "advising", studentId: "64-90001", active: true },
    ]);

    await Course.create([
      { code: "CSEN 901", name: "Artificial Intelligence", creditHours: 4 },
      { code: "CSEN 703", name: "Analysis and Design of Algorithms", creditHours: 6 },
    ]);

    const [a, b] = await Supervisor.create([
      { title: "Dr.", fullName: "Test One", email: "one@faculty.guc.edu.eg", department: "CSE", researchAreas: ["Artificial Intelligence"], maxStudents: 4 },
      { title: "Prof.", fullName: "Test Two", email: "two@faculty.guc.edu.eg", department: "DMET", researchAreas: ["Media & Graphics"], maxStudents: 6 },
    ]);
    sup = { a, b };

    const [t1, t2, t3, t4] = await ProjectTopic.create([
      { title: "Topic A1", description: "d", supervisor: a._id, tags: ["Artificial Intelligence"], capacity: 2 },
      { title: "Topic A2", description: "d", supervisor: a._id, tags: ["Artificial Intelligence"], capacity: 2 },
      { title: "Topic A3", description: "d", supervisor: a._id, tags: ["Artificial Intelligence"], capacity: 2 },
      { title: "Topic B1", description: "d", supervisor: b._id, tags: ["Media & Graphics"], capacity: 3 },
    ]);
    topic = { a1: t1, a2: t2, a3: t3, b1: t4 };

    server = express().use(express.json()).use(authenticate).use("/api/project-allocation", projectAllocationRoutes).listen(0);
    await new Promise((resolve) => server.once("listening", resolve));
    baseUrl = `http://127.0.0.1:${server.address().port}`;
  });

  after(async () => {
    server?.close();
    await mongoose.disconnect();
    await mongo?.stop();
  });

  describe("who may do what", () => {
    test("a student and an advisor cannot open the coordinator's pages", async () => {
      for (const asEmail of ["student@student.guc.edu.eg", "advisor@guc.edu.eg"]) {
        const response = await request("GET", "/topics", { asEmail });
        assert.equal(response.status, 403);
      }
    });

    test("a signed-out request is refused", async () => {
      assert.equal((await request("GET", "/topics")).status, 401);
    });

    test("the administrator can look but not change anything", async () => {
      assert.equal((await request("GET", "/topics", { asEmail: "admin@guc.edu.eg" })).status, 200);
      assert.equal((await request("GET", "/audit", { asEmail: "admin@guc.edu.eg" })).status, 200);

      const write = await request("POST", "/rounds", { asEmail: "admin@guc.edu.eg", body: { name: "No", opensAt: soon(), closesAt: later() } });
      assert.equal(write.status, 403);
    });
  });

  describe("F1-01 create a round", () => {
    test("with no round yet there is no current round", async () => {
      const response = await coordinator("GET", "/rounds/current");
      assert.equal(response.status, 200);
      assert.equal(response.body.round, null);
    });

    test("a round needs a name and valid dates, and must close after it opens", async () => {
      assert.equal((await coordinator("POST", "/rounds", { opensAt: soon(), closesAt: later() })).body.error.code, "MISSING_FIELD");
      assert.equal((await coordinator("POST", "/rounds", { name: "X", opensAt: "not a date", closesAt: later() })).body.error.code, "INVALID_DATE");
      assert.equal((await coordinator("POST", "/rounds", { name: "X", opensAt: later(), closesAt: soon() })).body.error.code, "INVALID_DATES");
    });

    test("choices must be between 1 and 10", async () => {
      assert.equal((await coordinator("POST", "/rounds", { name: "X", opensAt: soon(), closesAt: later(), maxChoices: 11 })).body.error.code, "INVALID_CHOICES");
      assert.equal((await coordinator("POST", "/rounds", { name: "X", opensAt: soon(), closesAt: later(), maxChoices: 0 })).body.error.code, "INVALID_CHOICES");
    });

    test("a valid round is created as a Draft with 5 choices and the one hybrid policy, and logged", async () => {
      const response = await coordinator("POST", "/rounds", { name: "Bachelor Projects 2026/2027", opensAt: soon(), closesAt: later() });

      assert.equal(response.status, 201);
      assert.equal(response.body.round.status, "Draft");
      assert.equal(response.body.round.maxChoices, 5);
      assert.equal(response.body.round.policy, "hybrid");
      assert.equal(await ProjectAuditLog.countDocuments({ action: "Round created" }), 1);

      const current = await coordinator("GET", "/rounds/current");
      assert.equal(current.body.round.name, "Bachelor Projects 2026/2027");
      assert.equal(current.body.round.openTopics, 0);
    });

    test("a second round cannot be created while one is being set up", async () => {
      const refused = await coordinator("POST", "/rounds", { name: "Another", opensAt: soon(), closesAt: later() });

      assert.equal(refused.status, 409);
      assert.equal(refused.body.error.code, "ROUND_IN_PROGRESS");
      assert.equal(await AllocationRound.countDocuments(), 1);
    });

    test("a Draft round can be edited", async () => {
      const current = (await coordinator("GET", "/rounds/current")).body.round;
      const response = await coordinator("PATCH", `/rounds/${current.id}`, { maxChoices: 3 });

      assert.equal(response.status, 200);
      assert.equal(response.body.round.maxChoices, 3);
    });

    test("the policy cannot be chosen: a policy sent with a round is ignored", async () => {
      const current = (await coordinator("GET", "/rounds/current")).body.round;
      const response = await coordinator("PATCH", `/rounds/${current.id}`, { policy: "lottery" });

      assert.equal(response.status, 200);
      assert.equal(response.body.round.policy, "hybrid");
    });
  });

  describe("F1-02 browse the catalogue", () => {
    test("the coordinator sees every topic with its supervisor and the list of areas", async () => {
      const response = await coordinator("GET", "/topics");

      assert.equal(response.status, 200);
      assert.equal(response.body.topics.length, 4);
      assert.deepEqual(response.body.areas, ["Artificial Intelligence", "Media & Graphics"]);
      assert.equal(response.body.topics[0].supervisor.name, "Dr. Test One");
    });

    test("it can be filtered by area, supervisor and status, and searched", async () => {
      assert.equal((await coordinator("GET", "/topics?area=Media%20%26%20Graphics")).body.topics.length, 1);
      assert.equal((await coordinator("GET", `/topics?supervisor=${sup.a._id}`)).body.topics.length, 3);
      assert.equal((await coordinator("GET", "/topics?status=Open")).body.topics.length, 0);
      assert.equal((await coordinator("GET", "/topics?q=prof.%20test%20two")).body.topics.length, 1);
      assert.equal((await coordinator("GET", "/topics?status=Nope")).body.error.code, "INVALID_STATUS");
    });
  });

  describe("F1-03 open and close topics, change capacity", () => {
    test("opening a topic attaches it to the current round and is logged", async () => {
      const response = await coordinator("POST", `/topics/${topic.a1._id}/status`, { status: "Open" });

      assert.equal(response.status, 200);
      assert.equal(response.body.topic.status, "Open");
      assert.ok(response.body.topic.round);
      assert.equal(await ProjectAuditLog.countDocuments({ action: "Topic opened" }), 1);
    });

    test("a supervisor's open topics together cannot exceed their maximum", async () => {
      // Test One takes at most 4 students: A1 holds 2, A2 holds 2, so A3 cannot also be opened
      assert.equal((await coordinator("POST", `/topics/${topic.a2._id}/status`, { status: "Open" })).status, 200);

      const refused = await coordinator("POST", `/topics/${topic.a3._id}/status`, { status: "Open" });
      assert.equal(refused.status, 409);
      assert.equal(refused.body.error.code, "SUPERVISOR_FULL");
      assert.match(refused.body.error.message, /maximum of 4/);
    });

    test("raising a capacity past the supervisor's maximum is refused", async () => {
      const refused = await coordinator("PATCH", `/topics/${topic.a1._id}`, { capacity: 3 });
      assert.equal(refused.body.error.code, "SUPERVISOR_FULL");
    });

    test("capacity must be a whole number between 1 and 10", async () => {
      for (const capacity of [0, 11, 1.5, "lots"]) {
        assert.equal((await coordinator("PATCH", `/topics/${topic.b1._id}`, { capacity })).body.error.code, "INVALID_CAPACITY");
      }
    });

    test("a topic of another supervisor can change its capacity and the change is logged", async () => {
      const response = await coordinator("PATCH", `/topics/${topic.b1._id}`, { capacity: 4 });

      assert.equal(response.status, 200);
      assert.equal(response.body.topic.capacity, 4);
      assert.equal(await ProjectAuditLog.countDocuments({ action: "Topic edited" }), 1);
    });

    test("a topic can be closed again", async () => {
      const response = await coordinator("POST", `/topics/${topic.a2._id}/status`, { status: "Closed" });
      assert.equal(response.body.topic.status, "Closed");
    });

    test("an unknown topic or a bad status is refused", async () => {
      assert.equal((await coordinator("PATCH", `/topics/${new mongoose.Types.ObjectId()}`, { capacity: 2 })).status, 404);
      assert.equal((await coordinator("PATCH", "/topics/not-an-id", { capacity: 2 })).body.error.code, "INVALID_ID");
      assert.equal((await coordinator("POST", `/topics/${topic.a1._id}/status`, { status: "Half" })).body.error.code, "INVALID_STATUS");
    });
  });

  describe("F1-04 eligibility rule", () => {
    test("required courses with a minimum grade, a GPA and the programs can be set", async () => {
      const response = await coordinator("PATCH", `/topics/${topic.b1._id}`, {
        requiredCourses: [{ courseCode: "CSEN 901", minGrade: "B" }, { courseCode: "CSEN 703" }],
        minGpa: 2.5,
        programs: ["DMET"],
      });

      assert.equal(response.status, 200);
      assert.deepEqual(response.body.topic.requiredCourses, [{ courseCode: "CSEN 901", minGrade: "B" }, { courseCode: "CSEN 703", minGrade: "D" }]);
      assert.equal(response.body.topic.minGpa, 2.5);
      assert.deepEqual(response.body.topic.programs, ["DMET"]);
    });

    test("a course that is not in the catalogue, a bad grade, a bad GPA or a bad program is refused", async () => {
      assert.equal((await coordinator("PATCH", `/topics/${topic.b1._id}`, { requiredCourses: [{ courseCode: "XXXX 999" }] })).body.error.code, "UNKNOWN_COURSE");
      assert.equal((await coordinator("PATCH", `/topics/${topic.b1._id}`, { requiredCourses: [{ courseCode: "CSEN 901", minGrade: "Z" }] })).body.error.code, "INVALID_GRADE");
      assert.equal((await coordinator("PATCH", `/topics/${topic.b1._id}`, { minGpa: 5 })).body.error.code, "INVALID_GPA");
      assert.equal((await coordinator("PATCH", `/topics/${topic.b1._id}`, { programs: ["LAW"] })).body.error.code, "INVALID_PROGRAMS");
    });
  });

  describe("F1-05 supervisor workload", () => {
    test("each supervisor shows how many seats are open in the current round against their maximum", async () => {
      const response = await coordinator("GET", "/supervisors");
      const one = response.body.supervisors.find((s) => s.name === "Dr. Test One");
      const two = response.body.supervisors.find((s) => s.name === "Prof. Test Two");

      assert.equal(response.body.round.name, "Bachelor Projects 2026/2027");
      assert.equal(one.maxStudents, 4);
      assert.equal(one.openSeats, 2); // only A1 is open now (A2 was closed again)
      assert.equal(one.topicCount, 3);
      assert.equal(two.openSeats, 0);
    });
  });

  describe("opening and closing the round", () => {
    test("a round cannot open without an open topic, and no second round can be made beside an open one", async () => {
      await ProjectTopic.updateMany({}, { $set: { status: "Closed" } });

      const current = (await coordinator("GET", "/rounds/current")).body.round;
      assert.equal((await coordinator("POST", `/rounds/${current.id}/open`)).body.error.code, "NO_OPEN_TOPICS");

      await coordinator("POST", `/topics/${topic.b1._id}/status`, { status: "Open" });

      const opened = await coordinator("POST", `/rounds/${current.id}/open`);
      assert.equal(opened.status, 200);
      assert.equal(opened.body.round.status, "Open");

      // a second round cannot even be created while this one is open
      const refused = await coordinator("POST", "/rounds", { name: "Second", opensAt: soon(), closesAt: later() });
      assert.equal(refused.status, 409);
      assert.equal(refused.body.error.code, "ROUND_IN_PROGRESS");
    });

    test("while a round is open only its closing date can change", async () => {
      const current = (await coordinator("GET", "/rounds/current")).body.round;

      assert.equal((await coordinator("PATCH", `/rounds/${current.id}`, { maxChoices: 2 })).body.error.code, "ROUND_OPEN");
      assert.equal((await coordinator("PATCH", `/rounds/${current.id}`, { requireBachelorEligible: false })).body.error.code, "ROUND_OPEN");
      assert.equal((await coordinator("PATCH", `/rounds/${current.id}`, { closesAt: new Date(Date.now() + 20 * day).toISOString() })).status, 200);
    });

    test("closing the round locks its topics", async () => {
      const current = (await coordinator("GET", "/rounds/current")).body.round;
      const closed = await coordinator("POST", `/rounds/${current.id}/close`);

      assert.equal(closed.body.round.status, "Closed");
      assert.equal((await coordinator("POST", `/topics/${topic.b1._id}/status`, { status: "Closed" })).body.error.code, "ROUND_LOCKED");
      assert.equal((await coordinator("PATCH", `/topics/${topic.b1._id}`, { capacity: 2 })).body.error.code, "ROUND_LOCKED");
      assert.equal((await coordinator("PATCH", `/rounds/${current.id}`, { name: "Renamed" })).body.error.code, "ROUND_LOCKED");
      assert.equal((await coordinator("POST", `/rounds/${current.id}/close`)).body.error.code, "NOT_OPEN");
    });

    test("with every round closed, a topic cannot be opened", async () => {
      const refused = await coordinator("POST", `/topics/${topic.a1._id}/status`, { status: "Open" });
      assert.equal(refused.body.error.code, "NO_ROUND");
    });
  });

  describe("the audit log", () => {
    test("every change above was logged with who did it, newest first", async () => {
      const response = await coordinator("GET", "/audit");

      assert.equal(response.status, 200);
      assert.ok(response.body.entries.length >= 8);
      assert.equal(response.body.entries[0].actor.name, "Coordinator");
      assert.ok(response.body.entries.some((e) => e.action === "Round closed"));
      assert.ok(response.body.entries.some((e) => e.action === "Topic edited"));
    });
  });
});
