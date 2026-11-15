import { after, before, beforeEach, describe, test } from "node:test";
import assert from "node:assert/strict";
import mongoose from "mongoose";
import { MongoMemoryServer } from "mongodb-memory-server";

import AcademicRecord from "../models/AcademicRecord.js";
import AcademicTerm from "../models/AcademicTerm.js";
import Course from "../models/Course.js";
import ExtraHoursRequest from "../models/ExtraHoursRequest.js";
import GraduationPlan from "../models/GraduationPlan.js";
import Notification from "../models/Notification.js";
import User from "../models/User.js";
import {
  GraduationPlanError,
  creditLimitFor,
  createGraduationPlan,
  decideGraduationPlan,
  deleteGraduationPlan,
  findPlanTerms,
  getGraduationPlanForStaff,
  getMyAcceptedPlan,
  getPlanEditorContext,
  listMyGraduationPlans,
  listSubmittedPlans,
  submitGraduationPlan,
  updateGraduationPlan,
} from "../services/graduationPlanService.js";

// Member 7 - Requirements 103-107, 110-114 (graduation plans)

const DAY = 24 * 60 * 60 * 1000;
const NOW = new Date();
const at = (days) => new Date(NOW.getTime() + days * DAY);

let mongo;
let fx;

async function expectError(promise, code) {
  await assert.rejects(promise, (error) => {
    assert.ok(error instanceof GraduationPlanError, `expected GraduationPlanError, got ${error}`);
    assert.equal(error.code, code);
    return true;
  });
}

function term(academicYear, season, startDays) {
  return {
    academicYear,
    season,
    termStart: at(startDays),
    termEnd: at(startDays + 80),
    teachingStart: at(startDays + 2),
    teachingEnd: at(startDays + 70),
    advisingDeadline: at(startDays + 10),
    swapDeadline: at(startDays + 10),
  };
}

async function createFixtures() {
  const [current, spring, summer, winterNext, springLater] = await AcademicTerm.create([
    term("2026/2027", "Winter", -10),
    term("2026/2027", "Spring", 90),
    term("2026/2027", "Summer", 180),
    term("2027/2028", "Winter", 270),
    term("2027/2028", "Spring", 360), // not one of the NEXT terms
  ]);

  const course = (code, semester, prerequisites, offeringSeason) => ({
    code,
    name: `${code} name`,
    creditHours: 4,
    courseType: "core",
    major: "CS",
    curriculum: [{ major: "CS", semester }],
    prerequisites,
    offeringSeason,
  });

  const [intro, programming, dataStructures, maths] = await Course.create([
    course("CSEN 101", 1, [], ["Winter", "Spring"]),
    course("CSEN 201", 2, ["CSEN 101"], ["Winter", "Spring"]),
    course("CSEN 301", 3, ["CSEN 201"], ["Winter", "Spring"]),
    course("MATH 201", 2, [], ["Winter"]),
  ]);

  // Electives (4 required). ELEC 006 is Winter only; ELEC 005 needs CSEN 201.
  const elective = (code, offeringSeason = ["Winter", "Spring"], prerequisites = []) => ({
    ...course(code, 9, prerequisites, offeringSeason),
    courseType: "elective",
    major: "both",
    curriculum: [
      { major: "CS", semester: 9 },
      { major: "DMET", semester: 9 },
    ],
  });
  const electives = await Course.create([
    elective("ELEC 001"),
    elective("ELEC 002"),
    elective("ELEC 003"),
    elective("ELEC 004"),
    elective("ELEC 005", ["Winter", "Spring"], ["CSEN 201"]),
    elective("ELEC 006", ["Winter"]),
  ]);

  const staff = (fullName, email, role) => ({ fullName, email, password: "not-used", role, inAdvisingSystem: role === "advisor" });
  const [advisor, otherAdvisor, coordinator] = await User.create([
    staff("Dina Samir", "dina.samir@guc.edu.eg", "advisor"),
    staff("Sara Ahmed", "sara.ahmed@guc.edu.eg", "advisor"),
    staff("Project Coordinator", "coordinator@guc.edu.eg", "coordinator"),
  ]);

  const student = await User.create({
    fullName: "Youssef Samir",
    email: "6412349@student.guc.edu.eg",
    password: "not-used",
    role: "student",
    studentType: "advising",
    studentId: "64-12349",
    major: "CS",
    currentSemester: 4,
    academicStanding: "Good Academic Standing",
    assignedAdvisor: advisor._id,
  });

  const record = (who, c, season, status, grade = status === "passed" ? "B" : undefined) => ({
    student: who._id,
    course: c._id,
    courseCode: c.code,
    academicYear: "2024/2025",
    season,
    status,
    grade,
    gradePoints: grade === "F" ? 5 : grade ? 2.3 : undefined,
    creditHours: c.creditHours,
  });

  // CSEN 101 passed, MATH 201 failed: remaining = CSEN 201, CSEN 301, MATH 201.
  // All 4 electives are already passed, so the main tests need no elective slots.
  await AcademicRecord.create([
    record(student, intro, "Winter", "passed"),
    record(student, maths, "Spring", "failed", "F"),
    ...electives.slice(0, 4).map((c) => record(student, c, "Winter", "passed")),
  ]);

  // Mona: only CSEN 301 left, plus electives: ELEC 001 passed, ELEC 002 in progress,
  // ELEC 003 failed -> 2 elective slots remain
  const mona = await User.create({
    fullName: "Mona Adel",
    email: "6412351@student.guc.edu.eg",
    password: "not-used",
    role: "student",
    studentType: "advising",
    studentId: "64-12351",
    major: "CS",
    currentSemester: 4,
    academicStanding: "Good Academic Standing",
    assignedAdvisor: advisor._id,
  });
  await AcademicRecord.create([
    record(mona, intro, "Winter", "passed"),
    record(mona, programming, "Winter", "passed"),
    record(mona, maths, "Winter", "passed"),
    record(mona, electives[0], "Winter", "passed"),
    record(mona, electives[1], "Spring", "inProgress"),
    record(mona, electives[2], "Winter", "failed", "F"),
  ]);

  return { terms: { current, spring, summer, winterNext, springLater }, courses: { intro, programming, dataStructures, maths }, advisor, otherAdvisor, coordinator, student, mona };
}

