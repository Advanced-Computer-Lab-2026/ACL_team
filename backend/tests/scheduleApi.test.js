import { after, before, describe, test } from "node:test";
import assert from "node:assert/strict";
import express from "express";
import mongoose from "mongoose";
import { MongoMemoryServer } from "mongodb-memory-server";

import scheduleRoutes from "../routes/scheduleRoutes.js";
import User from "../models/User.js";
import { createScheduleFixtures } from "./helpers/scheduleFixtures.js";

let mongo;
let server;
let baseUrl;
let fixtures;

function buildApp() {
  const app = express();
  app.use("/api/schedules", scheduleRoutes);

  // Simulates real authentication running before the router
  const authenticated = express();
  authenticated.use(async (req, res, next) => {
    req.user = await User.findOne({ email: "coordinator@guc.edu.eg" }).lean();
    next();
  });
  authenticated.use("/api/schedules", scheduleRoutes);
  app.use("/pre-authenticated", authenticated);

  return app;
}

async function get(path, asEmail) {
  process.env.DEV_USER_EMAIL = asEmail ?? "";
  const response = await fetch(`${baseUrl}${path}`);
  return {
    status: response.status,
    headers: response.headers,
    body: await response.json(),
  };
}

before(async () => {
  mongo = await MongoMemoryServer.create();
  await mongoose.connect(mongo.getUri());
  fixtures = await createScheduleFixtures();

  server = buildApp().listen(0);
  await new Promise((resolve) => server.once("listening", resolve));
  baseUrl = `http://127.0.0.1:${server.address().port}`;
});

after(async () => {
  delete process.env.DEV_USER_EMAIL;
  server?.close();
  await mongoose.disconnect();
  await mongo?.stop();
});

const HANA = "6412355@student.guc.edu.eg";
const ZIAD = "6412356@student.guc.edu.eg";
const YOUSSEF = "6412349@student.guc.edu.eg";
const SALMA = "6412350@student.guc.edu.eg";
const OMAR = "6412347@student.guc.edu.eg";
const NOUR = "6412348@student.guc.edu.eg";
const LAILA = "6412354@student.guc.edu.eg";
const AHMED = "6412345@student.guc.edu.eg";
const FARAH = "6412352@student.guc.edu.eg";
const ADVISOR = "dina.samir@guc.edu.eg";
const REMOVED_ADVISOR = "removed.advisor@guc.edu.eg";
const COORDINATOR = "coordinator@guc.edu.eg";
const ADMIN = "admin@guc.edu.eg";

describe("current user", () => {
  test("no current user is rejected with 401", async () => {
    const { status, body } = await get("/api/schedules/me");
    assert.equal(status, 401);
    assert.equal(body.code, "UNAUTHENTICATED");
  });

  test("inactive accounts are not used as the current user", async () => {
    const { status } = await get("/api/schedules/me", FARAH);
    assert.equal(status, 401);
  });

  test("the fallback is ignored in production", async () => {
    process.env.NODE_ENV = "production";
    try {
      const { status } = await get("/api/schedules/me", HANA);
      assert.equal(status, 401);
    } finally {
      delete process.env.NODE_ENV;
    }
  });

  test("a user set by real authentication takes priority over the fallback", async () => {
    const { status, body } = await get("/pre-authenticated/api/schedules/me", HANA);
    assert.equal(status, 403);
    assert.equal(body.code, "NOT_A_STUDENT");
  });
});

