import { after, before, beforeEach, describe, test } from "node:test";
import assert from "node:assert/strict";
import mongoose from "mongoose";
import { MongoMemoryServer } from "mongodb-memory-server";

import Course from "../models/Course.js";
import ExtraHoursFinancialRecord from "../models/ExtraHoursFinancialRecord.js";
import ExtraHoursRequest from "../models/ExtraHoursRequest.js";
import StudentSchedule from "../models/StudentSchedule.js";
import WalletTransaction from "../models/WalletTransaction.js";
import { evaluateActivation } from "../services/extraHoursActivationService.js";

const studentId = "student-1";
const otherStudentId = "student-2";
const termId = "term-1";
const otherTermId = "term-2";
const scheduleId = "schedule-1";
const requestId = "request-1";
const paidRequestId = "request-paid";

function course(id, code, creditHours) {
  return { _id: id, code, creditHours };
}

function makeSchedule(overrides = {}) {
  return {
    _id: scheduleId,
    student: studentId,
    term: termId,
    studentType: "advising",
    status: "Draft",
    courses: [],
    ...overrides,
  };
}

function makeRequest(overrides = {}) {
  return {
    _id: requestId,
    student: studentId,
    schedule: scheduleId,
    term: termId,
    requestedHours: 2,
    settlementStatus: "choiceConfirmed",
    items: [{ courseCode: "CSEN 701", hours: 2 }],
    eligibility: {
      probation: false,
      graduatingWithinOneYear: false,
      standardAllowance: 30,
      maxExtraHours: 3,
    },
    ...overrides,
  };
}

function evaluate(overrides = {}) {
  const { request, schedule, courses, otherRequests, ...requestOverrides } = overrides;
  return evaluateActivation({
    request: request ?? makeRequest(requestOverrides),
    schedule: schedule === undefined ? makeSchedule() : schedule,
    courses: courses ?? [course("course-701", "CSEN 701", 6)],
    otherRequests: otherRequests ?? [],
  });
}

test("standard allowance plus this request's extra hours is the allowed total", () => {
  const result = evaluate({
    requestedHours: 2,
    schedule: makeSchedule({ courses: [course("course-501", "CSEN 501", 28)] }),
    courses: [
      course("course-501", "CSEN 501", 4),
      course("course-701", "CSEN 701", 2),
    ],
    items: [{ courseCode: "CSEN 701", hours: 2 }],
  });

  assert.equal(result.eligible, true);
  assert.equal(result.standardAllowance, 30);
  assert.equal(result.priorExtraHours, 0);
  assert.equal(result.extraHours, 2);
  assert.equal(result.allowedHours, 32);
  assert.equal(result.selectedHours, 28);
  assert.equal(result.additionHours, 2);
  assert.equal(result.projectedHours, 30);
  assert.equal(result.missingCourses.length, 1);
  assert.equal(result.missingCourses[0].creditHours, 2);
});

test("a partial extra-hour allowance does not shrink a full course", () => {
  const result = evaluate({
    requestedHours: 2,
    schedule: makeSchedule({ courses: [course("course-501", "CSEN 501", 28)] }),
    courses: [course("course-501", "CSEN 501", 4), course("course-701", "CSEN 701", 6)],
  });

  assert.equal(result.eligible, false);
  assert.equal(result.code, "ALLOWANCE_EXCEEDED");
  assert.equal(result.allowedHours, 32);
  assert.equal(result.selectedHours, 28);
  assert.equal(result.additionHours, 6);
  assert.equal(result.projectedHours, 34);
  assert.equal(result.missingCourses[0].courseCode, "CSEN 701");
  assert.equal(result.missingCourses[0].creditHours, 6);
});

test("the same full course fits when the extra allowance covers its credit hours", () => {
  const result = evaluate({
    requestedHours: 4,
    eligibility: {
      probation: false,
      graduatingWithinOneYear: true,
      standardAllowance: 30,
      maxExtraHours: 4,
    },
    schedule: makeSchedule({ courses: [course("course-501", "CSEN 501", 28)] }),
    courses: [course("course-501", "CSEN 501", 4), course("course-701", "CSEN 701", 6)],
    items: [{ courseCode: "CSEN 701", hours: 4 }],
  });

  assert.equal(result.eligible, true);
  assert.equal(result.extraCap, 4);
  assert.equal(result.allowedHours, 34);
  assert.equal(result.additionHours, 6);
  assert.equal(result.projectedHours, 34);
});

