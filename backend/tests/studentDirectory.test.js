import { after, before, describe, test } from "node:test";
import assert from "node:assert/strict";
import express from "express";
import mongoose from "mongoose";
import { MongoMemoryServer } from "mongodb-memory-server";

import User from "../models/User.js";
import AcademicTerm from "../models/AcademicTerm.js";
import StudentSchedule from "../models/StudentSchedule.js";

import studentDirectoryRoutes from "../routes/studentDirectoryRoutes.js";
import authenticate from "../middleware/authenticate.js";
import { signToken } from "../services/authService.js";

describe("Student Directory API - Requirements 6 to 10", { concurrency: false }, () => {
  let mongo;
  let server;
  let baseUrl;
  let fixtures;

  function buildApp() {
    const app = express();

    app.use(express.json());

    // Same as server.js: the login token decides who req.user is
    app.use(authenticate);

    app.use("/api/student-management", studentDirectoryRoutes);

    return app;
  }

  // Sends the request as if the user with this email were logged in.
  // No email means the request is sent without a login token.
  async function request(method, path, { asEmail, body } = {}) {
    const headers = {};

    if (body !== undefined) {
      headers["Content-Type"] = "application/json";
    }

    if (asEmail) {
      const user = await User.findOne({ email: asEmail });
      headers.Authorization = `Bearer ${signToken(user)}`;
    }

    const options = {
      method,
      headers,
      body: body === undefined ? undefined : JSON.stringify(body),
    };

    const response = await fetch(`${baseUrl}${path}`, options);

    const text = await response.text();

    let parsedBody = null;

    if (text) {
      try {
        parsedBody = JSON.parse(text);
      } catch {
        parsedBody = text;
      }
    }

    return {
      status: response.status,
      body: parsedBody,
    };
  }

  before(async () => {
    process.env.JWT_SECRET = process.env.JWT_SECRET || "student-directory-test-secret";

    mongo = await MongoMemoryServer.create();

    await mongoose.connect(mongo.getUri());

    fixtures = await createFixtures();

    server = buildApp().listen(0);

    await new Promise((resolve) => server.once("listening", resolve));

    baseUrl = `http://127.0.0.1:${server.address().port}`;
  });

  after(async () => {
    server?.close();

    await mongoose.disconnect();

    await mongo?.stop();
  });

  // ============================================================
  // REQUIREMENT 6
  // Coordinator / Administrator can view all GUC students
  // and their current workflow status.
  // ============================================================

  describe("Requirement 6 - Student Directory", () => {
    test("coordinator can view all students", async () => {
      const response = await request(
        "GET",
        "/api/student-management/students",
        {
          asEmail: fixtures.coordinator.email,
        }
      );

      assert.equal(response.status, 200);

      assert.equal(response.body.total, 4);

      assert.equal(Array.isArray(response.body.students), true);
      assert.equal(response.body.students.length, 4);

      const hana = response.body.students.find(
        (student) => student.studentId === fixtures.students.hana.studentId
      );

      assert.ok(hana);

      // Required student-directory information
      assert.equal(hana.fullName, "Hana Khaled");
      assert.equal(hana.email, fixtures.students.hana.email);
      assert.equal(hana.studentId, "64-12355");
      assert.equal(hana.studentType, "normal");
      assert.equal(hana.major, "CS");
      assert.equal(hana.currentSemester, 5);
      // Academic standing only applies to advising students, so a normal student has none
      assert.equal(hana.academicStanding, undefined);
      assert.equal(hana.accountStatus, "active");

      // Assigned advisor
      assert.ok(hana.assignedAdvisor);
      assert.equal(
        hana.assignedAdvisor.id,
        String(fixtures.advisor._id)
      );

      // Workflow information
      assert.equal(hana.workflowStatus, "Schedule Assigned");
      assert.equal(hana.blockingStep, null);
      assert.ok(hana.lastUpdateTime);
    });

    test("administrator can view all students", async () => {
      const response = await request(
        "GET",
        "/api/student-management/students",
        {
          asEmail: fixtures.administrator.email,
        }
      );

      assert.equal(response.status, 200);
      assert.equal(response.body.total, 4);
    });

    test("directory includes inactive students instead of deleting them", async () => {
      const response = await request(
        "GET",
        "/api/student-management/students",
        {
          asEmail: fixtures.coordinator.email,
        }
      );

      assert.equal(response.status, 200);

      const inactiveStudent = response.body.students.find(
        (student) =>
          student.studentId === fixtures.students.inactive.studentId
      );

      assert.ok(inactiveStudent);

      assert.equal(inactiveStudent.accountStatus, "inactive");
      assert.equal(inactiveStudent.fullName, "Inactive Student");
    });
  });

  // ============================================================
  // AUTHORIZATION
  // ============================================================

  describe("Student Directory authorization", () => {
    test("normal student cannot access the directory", async () => {
      const response = await request(
        "GET",
        "/api/student-management/students",
        {
          asEmail: fixtures.students.hana.email,
        }
      );

      assert.equal(response.status, 403);

      assert.equal(response.body.error.code, "FORBIDDEN");
    });

    test("advisor cannot access the directory", async () => {
      const response = await request(
        "GET",
        "/api/student-management/students",
        {
          asEmail: fixtures.advisor.email,
        }
      );

      assert.equal(response.status, 403);

      assert.equal(response.body.error.code, "FORBIDDEN");
    });

    test("an advisor may open the details of an advising student, but not of a normal student", async () => {
      const own = await request("GET", "/api/student-management/students/64-12356", { asEmail: fixtures.advisor.email });

      assert.equal(own.status, 200);
      assert.equal(own.body.student.studentId, "64-12356");

      // a normal student is not an advising student, so to an advisor the student does not exist
      const normal = await request("GET", "/api/student-management/students/64-12355", { asEmail: fixtures.advisor.email });

      assert.equal(normal.status, 404);
      assert.equal(normal.body.error.code, "STUDENT_NOT_FOUND");
    });

    test("an advisor may open an advising student assigned to another advisor", async () => {
      const other = await User.create({
        fullName: "Other Advisor",
        email: "other.advisor@guc.edu.eg",
        password: "x",
        role: "advisor",
        active: true,
      });

      await User.updateOne({ studentId: "64-12356" }, { $set: { assignedAdvisor: other._id } });

      const response = await request("GET", "/api/student-management/students/64-12356", { asEmail: fixtures.advisor.email });

      assert.equal(response.status, 200);
      assert.equal(response.body.student.studentId, "64-12356");

      await User.updateOne({ studentId: "64-12356" }, { $set: { assignedAdvisor: fixtures.advisor._id } });
    });

    test("signed-out user cannot access the directory", async () => {
      const response = await request(
        "GET",
        "/api/student-management/students",
        {
          asEmail: "",
        }
      );

      assert.equal(response.status, 401);
    });
  });

  // ============================================================
  // REQUIREMENT 7
  // Search by student ID, full name and GUC email.
  // ============================================================

  describe("Requirement 7 - Student search", () => {
    // Searching is a Coordinator/Administrator action, so search as the Coordinator
    const search = (query) =>
      request("GET", `/api/student-management/students?q=${query}`, {
        asEmail: fixtures.coordinator.email,
      });

    test("searches by student ID", async () => {
      const { status, body } = await search("64-12355");

      assert.equal(status, 200);
      assert.equal(body.total, 1);
      assert.equal(body.students[0].studentId, "64-12355");
    });

    test("searches by full name", async () => {
      const { status, body } = await search("Hana");

      assert.equal(status, 200);
      assert.equal(body.total, 1);
      assert.equal(body.students[0].fullName, "Hana Khaled");
    });

    test("searches by GUC email", async () => {
      const { status, body } = await search("hana.khaled");

      assert.equal(status, 200);
      assert.equal(body.total, 1);
      assert.equal(body.students[0].email, fixtures.students.hana.email);
    });

    test("search is case-insensitive", async () => {
      const { status, body } = await search("hAnA");

      assert.equal(status, 200);
      assert.equal(body.total, 1);
      assert.equal(body.students[0].fullName, "Hana Khaled");
    });
  });

  // ============================================================
  // REQUIREMENT 8
  // Filters:
  // student type
  // assigned advisor
  // major
  // current semester
  // academic standing
  // workflow status
  // blocking step
  // account status
  // ============================================================

  describe("Requirement 8 - Student filters", () => {
    test("filters by student type", async () => {
      const response = await request(
        "GET",
        "/api/student-management/students?studentType=advising",
        {
          asEmail: fixtures.coordinator.email,
        }
      );

      assert.equal(response.status, 200);
      assert.equal(response.body.total, 1);
      assert.equal(
        response.body.students[0].studentType,
        "advising"
      );
    });

    test("filters by assigned advisor", async () => {
      const response = await request(
        "GET",
        `/api/student-management/students?advisorId=${fixtures.advisor._id}`,
        {
          asEmail: fixtures.coordinator.email,
        }
      );

      assert.equal(response.status, 200);

      assert.equal(response.body.total, 2);

      for (const student of response.body.students) {
        assert.equal(
          student.assignedAdvisor.id,
          String(fixtures.advisor._id)
        );
      }
    });

    test("filters by major", async () => {
      const response = await request(
        "GET",
        "/api/student-management/students?major=DMET",
        {
          asEmail: fixtures.coordinator.email,
        }
      );

      assert.equal(response.status, 200);

      assert.equal(response.body.total, 1);
      assert.equal(response.body.students[0].major, "DMET");
    });

    test("filters by current semester", async () => {
      const response = await request(
        "GET",
        "/api/student-management/students?currentSemester=5",
        {
          asEmail: fixtures.coordinator.email,
        }
      );

      assert.equal(response.status, 200);

      assert.equal(response.body.total, 3);

      for (const student of response.body.students) {
        assert.equal(student.currentSemester, 5);
      }
    });

    test("filters by academic standing", async () => {
      const response = await request(
        "GET",
        "/api/student-management/students?academicStanding=Probation",
        {
          asEmail: fixtures.coordinator.email,
        }
      );

      assert.equal(response.status, 200);

      assert.equal(response.body.total, 1);
      assert.equal(
        response.body.students[0].academicStanding,
        "Probation"
      );
    });

    test("filters by workflow status", async () => {
      const response = await request(
        "GET",
        "/api/student-management/students?workflowStatus=Swap%20Request%20Open",
        {
          asEmail: fixtures.coordinator.email,
        }
      );

      assert.equal(response.status, 200);

      assert.equal(response.body.total, 1);
      assert.equal(
        response.body.students[0].workflowStatus,
        "Swap Request Open"
      );
    });

    test("filters by blocking step", async () => {
      const response = await request(
        "GET",
        "/api/student-management/students?blockingStep=Pending%20slot-change%20request",
        {
          asEmail: fixtures.coordinator.email,
        }
      );

      assert.equal(response.status, 200);

      assert.equal(response.body.total, 1);

      assert.equal(
        response.body.students[0].blockingStep,
        "Pending slot-change request"
      );
    });

    test("filters by account status", async () => {
      const response = await request(
        "GET",
        "/api/student-management/students?accountStatus=inactive",
        {
          asEmail: fixtures.coordinator.email,
        }
      );

      assert.equal(response.status, 200);

      assert.equal(response.body.total, 1);

      assert.equal(
        response.body.students[0].accountStatus,
        "inactive"
      );
    });

    test("supports combining multiple filters", async () => {
      const query =
        "/api/student-management/students" +
        "?studentType=advising" +
        "&major=CS" +
        "&currentSemester=5" +
        "&academicStanding=Probation" +
        "&accountStatus=active";

      const response = await request("GET", query, {
        asEmail: fixtures.coordinator.email,
      });

      assert.equal(response.status, 200);

      assert.equal(response.body.total, 1);

      const student = response.body.students[0];

      assert.equal(student.studentType, "advising");
      assert.equal(student.major, "CS");
      assert.equal(student.currentSemester, 5);
      assert.equal(student.academicStanding, "Probation");
      assert.equal(student.accountStatus, "active");
    });

    test("rejects invalid semester", async () => {
      const response = await request(
        "GET",
        "/api/student-management/students?currentSemester=20",
        {
          asEmail: fixtures.coordinator.email,
        }
      );

      assert.equal(response.status, 400);
      assert.equal(
        response.body.error.code,
        "INVALID_SEMESTER"
      );
    });

    test("rejects invalid account status", async () => {
      const response = await request(
        "GET",
        "/api/student-management/students?accountStatus=unknown",
        {
          asEmail: fixtures.coordinator.email,
        }
      );

      assert.equal(response.status, 400);

      assert.equal(
        response.body.error.code,
        "INVALID_ACCOUNT_STATUS"
      );
    });
  });

  // ============================================================
  // REQUIREMENT 9
  // View one student's details.
  // ============================================================

  describe("Requirement 9 - Student details", () => {
    test("coordinator can view a student's complete details", async () => {
      const response = await request(
        "GET",
        `/api/student-management/students/${fixtures.students.hana.studentId}`,
        {
          asEmail: fixtures.coordinator.email,
        }
      );

      assert.equal(response.status, 200);

      const student = response.body.student;

      assert.equal(student.fullName, "Hana Khaled");
      assert.equal(student.studentId, "64-12355");
      assert.equal(student.email, fixtures.students.hana.email);

      assert.equal(student.studentType, "normal");
      assert.equal(student.faculty, "MET");
      assert.equal(student.major, "CS");
      assert.equal(student.currentSemester, 5);
      assert.equal(student.studyGroup, "5th semester");

      assert.equal(student.gpa, 2.8);
      // Academic standing only applies to advising students, so a normal student has none
      assert.equal(student.academicStanding, undefined);
      assert.equal(student.enrollmentStatus, "active");

      assert.ok(student.assignedAdvisor);

      assert.equal(
        student.assignedAdvisor.id,
        String(fixtures.advisor._id)
      );

      assert.equal(
        student.workflowStatus,
        "Schedule Assigned"
      );
    });

    test("administrator can view a student's details", async () => {
      const response = await request(
        "GET",
        `/api/student-management/students/${fixtures.students.hana.studentId}`,
        {
          asEmail: fixtures.administrator.email,
        }
      );

      assert.equal(response.status, 200);
      assert.equal(
        response.body.student.studentId,
        fixtures.students.hana.studentId
      );
    });

    test("nonexistent student returns 404", async () => {
      const response = await request(
        "GET",
        "/api/student-management/students/99-99999",
        {
          asEmail: fixtures.coordinator.email,
        }
      );

      assert.equal(response.status, 404);

      assert.equal(
        response.body.error.code,
        "STUDENT_NOT_FOUND"
      );
    });

    test("student cannot view another student's details", async () => {
      const response = await request(
        "GET",
        `/api/student-management/students/${fixtures.students.hana.studentId}`,
        {
          asEmail: fixtures.students.other.email,
        }
      );

      assert.equal(response.status, 403);
    });
  });

  // ============================================================
  // REQUIREMENT 10
  // Administrator can activate/deactivate accounts.
  // ============================================================

  describe("Requirement 10 - Account activation/deactivation", () => {
    test("administrator can deactivate a student account", async () => {
      const response = await request(
        "PATCH",
        `/api/student-management/users/${fixtures.students.hana._id}/account-status`,
        {
          asEmail: fixtures.administrator.email,
          body: {
            active: false,
          },
        }
      );

      assert.equal(response.status, 200);

      assert.equal(response.body.user.active, false);
      assert.equal(response.body.user.accountStatus, "inactive");

      const updatedUser = await User.findById(
        fixtures.students.hana._id
      ).lean();

      assert.equal(updatedUser.active, false);
    });

    test("administrator can reactivate a student account", async () => {
      const response = await request(
        "PATCH",
        `/api/student-management/users/${fixtures.students.hana._id}/account-status`,
        {
          asEmail: fixtures.administrator.email,
          body: {
            active: true,
          },
        }
      );

      assert.equal(response.status, 200);

      assert.equal(response.body.user.active, true);
      assert.equal(response.body.user.accountStatus, "active");

      const updatedUser = await User.findById(
        fixtures.students.hana._id
      ).lean();

      assert.equal(updatedUser.active, true);
    });

    test("coordinator cannot change account status", async () => {
      const response = await request(
        "PATCH",
        `/api/student-management/users/${fixtures.students.hana._id}/account-status`,
        {
          asEmail: fixtures.coordinator.email,
          body: {
            active: false,
          },
        }
      );

      assert.equal(response.status, 403);

      assert.equal(
        response.body.error.code,
        "ADMINISTRATOR_ONLY"
      );
    });

    test("student cannot change account status", async () => {
      const response = await request(
        "PATCH",
        `/api/student-management/users/${fixtures.students.hana._id}/account-status`,
        {
          asEmail: fixtures.students.other.email,
          body: {
            active: false,
          },
        }
      );

      assert.equal(response.status, 403);
    });

    test("rejects invalid account-status value", async () => {
      const response = await request(
        "PATCH",
        `/api/student-management/users/${fixtures.students.hana._id}/account-status`,
        {
          asEmail: fixtures.administrator.email,
          body: {
            active: "false",
          },
        }
      );

      assert.equal(response.status, 400);

      assert.equal(
        response.body.error.code,
        "INVALID_ACCOUNT_STATUS"
      );
    });

    test("returns 404 for a nonexistent user", async () => {
      const fakeId = new mongoose.Types.ObjectId();

      const response = await request(
        "PATCH",
        `/api/student-management/users/${fakeId}/account-status`,
        {
          asEmail: fixtures.administrator.email,
          body: {
            active: false,
          },
        }
      );

      assert.equal(response.status, 404);

      assert.equal(
        response.body.error.code,
        "USER_NOT_FOUND"
      );
    });

    test("does not delete student data when account is deactivated", async () => {
      const studentId = fixtures.students.hana._id;

      await request(
        "PATCH",
        `/api/student-management/users/${studentId}/account-status`,
        {
          asEmail: fixtures.administrator.email,
          body: {
            active: false,
          },
        }
      );

      const student = await User.findById(studentId).lean();

      assert.ok(student);

      assert.equal(student.fullName, "Hana Khaled");
      assert.equal(student.studentId, "64-12355");
      assert.equal(student.major, "CS");
      assert.equal(student.currentSemester, 5);

      const schedule = await StudentSchedule.findOne({
        student: studentId,
      }).lean();

      assert.ok(schedule);

      assert.equal(schedule.status, "Schedule Assigned");
    });
  });
});