describe("normal student", () => {
  test("views their own current processed schedule", async () => {
    const { status, body } = await get("/api/schedules/me", HANA);

    assert.equal(status, 200);
    assert.equal(body.student.studentId, "64-12355");
    assert.equal(body.term.label, "Winter 2026/2027");
    assert.equal(body.status, "Schedule Assigned");
    assert.equal(body.groupNumber, 1);
    assert.equal(body.meetings.length, 7);
    assert.deepEqual(body.daysOff, ["Tuesday", "Wednesday"]);
    assert.deepEqual(body.meetings[0], {
      id: body.meetings[0].id,
      courseCode: "CSEN 501",
      courseName: "Data Base I",
      type: "Lecture",
      groupNumber: 1,
      day: "Saturday",
      startTime: "08:15",
      endTime: "10:15",
      room: "H1",
    });
  });

  test("can open their own schedule by student ID", async () => {
    const { status } = await get("/api/schedules/students/64-12355", HANA);
    assert.equal(status, 200);
  });

  test("cannot view another student, even one that does not exist", async () => {
    for (const id of ["64-12349", "64-12356", "99-99999"]) {
      const { status, body } = await get(`/api/schedules/students/${id}`, HANA);
      assert.equal(status, 403, id);
      assert.equal(body.code, "FORBIDDEN");
    }
  });

  test("without a group assignment gets NO_SCHEDULE", async () => {
    const { status, body } = await get("/api/schedules/me", ZIAD);
    assert.equal(status, 404);
    assert.equal(body.code, "NO_SCHEDULE");
  });
});

describe("advising student", () => {
  test("views a processed schedule", async () => {
    const { status, body } = await get("/api/schedules/me", YOUSSEF);
    assert.equal(status, 200);
    assert.equal(body.status, "Processed");
    assert.equal(body.groupNumber, null);
    assert.equal(body.meetings.length, 7);
  });

  test("views a schedule marked Ready for Student Review", async () => {
    const { status, body } = await get("/api/schedules/me", OMAR);
    assert.equal(status, 200);
    assert.equal(body.status, "Ready for Student Review");
  });

  test("views a schedule in an approval or payment state after review", async () => {
    const { status, body } = await get("/api/schedules/me", NOUR);
    assert.equal(status, 200);
    assert.equal(body.status, "Pending Approval");
    assert.equal(body.meetings.length, 7);
  });

  test("cannot see an incomplete draft or a reopened schedule", async () => {
    for (const email of [SALMA, LAILA]) {
      const { status, body } = await get("/api/schedules/me", email);
      assert.equal(status, 404, email);
      assert.equal(body.code, "SCHEDULE_NOT_READY");
      assert.equal(body.meetings, undefined);
    }
  });

  test("without any schedule gets NO_SCHEDULE", async () => {
    const { status, body } = await get("/api/schedules/me", AHMED);
    assert.equal(status, 404);
    assert.equal(body.code, "NO_SCHEDULE");
  });

  test("cannot view another advising student", async () => {
    const { status } = await get("/api/schedules/students/64-12349", OMAR);
    assert.equal(status, 403);
  });
});

