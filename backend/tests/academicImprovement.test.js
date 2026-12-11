import { after, before, describe, test } from "node:test";
import assert from "node:assert/strict";
import express from "express";
import mongoose from "mongoose";
import { MongoMemoryServer } from "mongodb-memory-server";

import AcademicImprovementRequest from "../models/AcademicImprovementRequest.js";
import AcademicImprovementPlan from "../models/AcademicImprovementPlan.js";
import AcademicRecord from "../models/AcademicRecord.js";
import Course from "../models/Course.js";
import Notification from "../models/Notification.js";
import User from "../models/User.js";
import academicImprovementRoutes from "../routes/academicImprovementRoutes.js";
import authenticate from "../middleware/authenticate.js";
import { signToken } from "../services/authService.js";

describe("Academic improvement requests", { concurrency: false }, () => {
  let mongo;
  let server;
  let baseUrl;
  let student;
  let advisor;
  let otherAdvisor;
  let coordinator;

  async function call(method, path, user, body) {
    const headers = { "Content-Type": "application/json" };
    if (user) headers.Authorization = `Bearer ${signToken(user)}`;
    const response = await fetch(`${baseUrl}/api/academic-improvement${path}`, {
      method,
      headers,
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    const text = await response.text();
    return { status: response.status, body: text ? JSON.parse(text) : null };
  }

  before(async () => {
    process.env.JWT_SECRET = process.env.JWT_SECRET || "academic-improvement-test-secret";
    mongo = await MongoMemoryServer.create();
    await mongoose.connect(mongo.getUri());

    [advisor, otherAdvisor] = await User.create([
      { fullName: "Assigned Advisor", email: "advisor@guc.edu.eg", password: "x", role: "advisor", active: true },
      { fullName: "Other Advisor", email: "other-advisor@guc.edu.eg", password: "x", role: "advisor", active: true },
    ]);
    coordinator = await User.create({
      fullName: "Coordinator",
      email: "coordinator@guc.edu.eg",
      password: "x",
      role: "coordinator",
      active: true,
    });
    student = await User.create({
      fullName: "Student One",
      email: "student@guc.edu.eg",
      password: "x",
      role: "student",
      studentType: "normal",
      studentId: "64-90001",
      major: "CS",
      currentSemester: 3,
      gpa: 3.2,
      assignedAdvisor: advisor._id,
    });

    const [passedCourse, failedCourse, remainingCourse] = await Course.create([
      { code: "CSEN101", name: "Programming", creditHours: 3, courseType: "core", curriculum: [{ major: "CS", semester: 1 }] },
      { code: "CSEN102", name: "Data Structures", creditHours: 4, courseType: "core", curriculum: [{ major: "CS", semester: 2 }] },
      { code: "CSEN103", name: "Algorithms", creditHours: 3, courseType: "core", curriculum: [{ major: "CS", semester: 3 }] },
    ]);
    await AcademicRecord.create([
      { student: student._id, course: passedCourse._id, courseCode: "CSEN101", academicYear: "2024/2025", season: "Winter", semester: 1, status: "failed", grade: "F", gradePoints: 5, creditHours: 3 },
      { student: student._id, course: passedCourse._id, courseCode: "CSEN101", academicYear: "2024/2025", season: "Spring", semester: 1, status: "passed", grade: "C", gradePoints: 3, creditHours: 3 },
      { student: student._id, course: failedCourse._id, courseCode: "CSEN102", academicYear: "2025/2026", season: "Winter", semester: 2, status: "failed", grade: "F", gradePoints: 5, creditHours: 4 },
    ]);
    assert.ok(remainingCourse);

    server = express()
      .use(express.json())
      .use(authenticate)
      .use("/api/academic-improvement", academicImprovementRoutes)
      .listen(0);
    await new Promise((resolve) => server.once("listening", resolve));
    baseUrl = `http://127.0.0.1:${server.address().port}`;
  });

  after(async () => {
    server?.close();
    await mongoose.disconnect();
    await mongo?.stop();
  });

  test("returns an automatically assembled academic snapshot", async () => {
    const result = await call("GET", "/mine", student);
    assert.equal(result.status, 200);
    assert.equal(result.body.academicSnapshot.student.currentCgpa, 3.2);
    assert.equal(result.body.academicSnapshot.completedHours, 3);
    assert.deepEqual(result.body.academicSnapshot.failedCourses.map((course) => course.code), ["CSEN101", "CSEN102"]);
    assert.deepEqual(result.body.academicSnapshot.repeatedCourses.map((course) => course.code), ["CSEN101"]);
    assert.equal(result.body.academicSnapshot.remainingCreditHours.requiredCourses, 7);
    assert.equal(result.body.advisor.email, advisor.email);
  });

  test("submits a validated request with a server-generated snapshot and notifies its advisor", async () => {
    const result = await call("POST", "/", student, {
      targetCgpa: 3.1,
      strugglingCourses: ["CSEN101", "CSEN102"],
      concerns: "I am struggling with the workload and exam preparation.",
      academicSnapshot: { student: { currentCgpa: 0.7 } },
    });
    assert.equal(result.status, 200);
    assert.equal(result.body.request.targetCgpa, 3.1);

    const saved = await AcademicImprovementRequest.findById(result.body.request.id).lean();
    assert.equal(saved.academicSnapshot.student.currentCgpa, 3.2);
    assert.equal(saved.academicSnapshot.attempts.length, 3);
    assert.ok(await Notification.findOne({ recipient: advisor._id, type: "academicImprovement" }));

    const ownRequests = await call("GET", "/mine", student);
    assert.equal(ownRequests.body.requests.length, 1);
  });

  test("validates the course input and scopes the advisor inbox", async () => {
    const invalidBody = await call("POST", "/", student, []);
    assert.equal(invalidBody.status, 400);
    assert.equal(invalidBody.body.error.code, "INVALID_REQUEST");

    const invalidTarget = await call("POST", "/", student, {
      targetCgpa: true,
      strugglingCourses: ["CSEN102"],
      concerns: "I need help improving my academic results.",
    });
    assert.equal(invalidTarget.status, 400);
    assert.equal(invalidTarget.body.error.code, "INVALID_TARGET_CGPA");

    const invalid = await call("POST", "/", student, {
      targetCgpa: 3.1,
      strugglingCourses: ["x".repeat(81)],
      concerns: "I need help improving my academic results.",
    });
    assert.equal(invalid.status, 400);
    assert.equal(invalid.body.error.code, "INVALID_COURSE");

    const inbox = await call("GET", "/inbox", advisor);
    const otherInbox = await call("GET", "/inbox", otherAdvisor);
    assert.equal(inbox.body.requests.length, 1);
    assert.equal(inbox.body.requests[0].student.email, student.email);
    assert.equal(otherInbox.body.requests.length, 0);
  });

  test("gives coordinators read-only access to all requests", async () => {
    const requests = await call("GET", "/coordinator/requests", coordinator);
    assert.equal(requests.status, 200);
    assert.equal(requests.body.requests.length, 1);
    assert.equal(requests.body.requests[0].student.email, student.email);
    assert.equal(requests.body.requests[0].advisor.email, advisor.email);

    assert.equal((await call("GET", "/coordinator/requests", advisor)).status, 403);
    assert.equal((await call("GET", "/coordinator/requests", student)).status, 403);
    const requestId = requests.body.requests[0].id;
    const readOnly = await call("GET", `/coordinator/requests/${requestId}`, coordinator);
    assert.equal(readOnly.status, 200);
    assert.ok(readOnly.body.request.student.fullName && readOnly.body.overview);
    assert.equal((await call("GET", `/coordinator/requests/${requestId}`, advisor)).status, 403);
    assert.equal((await call("GET", `/advisor/requests/${requestId}`, coordinator)).status, 403);
    assert.equal((await call("POST", `/advisor/requests/${requestId}/plan/publish`, coordinator)).status, 403);
  });

  test("requires an active assigned advisor before accepting a request", async () => {
    const studentWithoutAdvisor = await User.create({
      fullName: "Unassigned Student",
      email: "unassigned@guc.edu.eg",
      password: "x",
      role: "student",
      studentType: "normal",
      studentId: "64-90002",
      major: "CS",
      currentSemester: 3,
    });
    const result = await call("POST", "/", studentWithoutAdvisor, {
      targetCgpa: 3.1,
      strugglingCourses: ["CSEN102"],
      concerns: "I need help improving my academic results.",
    });
    assert.equal(result.status, 409);
    assert.equal(result.body.error.code, "NO_ADVISOR");
  });

  test("validates scenarios, publishes versioned plans, and accepts student review", async () => {
    const request = await AcademicImprovementRequest.findOne({ student: student._id });
    const detailPath = `/advisor/requests/${request._id}`;
    const detail = await call("GET", detailPath, advisor);
    assert.equal(detail.status, 200);
    assert.equal(detail.body.gradePoints.B, 2);
    assert.equal(detail.body.workloadIndicators.find((item) => item.code === "CSEN101").sampleSize, 2);

    // Realistic starting points: three scenarios, the biggest levers, and grades limited by this student's own record
    const planning = detail.body.planning;
    assert.deepEqual(planning.scenarios.map((x) => x.name), ["Target plan", "Easier plan"]);
    assert.ok(planning.levers.length > 0);
    const ahead = planning.courses.find((c) => c.code === "CSEN102");
    assert.equal(ahead.failedBefore, true, "failed courses are planned first");
    assert.ok(!ahead.options.includes("A+") && !ahead.options.includes("A"), "a weak record is never offered an A");
    assert.ok(planning.bounds.minTarget > 0.7 && planning.bounds.minTarget <= planning.bounds.maxTarget);
    const tooGood = await call("POST", `${detailPath}/simulate`, advisor, { scenarios: [
      { name: "One", termLabel: "Next term", courses: [{ code: "CSEN102", targetGrade: "A+" }] },
      { name: "Two", termLabel: "Next term", courses: [{ code: "CSEN102", targetGrade: "C+" }] },
    ] });
    assert.equal(tooGood.status, 400);
    assert.equal(tooGood.body.error.code, "UNREALISTIC_GRADE");
    // The student's cumulative view suggests next courses (failed ones first) and the planner keeps a private draft
    const mine = await call("GET", "/mine", student);
    assert.ok(mine.body.planningNext.next.length > 0);
    assert.equal(mine.body.planningNext.next[0].failedBefore, true);
    const planner = await call("PUT", "/my/planner", student, { entries: [{ goal: "Pass CSEN102", target: "C+" }, { goal: "" }] });
    assert.equal(planner.status, 200);
    assert.equal(planner.body.entries.length, 1);
    assert.equal((await call("GET", "/my/planner", student)).body.entries[0].goal, "Pass CSEN102");
    // A cumulative request needs no course choice: the system proposes the next courses (failed ones first)
    const cumulative = await call("POST", "/", student, { mode: "cumulative", targetCgpa: mine.body.planningNext.bounds.maxTarget, concerns: "I want to raise my cumulative CGPA." });
    assert.equal(cumulative.status, 200);
    assert.equal(cumulative.body.request.mode, "cumulative");
    assert.equal(cumulative.body.request.strugglingCourses[0].code, "CSEN102");
    const unrealisticTarget = await call("POST", "/", student, { targetCgpa: 0.8, strugglingCourses: ["CSEN102"], concerns: "I want a much better CGPA this term." });
    assert.equal(unrealisticTarget.body.error.code, "UNREALISTIC_TARGET_CGPA");
    // GUC scale, lower is better: the suggestion never sits above the CGPA now, and a worse target is refused
    for (const p of [mine.body.planning, mine.body.planningNext]) {
      assert.equal(p.bounds.maxTarget, mine.body.baseline.cgpa);
      assert.ok(p.suggestedTarget <= p.bounds.maxTarget && p.suggestedTarget >= p.bounds.minTarget);
    }
    const worseTarget = await call("POST", "/", student, { targetCgpa: Math.min(5, mine.body.baseline.cgpa + 0.08), strugglingCourses: ["CSEN102"], concerns: "I want to improve this term please." });
    assert.equal(worseTarget.status, 400);
    assert.equal(worseTarget.body.error.code, "TARGET_WORSE_THAN_CURRENT");

    const basePlan = {
      scenarios: [
        { name: "Conservative", termLabel: "Next term", courses: [{ code: "CSEN103", targetGrade: "C" }] },
        { name: "Ambitious", termLabel: "Next term", courses: [{ code: "CSEN102", targetGrade: "C+" }] },
      ],
      selectedScenarioName: "Ambitious",
      supportActions: [{ description: "Meet with the advisor to review progress." }],
      reviewDate: "2026-12-01",
    };
    const invalid = await call("PUT", `${detailPath}/plan`, advisor, { ...basePlan, scenarios: [] });
    assert.equal(invalid.status, 400);
    assert.equal(invalid.body.error.code, "INVALID_SCENARIOS");

    const saved = await call("PUT", `${detailPath}/plan`, advisor, basePlan);
    assert.equal(saved.status, 200);
    assert.equal(saved.body.plan.draft.baselineCgpa, 3.2);
    assert.equal(saved.body.plan.draft.baselineGpaCredits, 10);
    assert.equal(saved.body.plan.draft.scenarios.find((item) => item.name === "Conservative").projectedCgpa, 3.15);
    assert.equal(saved.body.plan.draft.scenarios.find((item) => item.name === "Ambitious").projectedCgpa, 3.06);

    const published = await call("POST", `${detailPath}/plan/publish`, advisor);
    assert.equal(published.status, 200);
    assert.equal(published.body.plan.published.content.version, 1);
    const planId = String(published.body.plan._id);
    const duplicatePublish = await call("POST", `${detailPath}/plan/publish`, advisor);
    assert.equal(duplicatePublish.status, 409);
    assert.equal(duplicatePublish.body.error.code, "PLAN_ALREADY_PUBLISHED");

    const revised = await call("PUT", `${detailPath}/plan`, advisor, {
      ...basePlan,
      changeReason: "Updated after advisor review",
    });
    assert.equal(revised.status, 200);
    assert.equal(revised.body.plan.draft.version, 2);
    assert.equal(revised.body.plan.versions.length, 1);
    assert.equal(revised.body.plan.versions[0].version, 1);
    const republished = await call("POST", `${detailPath}/plan/publish`, advisor);
    assert.equal(republished.body.plan.published.content.version, 2);

    const studentPlans = await call("GET", "/my/plans", student);
    assert.equal(studentPlans.status, 200);
    assert.equal(studentPlans.body.plans.length, 1);
    assert.equal(studentPlans.body.plans[0].content.version, 2);

    const changeRequest = await call("PATCH", `/my/plans/${planId}/review`, student, {
      decision: "Change requested",
      note: "Please include more time for the algorithms course.",
    });
    assert.equal(changeRequest.status, 200);
    assert.equal(changeRequest.body.status, "Change requested");
    assert.ok(await Notification.findOne({ recipient: advisor._id, type: "academicImprovement", title: "Academic improvement plan changes requested" }));
    const acknowledged = await call("PATCH", `/my/plans/${planId}/review`, student, { decision: "Acknowledged" });
    assert.equal(acknowledged.status, 200);
    assert.equal(acknowledged.body.status, "Acknowledged");
    const otherStudent = await User.create({
      fullName: "Other Student",
      email: "other-student@guc.edu.eg",
      password: "x",
      role: "student",
      studentType: "normal",
      studentId: "64-90003",
      major: "CS",
      currentSemester: 3,
    });
    assert.equal((await call("GET", "/my/plans", otherStudent)).body.plans.length, 0);
    assert.equal((await call("PATCH", `/my/plans/${planId}/review`, otherStudent, { decision: "Acknowledged" })).status, 404);

    // The student's map: the advisor's steps can be ticked but not removed, and the student adds their own
    const mapped = await call("PUT", `/my/plans/${planId}/steps`, student, { steps: [{ text: "Meet with the advisor to review progress.", own: false, done: true }, { text: "Study group on Sundays", own: true, done: false }] });
    assert.equal(mapped.status, 200);
    assert.equal(mapped.body.steps.length, 2);
    assert.equal(mapped.body.steps[0].done, true);
    assert.equal((await call("PUT", `/my/plans/${planId}/steps`, student, { steps: [] })).body.steps.length, 1, "the advisor's step stays");
    assert.equal((await call("PUT", `/my/plans/${planId}/steps`, otherStudent, { steps: [] })).status, 404);

    // Results tracking was removed from the feature: the student's plan carries no progress block
    const myPlans = await call("GET", "/my/plans", student);
    assert.equal(myPlans.body.plans[0].progress, undefined);
    assert.ok(await AcademicImprovementPlan.findById(planId));

    const foreign = await call("GET", detailPath, otherAdvisor);
    assert.equal(foreign.status, 404);
  });

  test("only students can submit and only advisors can open the inbox", async () => {
    const post = await call("POST", "/", advisor, {});
    const inbox = await call("GET", "/inbox", student);
    assert.equal(post.status, 403);
    assert.equal(inbox.status, 403);
  });
});