test("a non-graduating student can reach standard allowance plus three hours", () => {
  const atLimit = evaluate({
    requestedHours: 4,
    eligibility: {
      probation: false,
      graduatingWithinOneYear: false,
      standardAllowance: 34,
      maxExtraHours: 3,
    },
    schedule: makeSchedule({ courses: [course("course-base", "CSEN 501", 33)] }),
    courses: [course("course-base", "CSEN 501", 33), course("course-701", "CSEN 701", 4)],
    items: [{ courseCode: "CSEN 701", hours: 4 }],
  });
  const overLimit = evaluate({
    requestedHours: 5,
    eligibility: {
      probation: false,
      graduatingWithinOneYear: false,
      standardAllowance: 34,
      maxExtraHours: 3,
    },
    schedule: makeSchedule({ courses: [course("course-base", "CSEN 501", 33)] }),
    courses: [course("course-base", "CSEN 501", 33), course("course-701", "CSEN 701", 5)],
    items: [{ courseCode: "CSEN 701", hours: 5 }],
  });

  assert.equal(atLimit.eligible, true);
  assert.equal(atLimit.remainingRequestableHours, 4);
  assert.equal(atLimit.allowedHours, 37);
  assert.equal(atLimit.projectedHours, 37);
  assert.equal(overLimit.code, "EXTRA_ALLOWANCE_EXCEEDED");
  assert.equal(overLimit.extraCap, 3);
});

test("a student graduating within one year remains capped at 34 total hours", () => {
  const result = evaluate({
    requestedHours: 4,
    eligibility: {
      probation: false,
      graduatingWithinOneYear: true,
      standardAllowance: 30,
      maxExtraHours: 4,
    },
    schedule: makeSchedule({ courses: [course("course-base", "CSEN 501", 30)] }),
    courses: [course("course-base", "CSEN 501", 30), course("course-701", "CSEN 701", 5)],
    items: [{ courseCode: "CSEN 701", hours: 4 }],
  });

  assert.equal(result.eligible, false);
  assert.equal(result.code, "ALLOWANCE_EXCEEDED");
  assert.equal(result.allowedHours, 34);
  assert.equal(result.projectedHours, 35);
});

test("a course already on the schedule is not added again", () => {
  const result = evaluate({
    schedule: makeSchedule({
      courses: [course("course-501", "CSEN 501", 24), course("course-701", "CSEN 701", 6)],
    }),
    courses: [course("course-501", "CSEN 501", 4), course("course-701", "CSEN 701", 6)],
  });

  assert.equal(result.eligible, true);
  assert.equal(result.selectedHours, 30);
  assert.equal(result.additionHours, 0);
  assert.equal(result.projectedHours, 30);
  assert.deepEqual(result.alreadyPresent, [
    { courseId: "course-701", courseCode: "CSEN 701", creditHours: 6 },
  ]);
  assert.deepEqual(result.missingCourses, []);
});

test("a missing approved course is classified for addition when it fits", () => {
  const result = evaluate({
    requestedHours: 3,
    schedule: makeSchedule({ courses: [course("course-501", "CSEN 501", 30)] }),
    courses: [course("course-501", "CSEN 501", 6), course("course-701", "CSEN 701", 3)],
    items: [{ courseCode: "CSEN 701", hours: 3 }],
  });

  assert.equal(result.eligible, true);
  assert.equal(result.selectedHours, 30);
  assert.equal(result.additionHours, 3);
  assert.equal(result.projectedHours, 33);
  assert.equal(result.missingCourses[0].courseId, "course-701");
  assert.deepEqual(result.alreadyPresent, []);
});

test("a repeated schedule course and a repeated request item count once", () => {
  const result = evaluate({
    requestedHours: 2,
    schedule: makeSchedule({
      courses: [course("course-701", "CSEN 701", 6), course("course-701", "CSEN 701", 6)],
    }),
    courses: [course("course-701", "CSEN 701", 6)],
    items: [
      { courseCode: "CSEN 701", hours: 2 },
      { courseCode: "CSEN 701", hours: 2 },
    ],
  });

  assert.equal(result.eligible, true);
  assert.equal(result.selectedHours, 6);
  assert.equal(result.additionHours, 0);
  assert.equal(result.alreadyPresent.length, 1);
  assert.equal(result.missingCourses.length, 0);
});

test("an unknown course code is rejected", () => {
  const result = evaluate({
    courses: [],
  });

  assert.equal(result.eligible, false);
  assert.equal(result.code, "COURSE_NOT_FOUND");
});

