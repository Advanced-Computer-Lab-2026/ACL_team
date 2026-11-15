/*
 * Reads the connected database and compares it with the fixture modules.
 * It does not insert, update, or delete documents.
 */

import mongoose from "mongoose";

import AcademicRecord from "../../models/AcademicRecord.js";
import AcademicTerm from "../../models/AcademicTerm.js";
import Course from "../../models/Course.js";
import CourseOffering from "../../models/CourseOffering.js";
import ExitExamRequest from "../../models/ExitExamRequest.js";
import ExtraHoursFinancialRecord from "../../models/ExtraHoursFinancialRecord.js";
import ExtraHoursRequest from "../../models/ExtraHoursRequest.js";
import GraduationPlan from "../../models/GraduationPlan.js";
import MandatoryRemovalRequest from "../../models/MandatoryRemovalRequest.js";
import Notification from "../../models/Notification.js";
import ScheduleTemplate from "../../models/ScheduleTemplate.js";
import SchedulingPreference from "../../models/SchedulingPreference.js";
import Slot from "../../models/Slot.js";
import SlotChangeRequest from "../../models/SlotChangeRequest.js";
import StudentSchedule from "../../models/StudentSchedule.js";
import SwapRequest from "../../models/SwapRequest.js";
import User from "../../models/User.js";
import WalletTransaction from "../../models/WalletTransaction.js";
import { validateDraft } from "../../services/draftScheduleService.js";
import { OPENING_BALANCE, OPENING_BALANCE_DESCRIPTION } from "./applySchedules.js";
import { expectedBaseline } from "./expectedBaseline.js";

function sameId(left, right) {
  return String(left) === String(right);
}

