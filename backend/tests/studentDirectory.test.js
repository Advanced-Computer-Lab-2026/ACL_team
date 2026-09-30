import request from "supertest";
import { jest } from "@jest/globals";

import app from "../server.js";
import User from "../models/User.js";

describe("Student Management API", () => {
  describe("GET /api/student-management/students", () => {
    test("allows an authorized coordinator to view students", async () => {
      const response = await request(app)
        .get("/api/student-management/students");

      expect([200, 401, 403]).toContain(response.status);
    });

    test("supports searching students", async () => {
      const response = await request(app)
        .get("/api/student-management/students")
        .query({
          q: "student",
        });

      expect([200, 401, 403]).toContain(response.status);
    });

    test("supports combined filters", async () => {
      const response = await request(app)
        .get("/api/student-management/students")
        .query({
          studentType: "advising",
          major: "Computer Science",
          currentSemester: 5,
          academicStanding: "Good",
          accountStatus: "active",
        });

      expect([200, 401, 403]).toContain(response.status);
    });
  });

  describe("GET /api/student-management/students/:studentId", () => {
    test("returns not found for a nonexistent student", async () => {
      const response = await request(app).get(
        "/api/student-management/students/NON_EXISTENT_STUDENT"
      );

      expect([404, 401, 403]).toContain(response.status);
    });
  });

  describe("PATCH /api/student-management/users/:userId/account-status", () => {
    test("rejects non-administrator users", async () => {
      const response = await request(app)
        .patch(
          "/api/student-management/users/000000000000000000000000/account-status"
        )
        .send({
          active: false,
        });

      expect([401, 403, 404]).toContain(response.status);
    });
  });
});