test("no schedule, another student, the wrong term, and a stale schedule link are rejected", () => {
  const missing = evaluate({ schedule: null });
  const unlinked = evaluate({
    request: makeRequest({ schedule: undefined, term: undefined }),
  });
  const wrongOwner = evaluate({
    schedule: makeSchedule({ student: otherStudentId }),
  });
  const wrongTerm = evaluate({
    request: makeRequest({ term: otherTermId }),
  });
  const wrongSchedule = evaluate({
    request: makeRequest({ schedule: "schedule-9" }),
  });

  assert.equal(missing.code, "NO_SCHEDULE");
  assert.equal(unlinked.code, "NOT_LINKED");
  assert.equal(wrongOwner.code, "WRONG_OWNER");
  assert.equal(wrongTerm.code, "TERM_MISMATCH");
  assert.equal(wrongSchedule.code, "SCHEDULE_MISMATCH");
});

test("a processed or non-editable schedule is rejected, and a reopened draft is accepted", () => {
  const processed = evaluate({ schedule: makeSchedule({ status: "Processed" }) });
  const ready = evaluate({ schedule: makeSchedule({ status: "Ready for Student Review" }) });
  const reopened = evaluate({
    schedule: makeSchedule({
      status: "Reopened",
      courses: [course("course-701", "CSEN 701", 6)],
    }),
  });

  assert.equal(processed.code, "SCHEDULE_PROCESSED");
  assert.equal(ready.code, "SCHEDULE_NOT_EDITABLE");
  assert.equal(reopened.eligible, true);
  assert.equal(reopened.additionHours, 0);
});

test("paid requests for the same schedule count once and this request is not counted twice", () => {
  const paid = {
    _id: paidRequestId,
    schedule: scheduleId,
    settlementStatus: "paid",
    requestedHours: 2,
  };
  const unpaid = {
    _id: "request-unpaid",
    schedule: scheduleId,
    settlementStatus: "choiceConfirmed",
    requestedHours: 3,
  };
  const otherSchedule = {
    _id: "request-other-schedule",
    schedule: "schedule-9",
    settlementStatus: "paid",
    requestedHours: 3,
  };
  const result = evaluate({
    requestedHours: 1,
    schedule: makeSchedule({ courses: [course("course-501", "CSEN 501", 30)] }),
    courses: [course("course-501", "CSEN 501", 6), course("course-701", "CSEN 701", 3)],
    items: [{ courseCode: "CSEN 701", hours: 1 }],
    otherRequests: [paid, paid, unpaid, otherSchedule, makeRequest({ requestedHours: 1 })],
  });

  assert.equal(result.eligible, true);
  assert.equal(result.priorExtraHours, 2);
  assert.equal(result.extraHours, 1);
  assert.equal(result.allowedHours, 33);
  assert.equal(result.projectedHours, 33);
});

test("a second paid request cannot push a non-graduating student past 3 extra hours", () => {
  const result = evaluate({
    requestedHours: 1,
    otherRequests: [
      {
        _id: paidRequestId,
        schedule: scheduleId,
        settlementStatus: "paid",
        requestedHours: 3,
      },
    ],
  });

  assert.equal(result.code, "EXTRA_ALLOWANCE_EXCEEDED");
  assert.equal(result.priorExtraHours, 3);
  assert.equal(result.extraHours, 1);
  assert.equal(result.extraCap, 3);
});

test("a confirmed deferred activation counts once, and a saved choice does not", () => {
  const deferred = {
    _id: "request-deferred",
    decision: "approved",
    settlementOption: "nextInstallment",
    settlementStatus: "deferredToNextInstallment",
    schedule: scheduleId,
    term: termId,
    requestedHours: 5,
    activation: {
      schedule: scheduleId,
      extraHoursApplied: 1,
      appliedAt: new Date("2026-11-01T00:00:00.000Z"),
    },
  };
  const savedChoice = {
    _id: "request-choice",
    decision: "approved",
    settlementOption: "nextInstallment",
    settlementStatus: "choiceConfirmed",
    schedule: scheduleId,
    term: termId,
    requestedHours: 2,
    activation: {
      schedule: scheduleId,
      extraHoursApplied: 2,
      appliedAt: new Date("2026-11-01T00:00:00.000Z"),
    },
  };
  const otherTerm = {
    ...deferred,
    _id: "request-other-term",
    term: otherTermId,
  };
  const notActivated = {
    ...deferred,
    _id: "request-not-activated",
    activation: undefined,
  };
  const paid = {
    _id: paidRequestId,
    schedule: scheduleId,
    settlementStatus: "paid",
    requestedHours: 1,
  };

  const result = evaluate({
    requestedHours: 1,
    otherRequests: [deferred, deferred, savedChoice, otherTerm, notActivated, paid, paid],
  });

  assert.equal(result.priorExtraHours, 2);
  assert.equal(result.extraHours, 1);
  assert.equal(result.allowedHours, 33);
});