// A full, valid plan: CSEN 201 in Spring, CSEN 301 in Winter (after Spring), MATH 201 in Winter
const fullPlan = () => [
  { courseCode: "CSEN 201", termId: String(fx.terms.spring._id) },
  { courseCode: "CSEN 301", termId: String(fx.terms.winterNext._id) },
  { courseCode: "MATH 201", termId: String(fx.terms.winterNext._id) },
];

async function submittedPlan() {
  const plan = await createGraduationPlan(fx.advisor, { studentId: String(fx.student._id), assignments: fullPlan() }, NOW);
  return submitGraduationPlan(fx.advisor, plan.id, NOW);
}

test("Req 103: credit-hour limit per plan term (Req 59 allowance, Summer cap, approved extra hours)", () => {
  const winter = { season: "Winter" };
  const summer = { season: "Summer" };

  // Standard allowance for the current semester
  assert.equal(creditLimitFor({ currentSemester: 4 }, winter), 34);
  assert.equal(creditLimitFor({ currentSemester: 5 }, winter), 30);
  assert.equal(creditLimitFor({ currentSemester: 7 }, winter), 28);
  assert.equal(creditLimitFor({ currentSemester: 8 }, winter), 24);

  // Probation: 25% fewer hours, rounded up
  assert.equal(creditLimitFor({ currentSemester: 8, gpa: 3.8 }, winter), 18);

  // Summer is capped at 10
  assert.equal(creditLimitFor({ currentSemester: 5 }, summer), 10);
  assert.equal(creditLimitFor({ currentSemester: 8, gpa: 3.8 }, summer), 10);

  // Approved extra hours raise the limit, never above 34
  assert.equal(creditLimitFor({ currentSemester: 8 }, winter, 3), 27);
  assert.equal(creditLimitFor({ currentSemester: 3 }, winter, 6), 34);
});

