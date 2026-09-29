import { test } from "node:test";
import assert from "node:assert/strict";

import {
  NORMAL_STUDENT_STATUSES,
  ADVISING_STUDENT_STATUSES,
} from "../models/StudentSchedule.js";
import {
  canAccessStudent,
  isScheduleVisibleTo,
  STUDENT_VISIBLE_STATUSES,
} from "../utils/scheduleVisibility.js";

const normalStudent = { _id: "n1", role: "student", studentType: "normal" };
const otherNormalStudent = { _id: "n2", role: "student", studentType: "normal" };
const advisingStudent = { _id: "a1", role: "student", studentType: "advising" };
const otherAdvisingStudent = { _id: "a2", role: "student", studentType: "advising" };

const advisor = { _id: "s1", role: "advisor", inAdvisingSystem: true };
const removedAdvisor = { _id: "s2", role: "advisor", inAdvisingSystem: false };
const coordinator = { _id: "s3", role: "coordinator" };
const administrator = { _id: "s4", role: "administrator" };
const staff = [advisor, coordinator, administrator];

const normalSchedule = (status) => ({ studentType: "normal", template: "t1", status });
const advisingSchedule = (status) => ({ studentType: "advising", status });

test("students may only access their own schedule", () => {
  assert.equal(canAccessStudent(normalStudent, normalStudent), true);
  assert.equal(canAccessStudent(advisingStudent, advisingStudent), true);
  assert.equal(canAccessStudent(normalStudent, otherNormalStudent), false);
  assert.equal(canAccessStudent(advisingStudent, otherAdvisingStudent), false);
  assert.equal(canAccessStudent(advisingStudent, normalStudent), false);
});

test("every staff role may access advising students", () => {
  for (const viewer of staff) {
    assert.equal(canAccessStudent(viewer, advisingStudent), true, viewer.role);
  }
});

test("advisors may not access normal students", () => {
  assert.equal(canAccessStudent(advisor, normalStudent), false);
});

test("coordinators and administrators may access normal students", () => {
  assert.equal(canAccessStudent(coordinator, normalStudent), true);
  assert.equal(canAccessStudent(administrator, normalStudent), true);
});

test("advisors removed from the advising system have no access", () => {
  assert.equal(canAccessStudent(removedAdvisor, advisingStudent), false);
});

test("unknown roles and missing users have no access", () => {
  assert.equal(canAccessStudent({ _id: "x", role: "guest" }, advisingStudent), false);
  assert.equal(canAccessStudent(undefined, advisingStudent), false);
  assert.equal(canAccessStudent(coordinator, null), false);
  assert.equal(canAccessStudent(coordinator, { ...coordinator }), false);
});

test("normal students see every normal status of a template-based schedule", () => {
  for (const status of NORMAL_STUDENT_STATUSES) {
    assert.equal(isScheduleVisibleTo(normalStudent, normalSchedule(status)), true, status);
  }
});

test("normal schedules without a standard template are not shown to the student", () => {
  assert.equal(
    isScheduleVisibleTo(normalStudent, { studentType: "normal", status: "Schedule Assigned" }),
    false
  );
});

test("advising students see their schedule from Ready for Student Review through Processed", () => {
  const visible = ADVISING_STUDENT_STATUSES.filter((status) =>
    isScheduleVisibleTo(advisingStudent, advisingSchedule(status))
  );

  assert.deepEqual(visible, [
    "Ready for Student Review",
    "Change Request Pending",
    "Pending Approval",
    "Awaiting Payment Choice",
    "Deferred to Next Installment",
    "Ready to Process",
    "Processed",
  ]);
  assert.deepEqual(STUDENT_VISIBLE_STATUSES.advising, visible);
});

test("advising students never see Not Started, Draft or Reopened", () => {
  const hidden = ADVISING_STUDENT_STATUSES.filter(
    (status) => !isScheduleVisibleTo(advisingStudent, advisingSchedule(status))
  );

  assert.deepEqual(hidden, ["Not Started", "Draft", "Reopened"]);
});

test("staff see every advising draft, review-ready or processed state but not Not Started", () => {
  for (const viewer of staff) {
    for (const status of ADVISING_STUDENT_STATUSES) {
      assert.equal(
        isScheduleVisibleTo(viewer, advisingSchedule(status)),
        status !== "Not Started",
        `${viewer.role} / ${status}`
      );
    }
  }
});

test("advisors never see normal-student schedules", () => {
  for (const status of NORMAL_STUDENT_STATUSES) {
    assert.equal(isScheduleVisibleTo(advisor, normalSchedule(status)), false, status);
  }
});

test("coordinators and administrators see every normal status of a template-based schedule", () => {
  for (const viewer of [coordinator, administrator]) {
    for (const status of NORMAL_STUDENT_STATUSES) {
      assert.equal(isScheduleVisibleTo(viewer, normalSchedule(status)), true, `${viewer.role} / ${status}`);
    }

    assert.equal(
      isScheduleVisibleTo(viewer, { studentType: "normal", status: "Schedule Assigned" }),
      false,
      `${viewer.role} / no template`
    );
  }
});