test("a probation request and a request with no allowance snapshot are rejected", () => {
  const probation = evaluate({
    eligibility: {
      probation: true,
      graduatingWithinOneYear: false,
      standardAllowance: 30,
      maxExtraHours: 3,
    },
  });
  const missing = evaluate({ eligibility: { probation: false } });

  assert.equal(probation.code, "PROBATION_STUDENT");
  assert.equal(missing.code, "MISSING_ALLOWANCE");
});

describe("stored documents", { concurrency: false }, () => {
let memoryServer;

before(async () => {
  memoryServer = await MongoMemoryServer.create();
  await mongoose.connect(memoryServer.getUri());
});

after(async () => {
  await mongoose.disconnect();
  await memoryServer.stop();
});

beforeEach(async () => {
  for (const collection of Object.values(mongoose.connection.collections)) {
    await collection.deleteMany({});
  }
});

async function snapshot() {
  const [requests, schedules, courses, transactions, records] = await Promise.all([
    ExtraHoursRequest.find().lean(),
    StudentSchedule.find().lean(),
    Course.find().lean(),
    WalletTransaction.find().lean(),
    ExtraHoursFinancialRecord.find().lean(),
  ]);
  return { requests, schedules, courses, transactions, records };
}

test("evaluation does not write requests, schedules, courses, or financial records", async () => {
  const term = new mongoose.Types.ObjectId();
  const student = new mongoose.Types.ObjectId();
  const advisor = new mongoose.Types.ObjectId();
  const placed = await Course.create({
    code: "CSEN 501",
    name: "Databases",
    creditHours: 28,
  });
  const algorithms = await Course.create({
    code: "CSEN 701",
    name: "Advanced Algorithms",
    creditHours: 6,
  });
  const schedule = await StudentSchedule.create({
    student,
    term,
    studentType: "advising",
    status: "Draft",
    courses: [placed._id],
    slots: [],
  });
  const request = await ExtraHoursRequest.create({
    student,
    advisor,
    items: [
      {
        courseCode: "CSEN 701",
        courseName: "Advanced Algorithms",
        hours: 2,
        repeated: false,
        pricePerHour: 800,
        subtotal: 1600,
      },
    ],
    requestedHours: 2,
    totalCost: 1600,
    decision: "approved",
    settlementOption: "payNow",
    settlementStatus: "choiceConfirmed",
    term,
    schedule: schedule._id,
    eligibility: {
      probation: false,
      graduatingWithinOneYear: false,
      standardAllowance: 30,
      maxExtraHours: 3,
    },
  });
  const before = await snapshot();

  const result = evaluateActivation({
    request,
    schedule,
    courses: [placed, algorithms],
  });

  assert.equal(result.eligible, false);
  assert.equal(result.code, "ALLOWANCE_EXCEEDED");
  assert.equal(result.additionHours, 6);
  const after = await snapshot();
  assert.deepEqual(after, before);
  assert.equal(after.transactions.length, 0);
  assert.equal(after.records.length, 0);
  assert.equal(after.schedules[0].courses.length, 1);
  assert.equal(after.schedules[0].status, "Draft");
});

test("an existing request stays valid without a term, schedule, or activation record", async () => {
  const created = await ExtraHoursRequest.create({
    student: new mongoose.Types.ObjectId(),
    advisor: new mongoose.Types.ObjectId(),
    items: [
      {
        courseCode: "CSEN 501",
        hours: 2,
        repeated: false,
        pricePerHour: 800,
        subtotal: 1600,
      },
    ],
    requestedHours: 2,
    totalCost: 1600,
  });

  const stored = await ExtraHoursRequest.findById(created._id).lean();
  assert.equal(stored.decision, "pending");
  assert.equal(stored.settlementStatus, "notAvailable");
  assert.equal(Object.hasOwn(stored, "term"), false);
  assert.equal(Object.hasOwn(stored, "schedule"), false);
  assert.equal(Object.hasOwn(stored, "activation"), false);
});
});
