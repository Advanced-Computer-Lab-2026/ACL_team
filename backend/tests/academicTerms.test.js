import { after, before, describe, test } from "node:test";
import assert from "node:assert/strict";
import express from "express";
import mongoose from "mongoose";
import { MongoMemoryServer } from "mongodb-memory-server";

import User from "../models/User.js";
import AcademicTerm from "../models/AcademicTerm.js";
import { parseCairoDate } from "../utils/cairoTime.js";
import academicTermRoutes from "../routes/academicTermRoutes.js";
import authenticate from "../middleware/authenticate.js";
import { signToken } from "../services/authService.js";

const TERM_DATES = {
  termStart: "2026-09-20",
  termEnd: "2027-01-31",
  teachingStart: "2026-10-04",
  teachingEnd: "2027-01-14",
  advisingDeadline: "2026-10-15",
  swapDeadline: "2026-10-20",
};

describe("Academic term access", { concurrency: false }, () => {
  let mongo;
  let server;
  let baseUrl;
  let winter;

  function buildApp() {
    const app = express();
    app.use(express.json());
    app.use(authenticate);
    app.use("/api/terms", academicTermRoutes);
    return app;
  }

  async function request(method, path, { asEmail, body } = {}) {
    const headers = {};

    if (body !== undefined) {
      headers["Content-Type"] = "application/json";
    }

    if (asEmail) {
      const user = await User.findOne({ email: asEmail });
      headers.Authorization = `Bearer ${signToken(user)}`;
    }

    const response = await fetch(`${baseUrl}${path}`, {
      method,
      headers,
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    const text = await response.text();
    let parsed = null;

    if (text) {
      try {
        parsed = JSON.parse(text);
      } catch {
        parsed = text;
      }
    }

    return { status: response.status, body: parsed };
  }

  before(async () => {
    process.env.JWT_SECRET = process.env.JWT_SECRET || "academic-terms-test-secret";
    delete process.env.DISABLE_AUTH;

    mongo = await MongoMemoryServer.create();
    await mongoose.connect(mongo.getUri());

    await User.create([
      {
        fullName: "Project Coordinator",
        email: "coordinator@guc.edu.eg",
        password: "not-used-in-tests",
        role: "coordinator",
        active: true,
      },
      {
        fullName: "System Administrator",
        email: "admin@guc.edu.eg",
        password: "not-used-in-tests",
        role: "administrator",
        active: true,
      },
    ]);

    winter = await AcademicTerm.create({
      academicYear: "2026/2027",
      season: "Winter",
      termStart: new Date(TERM_DATES.termStart),
      termEnd: new Date(TERM_DATES.termEnd),
      teachingStart: new Date(TERM_DATES.teachingStart),
      teachingEnd: new Date(TERM_DATES.teachingEnd),
      advisingDeadline: new Date(TERM_DATES.advisingDeadline),
      swapDeadline: new Date(TERM_DATES.swapDeadline),
    });

    server = buildApp().listen(0);
    await new Promise((resolve) => server.once("listening", resolve));
    baseUrl = `http://127.0.0.1:${server.address().port}`;
  });

  after(async () => {
    server?.close();
    await mongoose.disconnect();
    await mongo?.stop();
  });

  test("a coordinator can list terms and read one term", async () => {
    const list = await request("GET", "/api/terms", { asEmail: "coordinator@guc.edu.eg" });

    assert.equal(list.status, 200);
    assert.equal(list.body.terms.length, 1);
    assert.equal(list.body.terms[0].season, "Winter");
    assert.equal(list.body.terms[0].academicYear, "2026/2027");

    const one = await request("GET", `/api/terms/${winter._id}`, {
      asEmail: "coordinator@guc.edu.eg",
    });

    assert.equal(one.status, 200);
    assert.equal(one.body.term.season, "Winter");
    assert.equal(one.body.term.academicYear, "2026/2027");
  });

  test("a coordinator cannot create or update a term", async () => {
    const before = await AcademicTerm.countDocuments();

    const created = await request("POST", "/api/terms", {
      asEmail: "coordinator@guc.edu.eg",
      body: {
        academicYear: "2027/2028",
        season: "Winter",
        ...TERM_DATES,
        termStart: "2027-09-20",
        termEnd: "2028-01-31",
        teachingStart: "2027-10-04",
        teachingEnd: "2028-01-14",
      },
    });

    assert.equal(created.status, 403);
    assert.equal(created.body.message, "You do not have permission to perform this action");
    assert.equal(await AcademicTerm.countDocuments(), before);

    const updated = await request("PUT", `/api/terms/${winter._id}`, {
      asEmail: "coordinator@guc.edu.eg",
      // before teaching starts on 2026-10-04, as the swap deadline rule requires
      body: { swapDeadline: "2026-10-02" },
    });
    const stored = await AcademicTerm.findById(winter._id);

    assert.equal(updated.status, 403);
    assert.equal(stored.swapDeadline.toISOString(), new Date(TERM_DATES.swapDeadline).toISOString());
  });

  test("an administrator can list, read, create and update a term", async () => {
    const list = await request("GET", "/api/terms", { asEmail: "admin@guc.edu.eg" });
    assert.equal(list.status, 200);
    assert.equal(list.body.terms[0]._id, String(winter._id));

    const one = await request("GET", `/api/terms/${winter._id}`, {
      asEmail: "admin@guc.edu.eg",
    });
    assert.equal(one.status, 200);
    assert.equal(one.body.term.academicYear, "2026/2027");

    const created = await request("POST", "/api/terms", {
      asEmail: "admin@guc.edu.eg",
      body: {
        academicYear: "2027/2028",
        season: "Spring",
        termStart: "2028-02-07",
        termEnd: "2028-06-10",
        teachingStart: "2028-02-14",
        teachingEnd: "2028-05-27",
        advisingDeadline: "2028-03-01",
        // the swap deadline must come before the teaching period starts
        swapDeadline: "2028-02-10",
      },
    });

    assert.equal(created.status, 201);
    assert.equal(created.body.term.season, "Spring");
    assert.equal(created.body.term.academicYear, "2027/2028");

    const updated = await request("PUT", `/api/terms/${winter._id}`, {
      asEmail: "admin@guc.edu.eg",
      // before teaching starts on 2026-10-04, as the swap deadline rule requires
      body: { swapDeadline: "2026-10-02" },
    });
    const stored = await AcademicTerm.findById(winter._id);

    assert.equal(updated.status, 200, updated.body?.message);
    // A deadline date is the end of that day in Cairo
    assert.equal(stored.swapDeadline.toISOString(), parseCairoDate("2026-10-02", { endOfDay: true }).toISOString());
  });
});
