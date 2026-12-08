import { after, before, describe, test } from "node:test";
import assert from "node:assert/strict";
import express from "express";
import mongoose from "mongoose";
import { MongoMemoryServer } from "mongodb-memory-server";

import User from "../models/User.js";
import Course from "../models/Course.js";
import CourseOffering from "../models/CourseOffering.js";
import AcademicTerm from "../models/AcademicTerm.js";
import AccommodationRequest from "../models/AccommodationRequest.js";
import CampusMap from "../models/CampusMap.js";
import Room from "../models/Room.js";
import Slot from "../models/Slot.js";
import StudentSchedule from "../models/StudentSchedule.js";
import ExamSeat from "../models/ExamSeat.js";
import examRoutes from "../routes/examRoutes.js";
import accessibilityRoutes from "../routes/accessibilityRoutes.js";
import authenticate from "../middleware/authenticate.js";
import { signToken } from "../services/authService.js";
import { judgeTransition } from "../services/accessibilityService.js";
import { resetAiTestOverride, setAiTestOverride } from "../services/aiService.js";
import { EXAM_HALLS, LAYOUT, placeRoom } from "../seed/campus/layout.js";

/* Accessibility feature, steps 3 and 4: walking-time checks, exam gates and hall placement. In-memory MongoDB only. */
describe("Schedule walking checks and exam placement", { concurrency: false }, () => {
  let mongo;
  let server;
  let baseUrl;
  let term;
  let course;
  const day = 86400000;
  const COORD = "coord@guc.edu.eg";
  const ADV = "adv@guc.edu.eg";
  const ADV2 = "adv2@guc.edu.eg";
  const names = ["a", "b", "c", "d", "e"];
  const mail = (n) => `${n}@student.guc.edu.eg`;
  const iso = (offset) => new Date(Date.now() + offset * day).toISOString().slice(0, 10);

  async function call(method, path, email, body) {
    const headers = { "Content-Type": "application/json" };
    if (email) headers.Authorization = `Bearer ${signToken(await User.findOne({ email }))}`;
    const response = await fetch(`${baseUrl}${path}`, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) });
    const text = await response.text();
    return { status: response.status, body: text ? JSON.parse(text) : null };
  }

  before(async () => {
    process.env.JWT_SECRET = process.env.JWT_SECRET || "exam-secret";
    process.env.NODE_ENV = "test";
    mongo = await MongoMemoryServer.create();
    await mongoose.connect(mongo.getUri());
    await Promise.all([ExamSeat.init(), Slot.init()]);

    await CampusMap.create(LAYOUT);
    const codes = ["H1", "H14", "C7.202", "T5"];
    await Room.insertMany([...EXAM_HALLS.map((h) => ({ ...h, capacity: h.code === "EH1" ? 2 : h.code === "EH2" ? 1 : 1 })), ...codes.map((code) => ({ code, ...placeRoom(code) }))]);
    // a hall with a first-floor room and no lift, to test the step-free rule
    await Room.create({ code: "UP1", building: "C", floor: 2, kind: "Lecture hall", entrances: ["cE"], liftAccess: false, capacity: 50 });

    const adv = await User.create({ fullName: "Dr Advisor", email: ADV, password: "x", role: "advisor", active: true });
    await User.create([{ fullName: "Dr Other", email: ADV2, password: "x", role: "advisor", active: true }, { fullName: "Coordinator", email: COORD, password: "x", role: "coordinator", active: true }]);
    await User.create(names.map((n, i) => ({ fullName: `Student ${n}`, email: mail(n), password: "x", role: "student", studentType: "advising", studentId: `64-7000${i}`, assignedAdvisor: adv._id, active: true })));

    term = await AcademicTerm.create({ academicYear: "2026/2027", season: "Winter", termStart: new Date(Date.now() - 30 * day), termEnd: new Date(Date.now() + 90 * day), teachingStart: new Date(Date.now() - 20 * day), teachingEnd: new Date(Date.now() + 80 * day), advisingDeadline: new Date(Date.now() - 25 * day), swapDeadline: new Date(Date.now() - 10 * day) });
    course = await Course.create({ code: "CSEN 603", name: "Software Engineering", creditHours: 4 });
    const offering = await CourseOffering.create({ course: course._id, term: term._id, instructors: ["Dr Tarek"] });
    const slot = (d, s, e, room, g) => ({ offering: offering._id, course: course._id, term: term._id, type: "Tutorial", groupNumber: g, lectureGroup: 1, day: d, startTime: s, endTime: e, room, maxCapacity: 30, instructor: "Dr Tarek" });
    // a long walk in a short break (T5 is far from H14), a comfortable break, and a room with no lift
    const slots = await Slot.create([slot("Sunday", "08:30", "10:00", "H14", 1), slot("Sunday", "10:05", "11:35", "T5", 2), slot("Monday", "08:30", "10:00", "H1", 3), slot("Monday", "11:30", "13:00", "H14", 4), slot("Tuesday", "09:00", "10:30", "UP1", 5)]);
    // other groups: one with the same instructor in a good time, one with another instructor at the same time (must never be offered)
    await Slot.create([{ ...slot("Sunday", "10:30", "12:00", "H14", 6) }, { ...slot("Sunday", "10:30", "12:00", "H14", 7), instructor: "Dr Other" }, { ...slot("Sunday", "10:30", "12:00", "H14", 8), maxCapacity: 1, assignedCount: 1 }]);
    for (const n of names) {
      const s = await User.findOne({ email: mail(n) });
      await StudentSchedule.create({ student: s._id, term: term._id, studentType: "advising", status: "Processed", courses: [course._id], slots: slots.map((x) => x._id) });
    }

    // four students have an approved step-free arrangement for the whole term, the fifth (e) has none
    for (const [i, n] of ["a", "b", "c", "d"].entries()) {
      const st = await User.findOne({ email: mail(n) });
      await AccommodationRequest.create({ requestId: `ACC-T-${i}`, student: st._id, term: term._id, kind: "planned", condition: "Injury or surgery", needs: ["stepFree"], details: "broken leg here", startDate: new Date(Date.now() - day), endDate: new Date(Date.now() + 60 * day), status: "Approved", awaiting: null });
    }

    server = express().use(express.json()).use(authenticate).use("/api/exams", examRoutes).use("/api/accessibility", accessibilityRoutes).listen(0);
    await new Promise((resolve) => server.once("listening", resolve));
    baseUrl = `http://127.0.0.1:${server.address().port}`;
  });

  after(async () => {
    resetAiTestOverride();
    server?.close();
    await mongoose.disconnect();
    await mongo?.stop();
  });

  test("a break is judged by the walk and the time between classes", () => {
    assert.equal(judgeTransition({ ok: true, seconds: 120 }, 30), "ok");
    assert.equal(judgeTransition({ ok: true, seconds: 600 }, 14), "tight");
    assert.equal(judgeTransition({ ok: true, seconds: 900 }, 10), "short");
    assert.equal(judgeTransition({ ok: false }, 30), "blocked");
  });

  test("the schedule check compares each break with the walk, and flags rooms that are not step-free", async () => {
    const s = await User.findOne({ email: mail("e") });
    const usual = await call("GET", `/api/accessibility/schedule-check?student=${s._id}`, COORD);
    assert.equal(usual.status, 200);
    assert.equal(usual.body.mode, "walk");
    assert.equal(usual.body.summary.closedRooms, 0);
    const sunday = usual.body.days.find((d) => d.day === "Sunday");
    assert.equal(sunday.transitions[0].gapMinutes, 5);
    assert.ok(sunday.transitions[0].stepfree.minutes >= sunday.transitions[0].walk.minutes);

    const stepFree = await call("GET", `/api/accessibility/schedule-check?student=${s._id}&mode=stepfree`, ADV);
    assert.equal(stepFree.body.summary.closedRooms, 1);
    assert.equal(stepFree.body.days.find((d) => d.day === "Tuesday").slots[0].stepFree, false);
  });

  test("an approved arrangement switches the check to step-free by itself, and only the right people can look", async () => {
    const s = await User.findOne({ email: mail("b") });
    const mine = await call("GET", "/api/accessibility/schedule-check", mail("b"));
    assert.equal(mine.body.mode, "stepfree");
    assert.equal(mine.body.modeReason, "arrangement");
    assert.equal((await call("GET", `/api/accessibility/schedule-check?student=${s._id}`, mail("c"))).status, 404);
    assert.equal((await call("GET", `/api/accessibility/schedule-check?student=${s._id}`, ADV2)).status, 404);
  });

  let exam;
  test("the Coordinator creates an exam and every student of the course gets a seat", async () => {
    assert.equal((await call("POST", "/api/exams", mail("a"), {})).status, 403);
    assert.equal((await call("POST", "/api/exams", COORD, { course: course._id, kind: "Final", date: iso(-3), startTime: "10:00", endTime: "12:00" })).body.error.code, "INVALID_DATE");
    assert.equal((await call("POST", "/api/exams", COORD, { course: course._id, kind: "Final", date: iso(10), startTime: "12:00", endTime: "10:00" })).body.error.code, "INVALID_TIME");
    const made = await call("POST", "/api/exams", COORD, { course: course._id, kind: "Final", date: iso(10), startTime: "10:00", endTime: "12:00" });
    assert.equal(made.status, 200);
    assert.equal(made.body.seats, 4);
    assert.equal(made.body.enrolled, 5);
    exam = made.body.id;
    assert.equal((await call("POST", "/api/exams", COORD, { course: course._id, kind: "Final", date: iso(11), startTime: "10:00", endTime: "12:00" })).body.error.code, "ALREADY_EXISTS");
    assert.equal((await call("GET", "/api/exams/courses", COORD)).body.courses[0].students, 5);
  });

  test("a student can only choose a gate open to students", async () => {
    assert.equal((await call("POST", `/api/exams/mine/${exam}/gate`, mail("a"), { gate: "7" })).body.error.code, "INVALID_GATE");
    for (const [n, gate] of [["a", "1"], ["b", "1"], ["c", "3"], ["d", "4"]]) {
      const r = await call("POST", `/api/exams/mine/${exam}/gate`, mail(n), { gate });
      assert.equal(r.body.gate, gate);
      assert.equal(r.body.status, "gate-chosen");
    }
    // a student with no approved arrangement is not part of the placement
    assert.equal((await call("POST", `/api/exams/mine/${exam}/gate`, mail("e"), { gate: "1" })).body.error.code, "NOT_ELIGIBLE");
    assert.equal((await call("GET", `/api/exams/mine/${exam}`, mail("e"))).status, 404);
    assert.equal((await call("GET", "/api/exams/mine", mail("e"))).body.exams.length, 0);
    assert.equal((await call("GET", "/api/exams/mine", mail("a"))).body.exams.length, 1);
  });

  test("the suggestion respects capacity and step-free needs, and a made-up hall is ignored", async () => {
    // the assistant tries to send everyone to a hall that does not exist, then to UP1 which has steps
    setAiTestOverride(async () => ({ choices: [{ groupKey: "gate 1 · step-free", hall: "NOWHERE", reason: "x" }, { groupKey: "gate 3 · step-free", hall: "UP1", reason: "x" }] }));
    const view = await call("GET", `/api/exams/${exam}/placement`, COORD);
    assert.equal(view.body.summary.seats, 4);
    assert.equal(view.body.summary.others, 1);
    assert.equal(view.body.seats.length, 4);
    const bId = (await User.findOne({ email: mail("b") }))._id;
    const sug = await call("POST", `/api/exams/${exam}/suggest`, COORD, {});
    assert.equal(sug.status, 200);
    const forB = sug.body.assignments.find((a) => a.student === String(bId));
    assert.ok(forB, "student b is placed");
    assert.notEqual(forB.hall, "NOWHERE");
    assert.notEqual(forB.hall, "UP1");
    // nobody goes over a hall's capacity: EH1 holds 2, EH2 holds 1, EH3 holds 1, and the other halls are lecture halls
    const perHall = {};
    for (const a of sug.body.assignments) perHall[a.hall] = (perHall[a.hall] ?? 0) + 1;
    assert.ok((perHall.EH1 ?? 0) <= 2 && (perHall.EH2 ?? 0) <= 1 && (perHall.EH3 ?? 0) <= 1);
    assert.equal(sug.body.agent.name, "Mazen");
    assert.equal(sug.body.usedAgent, true);
  });

  test("without the assistant the nearest hall is used, and applying checks everything", async () => {
    resetAiTestOverride();
    delete process.env.GEMINI_API_KEY;
    delete process.env.ANTHROPIC_API_KEY;
    const sug = await call("POST", `/api/exams/${exam}/suggest`, COORD, {});
    assert.equal(sug.body.usedAgent, false);
    assert.equal(sug.body.assignments.length, 4);

    const bId = String((await User.findOne({ email: mail("b") }))._id);
    const aId = String((await User.findOne({ email: mail("a") }))._id);
    // a step-free student cannot be put in a hall with stairs, and a student without a gate cannot be placed
    assert.equal((await call("POST", `/api/exams/${exam}/apply`, COORD, { assignments: [{ student: bId, hall: "UP1" }] })).body.error.code, "NOT_STEP_FREE");
    const eId = String((await User.findOne({ email: mail("e") }))._id);
    assert.equal((await call("POST", `/api/exams/${exam}/apply`, COORD, { assignments: [{ student: eId, hall: "EH1" }] })).body.error.code, "NOT_ELIGIBLE");
    // one bad line applies nothing at all
    const bad = await call("POST", `/api/exams/${exam}/apply`, COORD, { assignments: [...sug.body.assignments.slice(0, 1), { student: bId, hall: "UP1" }] });
    assert.equal(bad.status, 409);
    assert.equal(await ExamSeat.countDocuments({ exam, hall: { $ne: null } }), 0);
    // a hall cannot be over-filled
    const over = await call("POST", `/api/exams/${exam}/apply`, COORD, { assignments: [{ student: aId, hall: "EH2" }, { student: bId, hall: "EH2" }] });
    assert.equal(over.body.error.code, "HALL_FULL");

    const ok = await call("POST", `/api/exams/${exam}/apply`, COORD, { assignments: sug.body.assignments });
    assert.equal(ok.status, 200);
    assert.equal(ok.body.summary.placed, 4);
    // the student now sees the hall and a route, and can no longer change the gate
    const seen = await call("GET", `/api/exams/mine/${exam}`, mail("b"));
    assert.equal(seen.body.status, "placed");
    assert.equal(seen.body.stepFree, true);
    assert.equal(seen.body.route.ok, true);
    assert.equal((await call("POST", `/api/exams/mine/${exam}/gate`, mail("b"), { gate: "3" })).body.error.code, "ALREADY_PLACED");
    // the Coordinator can take a placement back
    assert.equal((await call("POST", `/api/exams/${exam}/clear`, COORD, { student: bId })).body.summary.placed, 3);
  });

  test("cross attendance is only for normal students; advising students are looked after by their advisor", async () => {
    const advising = await call("GET", "/api/accessibility/cross", mail("a"));
    assert.equal(advising.body.eligible, false);
    assert.equal(advising.body.reason, "advisor");
    const item = (await call("GET", "/api/accessibility/schedule-check", mail("a"))).body;
    assert.ok(item.days.length > 0);
    assert.equal((await call("POST", "/api/accessibility/cross", mail("a"), { slot: String((await Slot.findOne({ groupNumber: 2 }))._id), altSlot: String((await Slot.findOne({ groupNumber: 6 }))._id) })).status, 403);
    // from here on a and b are normal students
    await User.updateMany({ email: { $in: [mail("a"), mail("b")] } }, { studentType: "normal" });
  });

  test("cross attendance offers only same-instructor groups with a free seat that really fix the problem", async () => {
    const plan = await call("GET", "/api/accessibility/cross", mail("a"));
    assert.equal(plan.status, 200);
    assert.equal(plan.body.eligible, true);
    const item = plan.body.items.find((i) => i.slot.room === "T5");
    assert.ok(item, "the class after the too-short break is flagged");
    const offered = item.options.map((o) => o.slot.groupNumber);
    assert.ok(offered.includes(6));
    assert.ok(!offered.includes(7), "another instructor");
    assert.ok(!offered.includes(8), "no free seat");
    assert.ok(!offered.includes(2), "not the group the student is in");
    const none = await call("GET", "/api/accessibility/cross", mail("e"));
    assert.equal(none.body.eligible, false);
  });

  test("a student moves to the other group, the check follows, and it can be undone", async () => {
    const plan = await call("GET", "/api/accessibility/cross", mail("a"));
    const item = plan.body.items.find((i) => i.slot.room === "T5");
    const bad = await call("POST", "/api/accessibility/cross", mail("a"), { slot: item.slot.id, altSlot: String((await Slot.findOne({ groupNumber: 7 }))._id) });
    assert.equal(bad.status, 409);
    const forbidden = await call("POST", "/api/accessibility/cross", COORD, { slot: item.slot.id, altSlot: item.options.find((o) => o.slot.groupNumber === 6).slot.id });
    assert.equal(forbidden.status, 403);
    const ok = await call("POST", "/api/accessibility/cross", mail("a"), { slot: item.slot.id, altSlot: item.options.find((o) => o.slot.groupNumber === 6).slot.id });
    assert.equal(ok.status, 200);
    const check = await call("GET", "/api/accessibility/schedule-check", mail("a"));
    assert.equal(check.body.summary.short, 0);
    assert.ok(check.body.days.flatMap((d) => d.slots).some((s) => s.crossId && s.replacesGroup === 2));
    assert.equal((await call("GET", "/api/accessibility/cross", mail("a"))).body.active.length, 1);
    // another student sees nothing of it
    assert.equal((await call("GET", "/api/accessibility/schedule-check", mail("b"))).body.summary.short, 1);
    assert.equal((await call("POST", `/api/accessibility/cross/${ok.body.id}/cancel`, mail("b"))).status, 404);
    assert.equal((await call("POST", `/api/accessibility/cross/${ok.body.id}/cancel`, mail("a"))).status, 200);
    assert.equal((await call("GET", "/api/accessibility/schedule-check", mail("a"))).body.summary.short, 1);
  });

  test("Kairos proposes plans built by the server and its choice must be one of them", async () => {
    setAiTestOverride(async () => ({ best: 99, reason: "x", headlines: ["one"] }));
    const e = await User.findOne({ email: mail("e") });
    assert.equal((await call("GET", "/api/accessibility/plan", mail("e"))).status, 403, "students do not see the planner");
    // a normal student is planned by the Coordinator only
    const a = await User.findOne({ email: mail("a") });
    assert.equal((await call("GET", `/api/accessibility/plan?student=${a._id}`, ADV)).status, 404);
    assert.equal((await call("GET", `/api/accessibility/plan?student=${a._id}`, COORD)).status, 200);
    assert.equal((await call("GET", `/api/accessibility/plan?student=${e._id}`, ADV2)).status, 404, "another advisor's student");
    const r = await call("GET", `/api/accessibility/plan?student=${e._id}`, ADV);
    assert.equal(r.status, 200);
    assert.equal(r.body.agent.name, "Kairos");
    if (r.body.plans.length) assert.ok(r.body.best >= 0 && r.body.best < r.body.plans.length);
    resetAiTestOverride();
  });
});
