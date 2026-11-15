/*
 * Inserts the academic and scheduling foundation through mongoose models
 * on the caller's already-open connection. It does not open, close, or
 * choose a database.
 */

import bcrypt from "bcryptjs";

import AcademicRecord from "../../models/AcademicRecord.js";
import AcademicTerm from "../../models/AcademicTerm.js";
import Course from "../../models/Course.js";
import CourseOffering from "../../models/CourseOffering.js";
import ScheduleTemplate from "../../models/ScheduleTemplate.js";
import Slot from "../../models/Slot.js";
import User from "../../models/User.js";
import { buildFoundation } from "./fixtures/foundation.js";
import { buildScheduling } from "./fixtures/scheduling.js";

export async function installUnifiedFixtures(password, options = {}) {
  const foundation = buildFoundation();
  const scheduling = options.scheduling ?? buildScheduling(foundation);
  const passwordHash = await bcrypt.hash(password, 10);

  const users = await User.insertMany(
    foundation.people.users.map((user) => ({
      fullName: user.fullName,
      email: user.email,
      password: passwordHash,
      role: user.role,
      active: user.active,
      inAdvisingSystem: user.inAdvisingSystem,
      faculty: user.faculty,
      ...(user.role === "student"
        ? {
            studentType: user.studentType,
            studentId: user.studentId,
            major: user.major,
            currentSemester: user.currentSemester,
            studyGroup: user.studyGroup,
            enrollmentStatus: user.enrollmentStatus,
            consecutiveProbationSemesters: user.consecutiveProbationSemesters ?? 0,
            ...(typeof user.gpa === "number" ? { gpa: user.gpa } : {}),
            ...(user.academicStanding ? { academicStanding: user.academicStanding } : {}),
            ...(user.advisingReason ? { advisingReason: user.advisingReason } : {}),
          }
        : {}),
    }))
  );

  const userByEmail = new Map(users.map((user) => [user.email, user]));
  const userByStudentId = new Map(users.filter((user) => user.studentId).map((user) => [user.studentId, user]));

  for (const student of foundation.people.students.filter((item) => item.assignedAdvisorEmail)) {
    const history = student.advisorHistory[0];

    await User.updateOne(
      { studentId: student.studentId },
      {
        assignedAdvisor: userByEmail.get(student.assignedAdvisorEmail)._id,
        advisorHistory: [{
          advisor: userByEmail.get(student.assignedAdvisorEmail)._id,
          assignedBy: userByEmail.get(history.assignedByEmail)._id,
          assignedAt: new Date(`${history.assignedAt}T00:00:00.000Z`),
        }],
      }
    );
  }

  const courses = await Course.insertMany(foundation.courses.map((course) => ({ ...course })));
  const courseByCode = new Map(courses.map((course) => [course.code, course]));
  const terms = await AcademicTerm.insertMany(foundation.terms.map((term) => ({ ...term })));
  const termByKey = new Map(terms.map((term) => [`${term.academicYear}:${term.season}`, term]));

  await AcademicRecord.insertMany(
    foundation.records.map((record) => ({
      student: userByStudentId.get(record.studentId)._id,
      course: courseByCode.get(record.courseCode)._id,
      courseCode: record.courseCode,
      academicYear: record.academicYear,
      season: record.season,
      semester: record.semester,
      status: record.status,
      creditHours: record.creditHours,
      ...(record.grade ? { grade: record.grade, gradePoints: record.gradePoints } : {}),
    }))
  );

  const offerings = await CourseOffering.insertMany(
    scheduling.offerings.map((offering) => ({
      course: courseByCode.get(offering.courseCode)._id,
      term: termByKey.get(offering.termKey)._id,
      instructors: [...offering.instructors],
      eligibleGroups: offering.eligibleGroups.map((group) => ({ ...group })),
      published: offering.published,
    }))
  );
  const offeringByKey = new Map(
    scheduling.offerings.map((offering, index) => [offering.key, offerings[index]])
  );

  const slots = await Slot.insertMany(
    scheduling.slots.map((slot) => ({
      offering: offeringByKey.get(slot.offeringKey)._id,
      course: courseByCode.get(slot.courseCode)._id,
      term: termByKey.get(slot.termKey)._id,
      type: slot.type,
      groupNumber: slot.groupNumber,
      ...(slot.lectureGroup ? { lectureGroup: slot.lectureGroup } : {}),
      day: slot.day,
      startTime: slot.startTime,
      endTime: slot.endTime,
      room: slot.room,
      maxCapacity: slot.maxCapacity,
      assignedCount: 0,
    }))
  );
  const slotByKey = new Map(scheduling.slots.map((slot, index) => [slot.key, slots[index]]));

  const templates = await ScheduleTemplate.insertMany(
    scheduling.templates.map((template) => ({
      term: termByKey.get(template.termKey)._id,
      major: template.major,
      semester: template.semester,
      groupNumber: template.groupNumber,
      ...(template.tutorialNumber ? { tutorialNumber: template.tutorialNumber } : {}),
      slots: template.slotKeys.map((key) => slotByKey.get(key)._id),
      published: template.published,
    }))
  );
  const templateByKey = new Map(scheduling.templates.map((template, index) => [template.key, templates[index]]));

  return {
    foundation,
    scheduling,
    userByEmail,
    userByStudentId,
    courseByCode,
    termByKey,
    slotByKey,
    templateByKey,
  };
}