describe("Graduation plans (Reqs 103-107, 110-114)", { concurrency: false }, () => {
  before(async () => {
    mongo = await MongoMemoryServer.create();
    await mongoose.connect(mongo.getUri());
  });

  after(async () => {
    await mongoose.disconnect();
    await mongo?.stop();
  });

  beforeEach(async () => {
    await mongoose.connection.db.dropDatabase();
    await GraduationPlan.createIndexes();
    fx = await createFixtures();
  });

  test("Req 103: plan terms are the next Winter, Spring and Summer terms in date order", async () => {
    const terms = await findPlanTerms(NOW);
    assert.deepEqual(
      terms.map((t) => `${t.season} ${t.academicYear}`),
      ["Spring 2026/2027", "Summer 2026/2027", "Winter 2027/2028"]
    );
  });

  test("Req 103: the editor lists remaining courses and flags failed ones", async () => {
    const context = await getPlanEditorContext(fx.advisor, String(fx.student._id), NOW);

    assert.deepEqual(context.remaining.map((c) => c.code).sort(), ["CSEN 201", "CSEN 301", "MATH 201"]);
    assert.equal(context.remaining.find((c) => c.code === "MATH 201").failed, true);
    assert.equal(context.canCreate, true);
  });

  test("Req 103: only the student's assigned advisor can create a plan, and only one plan per student", async () => {
    await expectError(
      createGraduationPlan(fx.otherAdvisor, { studentId: String(fx.student._id), assignments: [] }, NOW),
      "NOT_ASSIGNED_ADVISOR"
    );

    await createGraduationPlan(fx.advisor, { studentId: String(fx.student._id), assignments: [] }, NOW);
    await expectError(
      createGraduationPlan(fx.advisor, { studentId: String(fx.student._id), assignments: [] }, NOW),
      "PLAN_EXISTS"
    );
  });

  test("Req 103: offering season and prerequisite order are checked", async () => {
    const plan = await createGraduationPlan(
      fx.advisor,
      {
        studentId: String(fx.student._id),
        assignments: [
          { courseCode: "MATH 201", termId: String(fx.terms.spring._id) }, // MATH 201 is Winter only
          { courseCode: "CSEN 201", termId: String(fx.terms.winterNext._id) },
          { courseCode: "CSEN 301", termId: String(fx.terms.spring._id) }, // before its prerequisite
        ],
      },
      NOW
    );

    const types = plan.validation.issues.map((issue) => `${issue.type}:${issue.courseCode}`).sort();
    assert.deepEqual(types, ["prerequisite:CSEN 301", "season:MATH 201"]);
    assert.equal(plan.validation.readyToSubmit, false);
  });

  test("Req 103: a term above the student's credit-hour limit blocks submission", async () => {
    // Semester 8 -> 24 hours per term; make every course 13 hours
    await User.updateOne({ _id: fx.student._id }, { $set: { currentSemester: 8 } });
    await Course.updateMany({}, { $set: { creditHours: 13 } });

    const context = await getPlanEditorContext(fx.advisor, String(fx.student._id), NOW);
    assert.deepEqual(context.planTerms.map((t) => t.creditLimit), [24, 10, 24]);

    // Winter 2027/2028 gets CSEN 301 + MATH 201 = 26 hours > 24
    const plan = await createGraduationPlan(fx.advisor, { studentId: String(fx.student._id), assignments: fullPlan() }, NOW);
    const issue = plan.validation.issues.find((i) => i.type === "creditHours");

    assert.ok(issue, "expected a credit-hours issue");
    assert.equal(issue.termId, String(fx.terms.winterNext._id));
    assert.equal(plan.validation.readyToSubmit, false);
    await expectError(submitGraduationPlan(fx.advisor, plan.id, NOW), "PLAN_NOT_READY");
  });

  test("Req 103: approved extra hours linked to a term raise its limit; cancelled ones do not", async () => {
    await User.updateOne({ _id: fx.student._id }, { $set: { currentSemester: 8 } });
    await Course.updateMany({}, { $set: { creditHours: 13 } });

    const extraHours = (hours, settlementStatus) => ({
      student: fx.student._id,
      advisor: fx.advisor._id,
      items: [{ courseCode: "MATH 201", hours, repeated: true, pricePerHour: 1000, subtotal: hours * 1000 }],
      requestedHours: hours,
      totalCost: hours * 1000,
      decision: "approved",
      settlementStatus,
      term: fx.terms.winterNext._id,
    });

    // A cancelled request does not count
    await ExtraHoursRequest.create(extraHours(3, "cancelled"));
    let plan = await createGraduationPlan(fx.advisor, { studentId: String(fx.student._id), assignments: fullPlan() }, NOW);
    assert.equal(plan.validation.readyToSubmit, false);

    // An approved, paid request linked to Winter 2027/2028: limit 24 + 3 = 27 >= 26
    await ExtraHoursRequest.create(extraHours(3, "paid"));
    plan = await updateGraduationPlan(fx.advisor, plan.id, { assignments: fullPlan() }, NOW);

    assert.equal(plan.validation.issues.length, 0);
    assert.equal(plan.validation.readyToSubmit, true);

    const context = await getPlanEditorContext(fx.advisor, String(fx.student._id), NOW);
    const winterTerm = context.planTerms.find((t) => t.id === String(fx.terms.winterNext._id));
    assert.equal(winterTerm.creditLimit, 27);
    assert.equal(winterTerm.approvedExtraHours, 3);
  });

  test("Req 103: a term that is not one of the next terms is refused", async () => {
    await expectError(
      createGraduationPlan(
        fx.advisor,
        { studentId: String(fx.student._id), assignments: [{ courseCode: "CSEN 201", termId: String(fx.terms.springLater._id) }] },
        NOW
      ),
      "INVALID_TERM"
    );
  });

  test("Req 106: an unfinished draft is saved and stays private to its advisor", async () => {
    const plan = await createGraduationPlan(
      fx.advisor,
      { studentId: String(fx.student._id), assignments: [{ courseCode: "CSEN 201", termId: String(fx.terms.spring._id) }] },
      NOW
    );

    assert.equal(plan.status, "Draft");
    assert.deepEqual(plan.validation.unassigned.sort(), ["CSEN 301", "MATH 201"]);

    await expectError(getGraduationPlanForStaff(fx.otherAdvisor, plan.id, NOW), "PLAN_NOT_FOUND");
    await expectError(getGraduationPlanForStaff(fx.coordinator, plan.id, NOW), "PLAN_NOT_FOUND");
    assert.equal((await listSubmittedPlans()).length, 0);
    await expectError(getMyAcceptedPlan(fx.student), "NO_ACCEPTED_PLAN");

    const otherView = await getPlanEditorContext(fx.otherAdvisor, String(fx.student._id), NOW);
    assert.equal(otherView.plan, null);
    assert.equal(otherView.otherPlan.status, "Draft (private)");
  });

  test("Reqs 104, 105: a draft can be updated and deleted by its advisor only", async () => {
    const plan = await createGraduationPlan(fx.advisor, { studentId: String(fx.student._id), assignments: [] }, NOW);

    await expectError(updateGraduationPlan(fx.otherAdvisor, plan.id, { assignments: fullPlan() }, NOW), "PLAN_NOT_FOUND");

    const updated = await updateGraduationPlan(fx.advisor, plan.id, { assignments: fullPlan() }, NOW);
    assert.equal(updated.validation.readyToSubmit, true);

    await expectError(deleteGraduationPlan(fx.otherAdvisor, plan.id), "PLAN_NOT_FOUND");
    await deleteGraduationPlan(fx.advisor, plan.id);
    assert.equal(await GraduationPlan.countDocuments(), 0);
  });

  test("Req 107: an incomplete plan cannot be submitted; a submitted plan is read-only", async () => {
    const draft = await createGraduationPlan(
      fx.advisor,
      { studentId: String(fx.student._id), assignments: [{ courseCode: "CSEN 201", termId: String(fx.terms.spring._id) }] },
      NOW
    );
    await expectError(submitGraduationPlan(fx.advisor, draft.id, NOW), "PLAN_NOT_READY");

    await updateGraduationPlan(fx.advisor, draft.id, { assignments: fullPlan() }, NOW);
    const submitted = await submitGraduationPlan(fx.advisor, draft.id, NOW);
    assert.equal(submitted.status, "Submitted");
    const coordinatorNotification = await Notification.findOne({
      recipient: fx.coordinator._id,
      type: "graduationPlanSubmitted",
    }).lean();
    assert.ok(coordinatorNotification);

    await expectError(updateGraduationPlan(fx.advisor, draft.id, { assignments: [] }, NOW), "PLAN_NOT_DRAFT");
    await expectError(deleteGraduationPlan(fx.advisor, draft.id), "PLAN_NOT_DRAFT");
  });

  test("Req 110: the advisor sees their plans; the coordinator sees submitted plans only", async () => {
    await submittedPlan();

    const mine = await listMyGraduationPlans(fx.advisor);
    assert.equal(mine.length, 1);
    assert.equal(mine[0].status, "Submitted");
    assert.equal((await listMyGraduationPlans(fx.otherAdvisor)).length, 0);

    const all = await listSubmittedPlans();
    assert.equal(all.length, 1);
    assert.equal(all[0].student.studentId, "64-12349");
    assert.equal(all[0].advisor.email, "dina.samir@guc.edu.eg");
  });

  test("Reqs 111, 112: filter by status, advisor and date; search by student ID or advisor name / email", async () => {
    await submittedPlan();

    assert.equal((await listSubmittedPlans({ status: "Submitted" })).length, 1);
    assert.equal((await listSubmittedPlans({ status: "Accepted" })).length, 0);
    assert.equal((await listSubmittedPlans({ advisorId: String(fx.advisor._id) })).length, 1);
    assert.equal((await listSubmittedPlans({ advisorId: String(fx.otherAdvisor._id) })).length, 0);

    const today = NOW.toLocaleDateString("en-CA", { timeZone: "Africa/Cairo" });
    assert.equal((await listSubmittedPlans({ from: today, to: today })).length, 1);
    assert.equal((await listSubmittedPlans({ from: "2020-01-01", to: "2020-01-02" })).length, 0);

    assert.equal((await listSubmittedPlans({ q: "64-12349" })).length, 1);
    assert.equal((await listSubmittedPlans({ q: "dina" })).length, 1);
    assert.equal((await listSubmittedPlans({ q: "dina.samir@guc" })).length, 1);
    assert.equal((await listSubmittedPlans({ q: "sara" })).length, 0);
  });

  test("Req 113: a response note is required", async () => {
    const plan = await submittedPlan();
    await expectError(decideGraduationPlan(fx.coordinator, plan.id, { decision: "accept", note: "  " }, NOW), "NOTE_REQUIRED");
  });

  test("Req 113: rejection returns the plan to its advisor as a private draft that can be resubmitted", async () => {
    const plan = await submittedPlan();

    const rejected = await decideGraduationPlan(fx.coordinator, plan.id, { decision: "reject", note: "Move CSEN 301 earlier." }, NOW);
    assert.equal(rejected.status, "Draft");
    assert.equal(rejected.decision, "Rejected");
    assert.equal(rejected.responseNote, "Move CSEN 301 earlier.");
    const notification = await Notification.findOne({ recipient: fx.student._id }).lean();
    assert.equal(notification.type, "graduationPlanRejected");
    assert.match(notification.message, /Move CSEN 301 earlier/);

    // Private again
    assert.equal((await listSubmittedPlans()).length, 0);
    await expectError(getGraduationPlanForStaff(fx.coordinator, plan.id, NOW), "PLAN_NOT_FOUND");

    // The advisor can correct and resubmit it
    await updateGraduationPlan(fx.advisor, plan.id, { assignments: fullPlan() }, NOW);
    const again = await submitGraduationPlan(fx.advisor, plan.id, NOW);
    assert.equal(again.status, "Submitted");
    assert.deepEqual(again.history.map((h) => h.action), ["Created", "Submitted", "Rejected", "Updated", "Submitted"]);
  });

  test("Reqs 113, 114: after acceptance the student sees the plan", async () => {
    const plan = await submittedPlan();
    await expectError(getMyAcceptedPlan(fx.student), "NO_ACCEPTED_PLAN");

    const accepted = await decideGraduationPlan(fx.coordinator, plan.id, { decision: "accept", note: "Looks good." }, NOW);
    assert.equal(accepted.status, "Accepted");
    const notification = await Notification.findOne({ recipient: fx.student._id }).lean();
    assert.equal(notification.type, "graduationPlanAccepted");

    await expectError(decideGraduationPlan(fx.coordinator, plan.id, { decision: "reject", note: "Too late" }, NOW), "PLAN_NOT_SUBMITTED");

    const mine = await getMyAcceptedPlan(fx.student);
    assert.equal(mine.status, "Accepted");
    assert.deepEqual(mine.terms.map((t) => t.label), ["Spring 2026/2027", "Winter 2027/2028"]);
    assert.equal(mine.history, undefined);
  });

  /* ---------------- Electives (Req 103: every remaining course includes elective slots) ---------------- */

  const monaPlan = (assignments) =>
    createGraduationPlan(fx.advisor, { studentId: String(fx.mona._id), assignments }, NOW);
  const place = (courseCode, termKey) => ({ courseCode, termId: String(fx.terms[termKey]._id) });

  test("Req 103: the editor shows the remaining elective slots and the electives that can fill them", async () => {
    const context = await getPlanEditorContext(fx.advisor, String(fx.mona._id), NOW);

    assert.deepEqual(context.remaining.map((c) => c.code), ["CSEN 301"]);
    assert.equal(context.electives.required, 4);
    assert.equal(context.electives.completedCount, 1);
    assert.equal(context.electives.currentCount, 1);
    assert.equal(context.electives.remainingCount, 2);
    // Passed and in-progress electives are not offered again; a failed one may be retaken
    assert.deepEqual(context.electives.options.map((c) => c.code), ["ELEC 003", "ELEC 004", "ELEC 005", "ELEC 006"]);
    assert.equal(context.electives.options.find((c) => c.code === "ELEC 003").failedBefore, true);
  });

  test("Reqs 103, 107: a plan cannot be submitted until every elective slot is placed", async () => {
    const plan = await monaPlan([place("CSEN 301", "spring"), place("ELEC 004", "spring")]);

    assert.deepEqual(plan.validation.unassigned, []);
    assert.equal(plan.validation.electivesRemaining, 2);
    assert.equal(plan.validation.electivesUnplaced, 1);
    assert.equal(plan.validation.readyToSubmit, false);
    await expectError(submitGraduationPlan(fx.advisor, plan.id, NOW), "PLAN_NOT_READY");

    const full = await updateGraduationPlan(
      fx.advisor,
      plan.id,
      { assignments: [place("CSEN 301", "spring"), place("ELEC 004", "spring"), place("ELEC 003", "winterNext")] },
      NOW
    );
    assert.equal(full.validation.readyToSubmit, true);

    const submitted = await submitGraduationPlan(fx.advisor, plan.id, NOW);
    assert.equal(submitted.status, "Submitted");
    const winter = submitted.terms.find((t) => t.label === "Winter 2027/2028");
    assert.deepEqual(winter.courses.map((c) => [c.code, c.elective]), [["ELEC 003", true]]);
    const spring = submitted.terms.find((t) => t.label === "Spring 2026/2027");
    assert.equal(spring.courses.find((c) => c.code === "CSEN 301").elective, false);
  });

  test("Req 103: no more electives than remain, and never one already passed or in progress", async () => {
    await expectError(
      monaPlan([place("ELEC 003", "spring"), place("ELEC 004", "spring"), place("ELEC 005", "winterNext")]),
      "TOO_MANY_ELECTIVES"
    );
    await expectError(monaPlan([place("ELEC 001", "spring")]), "NOT_A_REMAINING_COURSE");
    await expectError(monaPlan([place("ELEC 002", "spring")]), "NOT_A_REMAINING_COURSE");
  });

  test("Req 103: electives follow offering seasons and count toward the term's credit limit", async () => {
    // ELEC 006 is Winter only
    const wrongSeason = await monaPlan([place("CSEN 301", "spring"), place("ELEC 004", "spring"), place("ELEC 006", "spring")]);
    assert.deepEqual(
      wrongSeason.validation.issues.map((issue) => `${issue.type}:${issue.courseCode}`),
      ["season:ELEC 006"]
    );
    await deleteGraduationPlan(fx.advisor, wrongSeason.id);

    // Summer is capped at 10 hours: CSEN 301 + two 4-hour electives = 12
    const tooHeavy = await monaPlan([place("CSEN 301", "summer"), place("ELEC 004", "summer"), place("ELEC 005", "summer")]);
    const issue = tooHeavy.validation.issues.find((i) => i.type === "creditHours");
    assert.ok(issue, "expected a credit-hours issue");
    assert.equal(issue.termId, String(fx.terms.summer._id));
    assert.equal(tooHeavy.validation.terms.find((t) => t.season === "Summer").creditHours, 12);
  });
});