describe("staff", () => {
  for (const [role, email] of [["advisor", ADVISOR], ["coordinator", COORDINATOR], ["administrator", ADMIN]]) {
    test(`${role} views advising drafts, review-ready and processed schedules`, async () => {
      for (const [id, expectedStatus] of [
        ["64-12349", "Processed"],
        ["64-12347", "Ready for Student Review"],
        ["64-12348", "Pending Approval"],
        ["64-12350", "Draft"],
        ["64-12354", "Reopened"],
      ]) {
        const { status, body } = await get(`/api/schedules/students/${id}`, email);
        assert.equal(status, 200, `${role} ${id}`);
        assert.equal(body.status, expectedStatus);
      }
    });

    test(`${role} sees chosen courses of a draft without slots`, async () => {
      const { body } = await get("/api/schedules/students/64-12350", email);
      assert.deepEqual(body.meetings, []);
      assert.deepEqual(body.daysOff, []);
      assert.deepEqual(
        body.unscheduledCourses.map((course) => course.code),
        ["CSEN 501", "CSEN 503", "MATH 501"]
      );
    });

    test(`${role} gets SCHEDULE_NOT_READY for a schedule that was not started`, async () => {
      const { status, body } = await get("/api/schedules/students/64-12353", email);
      assert.equal(status, 404);
      assert.equal(body.code, "SCHEDULE_NOT_READY");
    });

    test(`${role} has no own schedule`, async () => {
      const { status, body } = await get("/api/schedules/me", email);
      assert.equal(status, 403);
      assert.equal(body.code, "NOT_A_STUDENT");
    });
  }

  test("advisors cannot view normal-student schedules", async () => {
    for (const id of ["64-12355", "64-12356"]) {
      const { status, body } = await get(`/api/schedules/students/${id}`, ADVISOR);
      assert.equal(status, 403, id);
      assert.equal(body.code, "FORBIDDEN");
    }
  });

  for (const [role, email] of [["coordinator", COORDINATOR], ["administrator", ADMIN]]) {
    test(`${role} views a normal student's processed standard schedule`, async () => {
      const { status, body } = await get("/api/schedules/students/64-12355", email);
      assert.equal(status, 200);
      assert.equal(body.student.studentType, "normal");
      assert.equal(body.status, "Schedule Assigned");
      assert.equal(body.groupNumber, 1);
      assert.equal(body.meetings.length, 7);
      assert.deepEqual(body.daysOff, ["Tuesday", "Wednesday"]);
    });

    test(`${role} gets NO_SCHEDULE for a normal student without a group`, async () => {
      const { status, body } = await get("/api/schedules/students/64-12356", email);
      assert.equal(status, 404);
      assert.equal(body.code, "NO_SCHEDULE");
    });
  }

  test("advisors may view students assigned to other advisors", async () => {
    const { status } = await get("/api/schedules/students/64-12347", ADVISOR);
    assert.equal(status, 200);
  });

  test("advisors removed from the advising system are forbidden", async () => {
    const { status } = await get("/api/schedules/students/64-12349", REMOVED_ADVISOR);
    assert.equal(status, 403);
  });

  test("unknown and malformed student IDs", async () => {
    const unknown = await get("/api/schedules/students/99-99999", COORDINATOR);
    assert.equal(unknown.status, 404);
    assert.equal(unknown.body.code, "STUDENT_NOT_FOUND");

    const malformed = await get("/api/schedules/students/abc", COORDINATOR);
    assert.equal(malformed.status, 400);
    assert.equal(malformed.body.code, "INVALID_STUDENT_ID");
  });
});

describe("response contents", () => {
  test("never exposes passwords, OTPs or emails", async () => {
    for (const [path, email] of [
      ["/api/schedules/me", HANA],
      ["/api/schedules/students/64-12349", COORDINATOR],
    ]) {
      const { body } = await get(path, email);
      const text = JSON.stringify(body);
      assert.doesNotMatch(text, /password|Otp|@student\.guc\.edu\.eg|@guc\.edu\.eg/i, path);
    }
  });

  test("responses are never cached, because /me differs per user", async () => {
    for (const email of [HANA, COORDINATOR, undefined]) {
      const { headers } = await get("/api/schedules/me", email);
      assert.equal(headers.get("cache-control"), "no-store");
    }
  });

  test("no current term gives NO_CURRENT_TERM", async () => {
    const { currentTerm } = fixtures;
    const original = { termStart: currentTerm.termStart, termEnd: currentTerm.termEnd };
    await currentTerm.constructor.updateOne(
      { _id: currentTerm._id },
      { $set: { termStart: new Date("2000-01-01"), termEnd: new Date("2000-06-01") } }
    );

    try {
      const { status, body } = await get("/api/schedules/me", HANA);
      assert.equal(status, 404);
      assert.equal(body.code, "NO_CURRENT_TERM");
    } finally {
      await currentTerm.constructor.updateOne({ _id: currentTerm._id }, { $set: original });
    }
  });

  test("a schedule assigned for a term that has not started yet says when it opens", async () => {
    const { currentTerm } = fixtures;
    const original = { termStart: currentTerm.termStart, termEnd: currentTerm.termEnd };
    const future = new Date(Date.now() + 10 * 24 * 60 * 60 * 1000);
    await currentTerm.constructor.updateOne(
      { _id: currentTerm._id },
      { $set: { termStart: future, termEnd: new Date(future.getTime() + 100 * 24 * 60 * 60 * 1000) } }
    );

    try {
      // Hana has a schedule in this term, which now starts in the future
      const { status, body } = await get("/api/schedules/me", HANA);
      assert.equal(status, 404);
      assert.equal(body.code, "TERM_NOT_STARTED");
      assert.match(body.message, /appears when the term starts/);
    } finally {
      await currentTerm.constructor.updateOne({ _id: currentTerm._id }, { $set: original });
    }
  });
});