// ============================================================
// TEST FIXTURES
// ============================================================

async function createFixtures() {
  const now = new Date();

  const term = await AcademicTerm.create({
    academicYear: "2026/2027",
    season: "Winter",
    termStart: new Date(now.getTime() - 30 * 24 * 60 * 60 * 1000),
    termEnd: new Date(now.getTime() + 120 * 24 * 60 * 60 * 1000),
    teachingStart: new Date(now.getTime() - 20 * 24 * 60 * 60 * 1000),
    teachingEnd: new Date(now.getTime() + 100 * 24 * 60 * 60 * 1000),
    advisingDeadline: new Date(now.getTime() + 80 * 24 * 60 * 60 * 1000),
    swapDeadline: new Date(now.getTime() + 70 * 24 * 60 * 60 * 1000),
  });

  const [coordinator, administrator, advisor] = await User.create([
    {
      fullName: "Project Coordinator",
      email: "coordinator@guc.edu.eg",
      password: "x",
      role: "coordinator",
    },
    {
      fullName: "System Administrator",
      email: "admin@guc.edu.eg",
      password: "x",
      role: "administrator",
    },
    {
      fullName: "Dr. Ahmed Advisor",
      email: "advisor@guc.edu.eg",
      password: "x",
      role: "advisor",
      inAdvisingSystem: true,
    },
  ]);

  const studentData = [
    {
      fullName: "Hana Khaled",
      email: "hana.khaled@student.guc.edu.eg",
      password: "x",
      role: "student",
      studentType: "normal",
      studentId: "64-12355",
      faculty: "MET",
      major: "CS",
      currentSemester: 5,
      studyGroup: "5th semester",
      gpa: 2.8,
      academicStanding: "Good Academic Standing",
      enrollmentStatus: "active",
      active: true,
      assignedAdvisor: advisor._id,
    },
    {
      fullName: "Youssef Samir",
      email: "youssef.samir@student.guc.edu.eg",
      password: "x",
      role: "student",
      studentType: "advising",
      studentId: "64-12356",
      faculty: "MET",
      major: "CS",
      currentSemester: 5,
      studyGroup: "5th semester",
      gpa: 4.0,
      academicStanding: "Probation",
      enrollmentStatus: "active",
      active: true,
      assignedAdvisor: advisor._id,
    },
    {
      fullName: "Mona Adel",
      email: "mona.adel@student.guc.edu.eg",
      password: "x",
      role: "student",
      studentType: "normal",
      studentId: "64-12357",
      faculty: "MET",
      major: "DMET",
      currentSemester: 5,
      studyGroup: "5th semester",
      gpa: 2.0,
      academicStanding: "Good Academic Standing",
      enrollmentStatus: "active",
      active: true,
    },
    {
      fullName: "Inactive Student",
      email: "inactive.student@student.guc.edu.eg",
      password: "x",
      role: "student",
      studentType: "normal",
      studentId: "64-12358",
      faculty: "MET",
      major: "CS",
      currentSemester: 6,
      studyGroup: "6th semester",
      gpa: 3.0,
      academicStanding: "Good Academic Standing",
      enrollmentStatus: "inactive",
      active: false,
    },
  ];

  const students = await User.create(studentData);

  const studentMap = {
    hana: students[0],
    other: students[1],
    mona: students[2],
    inactive: students[3],
  };

  // Normal student: Requirement 6 workflow status.
  await StudentSchedule.create({
    student: studentMap.hana._id,
    term: term._id,
    studentType: "normal",
    status: "Schedule Assigned",
  });

  // Advising student: different workflow status + blocking step.
  await StudentSchedule.create({
    student: studentMap.other._id,
    term: term._id,
    studentType: "advising",
    status: "Swap Request Open",
    blockingStep: "Pending slot-change request",
  });

  return {
    term,
    coordinator,
    administrator,
    advisor,
    students: studentMap,
  };
}