export async function validateBaseline() {
  const expected = expectedBaseline();
  const failures = [];
  const check = (condition, message) => {
    if (!condition) failures.push(message);
  };

  const names = (await mongoose.connection.db.listCollections().toArray()).map((entry) => entry.name).sort();
  const required = [
    "users",
    "courses",
    "academicterms",
    "academicrecords",
    "courseofferings",
    "slots",
    "scheduletemplates",
    "studentschedules",
    "schedulingpreferences",
    "wallettransactions",
    "notifications",
  ];

  for (const name of required) check(names.includes(name), `Missing collection ${name}.`);

  const [
    users,
    courses,
    terms,
    records,
    offerings,
    slots,
    templates,
    schedules,
    preferences,
    transactions,
    notifications,
  ] = await Promise.all([
    User.find().lean(),
    Course.find().lean(),
    AcademicTerm.find().lean(),
    AcademicRecord.find().lean(),
    CourseOffering.find().lean(),
    Slot.find().lean(),
    ScheduleTemplate.find().lean(),
    StudentSchedule.find().lean(),
    SchedulingPreference.find().lean(),
    WalletTransaction.find().lean(),
    Notification.find().lean(),
  ]);

  const counts = {
    users: users.length,
    courses: courses.length,
    terms: terms.length,
    records: records.length,
    offerings: offerings.length,
    slots: slots.length,
    templates: templates.length,
    schedules: schedules.length,
    preferences: preferences.length,
    walletTransactions: transactions.length,
    notifications: notifications.length,
  };

  for (const [key, value] of Object.entries(expected.counts)) {
    check(counts[key] === value, `${key} count is ${counts[key]}, fixture modules produce ${value}.`);
  }

  check(new Set(users.map((user) => user.email)).size === users.length, "User emails are not unique.");
  check(new Set(users.filter((user) => user.studentId).map((user) => user.studentId)).size === expected.foundation.people.students.length, "Student IDs are not unique.");
  check(new Set(courses.map((course) => course.code)).size === courses.length, "Course codes are not unique.");
  check(courses.length === expected.foundation.courses.length, "The catalogue is missing a fixture course.");

  const userIds = new Set(users.map((user) => String(user._id)));
  const courseIds = new Set(courses.map((course) => String(course._id)));
  const termIds = new Set(terms.map((term) => String(term._id)));
  const offeringIds = new Set(offerings.map((offering) => String(offering._id)));
  const slotIds = new Set(slots.map((slot) => String(slot._id)));

  for (const record of records) {
    check(userIds.has(String(record.student)) && courseIds.has(String(record.course)), `Academic record ${record.courseCode} has a broken relationship.`);
  }
  for (const offering of offerings) {
    check(courseIds.has(String(offering.course)) && termIds.has(String(offering.term)), "An offering points at a missing course or term.");
  }
  for (const slot of slots) {
    check(
      offeringIds.has(String(slot.offering)) && courseIds.has(String(slot.course)) && termIds.has(String(slot.term)),
      "A slot points at a missing offering, course, or term."
    );
    check(slot.assignedCount <= slot.maxCapacity, `Slot ${slot._id} is over capacity.`);
  }

  const userByStudentId = new Map(users.filter((user) => user.studentId).map((user) => [user.studentId, user]));
  const completed = new Set(["passed", "failed", "unattended"]);

  for (const student of expected.foundation.people.students) {
    const user = userByStudentId.get(student.studentId);
    const own = records.filter((record) => sameId(record.student, user?._id));

    check(Boolean(user), `Missing stakeholder ${student.studentId}.`);
    if (!user) continue;
    check((user.gpa ?? null) === (student.gpa ?? null), `${student.studentId} GPA does not match the fixture.`);
    check(own.length === expected.foundation.counts.recordsByStudent[student.studentId], `${student.studentId} transcript length does not match the fixture.`);

    if (student.assignedAdvisorEmail) {
      const advisor = users.find((person) => person.email === student.assignedAdvisorEmail);
      check(sameId(user.assignedAdvisor, advisor?._id), `${student.studentId} has the wrong advisor.`);
      check(user.advisorHistory?.length === 1 && user.advisorHistory[0].unassignedAt == null, `${student.studentId} advisor history is not the single open assignment.`);
      const assignedAt = new Date(user.advisorHistory?.[0]?.assignedAt).toISOString().slice(0, 10);
      check(assignedAt === student.advisorHistory[0].assignedAt, `${student.studentId} advisor history date was replaced by the seed clock.`);
    } else {
      check(!user.assignedAdvisor, `${student.studentId} should remain unassigned.`);
    }
  }

  check(
    records.every((record) => !(record.academicYear === "2026/2027" && record.season === "Winter" && completed.has(record.status))),
    "A completed record is dated in the open Winter."
  );

  const references = new Map();
  for (const schedule of schedules) {
    check(userIds.has(String(schedule.student)) && termIds.has(String(schedule.term)), "A schedule points at a missing student or term.");
    for (const slotId of schedule.slots ?? []) {
      check(slotIds.has(String(slotId)), "A schedule references a missing slot.");
      references.set(String(slotId), (references.get(String(slotId)) ?? 0) + 1);
    }
  }
  for (const slot of slots) {
    check(slot.assignedCount === (references.get(String(slot._id)) ?? 0), "Slot occupancy does not match schedule references.");
  }

  for (const assignment of expected.schedules.normal) {
    const student = userByStudentId.get(assignment.studentId);
    const schedule = schedules.find((item) => sameId(item.student, student._id));
    const template = templates.find((item) => sameId(item._id, schedule?.template));
    check(schedule?.status === "Schedule Assigned" && schedule.studentType === "normal", `${assignment.name} is not a normal assigned schedule.`);
    check(template?.major === assignment.major && template?.semester === assignment.semester && template?.groupNumber === assignment.groupNumber, `${assignment.name} is on the wrong template.`);
    check(
      (schedule?.slots ?? []).map(String).sort().join() === (template?.slots ?? []).map(String).sort().join(),
      `${assignment.name} does not match the template meetings.`
    );
  }

  const advisingExpectations = {
    "64-12349": "Draft",
    "64-12350": "Ready for Student Review",
    "64-12347": "Draft",
    "64-12351": "Draft",
  };

  for (const [studentId, status] of Object.entries(advisingExpectations)) {
    const student = userByStudentId.get(studentId);
    const schedule = schedules.find((item) => sameId(item.student, student._id));
    check(schedule?.status === status && schedule.studentType === "advising", `${studentId} schedule status is ${schedule?.status}.`);
  }

  for (const student of expected.schedules.unscheduled) {
    const user = userByStudentId.get(student.studentId);
    check(!schedules.some((schedule) => sameId(schedule.student, user._id)), `${student.name} has a schedule.`);
  }

  const coordinator = users.find((user) => user.email === "coordinator@guc.edu.eg");
  const youssef = userByStudentId.get("64-12349");
  const salma = userByStudentId.get("64-12350");
  const winter = terms.find((term) => term.academicYear === "2026/2027" && term.season === "Winter");
  const youssefValidation = await validateDraft({ viewer: coordinator, studentId: youssef._id, termId: winter._id });
  const salmaValidation = await validateDraft({ viewer: coordinator, studentId: salma._id, termId: winter._id });

  check(youssefValidation.ready === false, "Youssef's draft is ready despite the missing mandatory course.");
  check(
    youssefValidation.issues.some((issue) => issue.type === "MISSING_MANDATORY" && issue.message.includes("CHEMt 102")),
    "Youssef's validation does not report the missing CHEMt 102."
  );
  check(salmaValidation.ready === true && salmaValidation.issues.length === 0, "Salma's review-ready schedule has a blocking issue.");

  const youssefTransactions = transactions.filter((transaction) => sameId(transaction.student, youssef._id));
  const net = youssefTransactions.reduce((sum, transaction) => sum + (transaction.type === "credit" ? transaction.amount : -transaction.amount), 0);
  check(youssef.walletBalance === OPENING_BALANCE && net === OPENING_BALANCE, "Youssef's wallet does not reconcile to the opening credit.");
  check(
    youssefTransactions.length === 1
      && youssefTransactions[0].type === "credit"
      && youssefTransactions[0].description === OPENING_BALANCE_DESCRIPTION
      && youssefTransactions[0].balanceAfter === OPENING_BALANCE
      && youssefTransactions[0].relatedType == null,
    "Youssef's wallet history is not the labelled opening credit."
  );
  check(users.filter((user) => (user.walletBalance ?? 0) !== 0).every((user) => sameId(user._id, youssef._id)), "Another student has a wallet balance.");

  const absent = await Promise.all([
    ExtraHoursRequest.countDocuments(),
    ExtraHoursFinancialRecord.countDocuments(),
    SwapRequest.countDocuments(),
    SlotChangeRequest.countDocuments(),
    MandatoryRemovalRequest.countDocuments(),
    GraduationPlan.countDocuments(),
    ExitExamRequest.countDocuments(),
  ]);
  check(absent.every((count) => count === 0), "A request or financial record was created.");

  const mariam = userByStudentId.get("64-12346");
  const preference = preferences.find((item) => sameId(item.student, mariam._id) && sameId(item.term, winter._id));
  check(Boolean(preference), "Mariam Hassan's preference is missing.");

  if (failures.length) {
    const error = new Error(failures.join("\n"));
    error.failures = failures;
    error.counts = counts;
    throw error;
  }

  return { ok: true, counts, collections: names };
}
