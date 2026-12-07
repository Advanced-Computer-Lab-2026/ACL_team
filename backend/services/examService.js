import mongoose from "mongoose";

import AccommodationRequest from "../models/AccommodationRequest.js";
import AcademicTerm from "../models/AcademicTerm.js";
import CampusMap from "../models/CampusMap.js";
import Course from "../models/Course.js";
import Exam, { EXAM_KINDS } from "../models/Exam.js";
import ExamSeat from "../models/ExamSeat.js";
import Room from "../models/Room.js";
import StudentSchedule from "../models/StudentSchedule.js";
import User from "../models/User.js";
import { agentCard, chooseHalls } from "./agents.js";
import { AiUnavailableError } from "./aiService.js";
import { findRoute } from "./campusRouting.js";
import { createNotification } from "./notificationService.js";

/*
| Accessibility feature, step 4: exams, the gate a student enters by, and the hall the Coordinator places them in.
| A student picks one of the gates open to students. The Coordinator then places everyone; students who need
| step-free access can only be placed in a hall they can reach without steps, and the nearest hall with room is preferred.
*/

export class ExamError extends Error {
  constructor(status, code, message) {
    super(message);
    this.status = status;
    this.code = code;
  }
}
const fail = (status, code, message) => {
  throw new ExamError(status, code, message);
};

const day = (d) => new Date(d).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" });
const minutes = (t) => Number(t.slice(0, 2)) * 60 + Number(t.slice(3));
const HALL_KINDS = ["Exam hall", "Lecture hall"];

async function campus() {
  const [map, rooms] = await Promise.all([CampusMap.findOne({ name: "GUC campus" }).lean(), Room.find().lean()]);
  if (!map) fail(404, "NO_MAP", "The campus map has not been loaded yet. Run: npm run seed:campus");
  return { map, rooms };
}

const startsAt = (exam) => {
  const d = new Date(exam.date);
  d.setHours(Number(exam.startTime.slice(0, 2)), Number(exam.startTime.slice(3)), 0, 0);
  return d;
};

/* ------------------------------------------------------------------------------------ the Coordinator's exams */

export async function enrolledCourses() {
  const term = await currentTerm();
  const rows = await StudentSchedule.aggregate([{ $match: { term: term._id } }, { $unwind: "$courses" }, { $group: { _id: "$courses", students: { $sum: 1 } } }]);
  const courses = await Course.find({ _id: { $in: rows.map((r) => r._id) } }).select("code name").sort({ code: 1 }).lean();
  const count = new Map(rows.map((r) => [String(r._id), r.students]));
  return courses.map((c) => ({ id: String(c._id), code: c.code, name: c.name, students: count.get(String(c._id)) ?? 0 }));
}

async function currentTerm() {
  const term = await AcademicTerm.findOne({ termStart: { $lte: new Date() }, termEnd: { $gte: new Date() } }).sort({ termStart: -1 }).lean();
  if (!term) fail(409, "NO_TERM", "There is no academic term running right now.");
  return term;
}

export async function createExam(user, body) {
  const term = await currentTerm();
  if (!mongoose.isValidObjectId(body.course)) fail(400, "INVALID_COURSE", "Choose the course.");
  const course = await Course.findById(body.course).lean();
  if (!course) fail(400, "INVALID_COURSE", "Choose the course.");
  if (!EXAM_KINDS.includes(body.kind)) fail(400, "INVALID_KIND", "Choose the kind of exam.");
  const date = new Date(body.date);
  if (Number.isNaN(+date)) fail(400, "INVALID_DATE", "Choose the date.");
  if (date < new Date(new Date().toDateString())) fail(400, "INVALID_DATE", "The date cannot be in the past.");
  if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(body.startTime ?? "") || !/^([01]\d|2[0-3]):[0-5]\d$/.test(body.endTime ?? "")) fail(400, "INVALID_TIME", "Choose the start and end time.");
  if (minutes(body.endTime) <= minutes(body.startTime)) fail(400, "INVALID_TIME", "The exam must end after it starts.");
  if (await Exam.exists({ course: course._id, term: term._id, kind: body.kind })) fail(409, "ALREADY_EXISTS", `${course.code} already has a ${body.kind.toLowerCase()} exam.`);

  const exam = await Exam.create({ course: course._id, term: term._id, kind: body.kind, date, startTime: body.startTime, endTime: body.endTime, createdBy: user._id });
  const students = await StudentSchedule.distinct("student", { term: term._id, courses: course._id });
  if (students.length) await ExamSeat.insertMany(students.map((s) => ({ exam: exam._id, student: s })), { ordered: false });
  const needers = await stepFreeNeeders(students, date);
  for (const s of needers) {
    await createNotification({ recipient: s, title: "New exam", message: `${course.code} ${body.kind.toLowerCase()} exam on ${day(date)}. Choose the gate you will enter by.`, type: "exam", link: `/exams/${exam._id}` });
  }
  return { id: String(exam._id), seats: needers.size, enrolled: students.length };
}

export async function listExams() {
  const exams = await Exam.find().sort({ date: 1, startTime: 1 }).populate("course", "code name").lean();
  const out = [];
  for (const e of exams) {
    const { seats } = await eligibleSeats(e);
    out.push({ id: String(e._id), course: e.course?.code, courseName: e.course?.name, kind: e.kind, date: e.date, startTime: e.startTime, endTime: e.endTime, seats: seats.length, withGate: seats.filter((x) => x.gate).length, placed: seats.filter((x) => x.hall).length });
  }
  return out;
}

// Only students with an approved medical arrangement on the day of the exam are placed by the system
async function eligibleSeats(exam) {
  const seats = await ExamSeat.find({ exam: exam._id }).lean();
  const needers = await stepFreeNeeders(seats.map((s) => s.student), exam.date);
  return { seats: seats.filter((s) => needers.has(String(s.student))), total: seats.length, needers };
}

/* ------------------------------------------------------------------------------------ halls */

// Who needs step-free access on the day of the exam: students with an approved arrangement covering that day
async function stepFreeNeeders(studentIds, date) {
  const rows = await AccommodationRequest.find({ student: { $in: studentIds }, status: "Approved", startDate: { $lte: date }, endDate: { $gte: date }, needs: { $in: ["stepFree", "lift"] } }).select("student").lean();
  return new Set(rows.map((r) => String(r.student)));
}

// Seats already taken in each hall by exams that overlap this one in time (and by this exam's own placements)
async function hallUsage(exam, excludeStudents = []) {
  const others = await Exam.find({ date: exam.date, _id: { $ne: exam._id } }).select("startTime endTime").lean();
  const overlapping = others.filter((o) => minutes(o.startTime) < minutes(exam.endTime) && minutes(exam.startTime) < minutes(o.endTime)).map((o) => o._id);
  const rows = await ExamSeat.aggregate([
    { $match: { hall: { $ne: null }, $or: [{ exam: { $in: overlapping } }, { exam: exam._id, student: { $nin: excludeStudents } }] } },
    { $group: { _id: "$hall", used: { $sum: 1 } } },
  ]);
  return new Map(rows.map((r) => [r._id, r.used]));
}

const eligible = (room, stepFree) => HALL_KINDS.includes(room.kind) && room.capacity > 0 && (!stepFree || room.floor === 0 || room.liftAccess);

// Halls a group at one gate could use, nearest first
function rank(map, rooms, gate, stepFree) {
  const mode = stepFree ? "stepfree" : "walk";
  return rooms
    .filter((r) => eligible(r, stepFree))
    .map((r) => ({ room: r, route: findRoute(map, rooms, `gate:${gate}`, `room:${r.code}`, mode) }))
    .filter((x) => x.route.ok)
    .sort((a, b) => a.route.seconds - b.route.seconds)
    .map((x) => ({ hall: x.room.code, minutes: x.route.minutes, meters: x.route.meters, capacity: x.room.capacity, building: x.room.building }));
}

/* ------------------------------------------------------------------------------------ the student */

const seatStatus = (seat) => (seat.hall ? "placed" : seat.gate ? "gate-chosen" : "gate-needed");

export async function myExams(user) {
  const seats = await ExamSeat.find({ student: user._id }).populate({ path: "exam", populate: { path: "course", select: "code name" } }).lean();
  const eligible = new Set();
  for (const s of seats) if (s.exam && (await stepFreeNeeders([user._id], s.exam.date)).has(String(user._id))) eligible.add(String(s._id));
  return seats
    .filter((s) => s.exam && eligible.has(String(s._id)))
    .map((s) => ({ id: String(s.exam._id), course: s.exam.course?.code, courseName: s.exam.course?.name, kind: s.exam.kind, date: s.exam.date, startTime: s.exam.startTime, endTime: s.exam.endTime, gate: s.gate, hall: s.hall, status: seatStatus(s), past: startsAt(s.exam) < new Date() }))
    .sort((a, b) => new Date(a.date) - new Date(b.date));
}

export async function myExam(user, examId) {
  const seat = mongoose.isValidObjectId(examId) ? await ExamSeat.findOne({ exam: examId, student: user._id }).populate({ path: "exam", populate: { path: "course", select: "code name" } }).lean() : null;
  if (!seat?.exam) fail(404, "NOT_FOUND", "That exam does not exist.");
  const needs = (await stepFreeNeeders([user._id], seat.exam.date)).has(String(user._id));
  if (!needs) fail(404, "NOT_FOUND", "That exam does not exist.");
  let route = null;
  if (seat.gate && seat.hall) {
    const { map, rooms } = await campus();
    route = findRoute(map, rooms, `gate:${seat.gate}`, `room:${seat.hall}`, needs ? "stepfree" : "walk");
  }
  return {
    id: String(seat.exam._id), course: seat.exam.course?.code, courseName: seat.exam.course?.name, kind: seat.exam.kind, date: seat.exam.date, startTime: seat.exam.startTime, endTime: seat.exam.endTime,
    gate: seat.gate, hall: seat.hall, reason: seat.reason, status: seatStatus(seat), stepFree: needs, locked: Boolean(seat.hall) || startsAt(seat.exam) < new Date(), route,
  };
}

export async function chooseGate(user, examId, gate) {
  const seat = mongoose.isValidObjectId(examId) ? await ExamSeat.findOne({ exam: examId, student: user._id }) : null;
  if (!seat) fail(404, "NOT_FOUND", "That exam does not exist.");
  const exam = await Exam.findById(examId).lean();
  if (!(await stepFreeNeeders([user._id], exam.date)).has(String(user._id))) fail(403, "NOT_ELIGIBLE", "Halls are placed only for students with an approved medical arrangement.");
  if (startsAt(exam) < new Date()) fail(409, "EXAM_STARTED", "This exam has already started.");
  if (seat.hall) fail(409, "ALREADY_PLACED", "You have already been placed in a hall. Ask the Coordinator if you need to change the gate.");
  const { map } = await campus();
  const g = map.gates.find((x) => x.code === String(gate));
  if (!g || !g.studentGate) fail(400, "INVALID_GATE", "Choose one of the gates open to students.");
  seat.gate = g.code;
  await seat.save();
  return myExam(user, examId);
}

/* ------------------------------------------------------------------------------------ the Coordinator places students */

async function seatRows(exam) {
  const { seats, needers } = await eligibleSeats(exam);
  const people = await User.find({ _id: { $in: seats.map((s) => s.student) } }).select("fullName studentId").lean();
  const name = new Map(people.map((p) => [String(p._id), p]));
  return seats
    .map((s) => ({ student: String(s.student), name: name.get(String(s.student))?.fullName ?? "Student", studentId: name.get(String(s.student))?.studentId ?? "", gate: s.gate, hall: s.hall, reason: s.reason, stepFree: needers.has(String(s.student)) }))
    .sort((a, b) => Number(b.stepFree) - Number(a.stepFree) || a.name.localeCompare(b.name));
}

export async function placementView(examId) {
  const exam = mongoose.isValidObjectId(examId) ? await Exam.findById(examId).populate("course", "code name").lean() : null;
  if (!exam) fail(404, "NOT_FOUND", "That exam does not exist.");
  const { rooms } = await campus();
  const usage = await hallUsage(exam);
  const seats = await seatRows(exam);
  const own = new Map();
  seats.forEach((s) => s.hall && own.set(s.hall, (own.get(s.hall) ?? 0) + 1));
  return {
    exam: { id: String(exam._id), course: exam.course?.code, courseName: exam.course?.name, kind: exam.kind, date: exam.date, startTime: exam.startTime, endTime: exam.endTime },
    seats,
    halls: rooms.filter((r) => HALL_KINDS.includes(r.kind)).map((r) => ({ code: r.code, kind: r.kind, building: r.building, floor: r.floor, capacity: r.capacity, used: usage.get(r.code) ?? 0, stepFree: r.floor === 0 || r.liftAccess })),
    summary: { seats: seats.length, withGate: seats.filter((s) => s.gate).length, placed: seats.filter((s) => s.hall).length, stepFree: seats.length, others: (await ExamSeat.countDocuments({ exam: exam._id })) - seats.length },
  };
}

// Proposes a hall for every student who has a gate and no hall yet. Nothing is saved until the Coordinator applies it.
export async function suggest(examId) {
  const view = await placementView(examId);
  const exam = await Exam.findById(examId).lean();
  const { map, rooms } = await campus();
  const todo = view.seats.filter((s) => s.gate && !s.hall);
  if (!todo.length) return { agent: agentCard("mazen"), usedAgent: false, groups: [], assignments: [], unplaced: [] };

  const free = new Map(view.halls.map((h) => [h.code, h.capacity - h.used]));
  const groups = new Map();
  for (const s of todo) {
    const key = `gate ${s.gate}${s.stepFree ? " · step-free" : ""}`;
    if (!groups.has(key)) groups.set(key, { key, gate: s.gate, stepFree: s.stepFree, students: [], candidates: rank(map, rooms, s.gate, s.stepFree) });
    groups.get(key).students.push(s);
  }
  const ordered = [...groups.values()].sort((a, b) => Number(b.stepFree) - Number(a.stepFree));

  // The assistant chooses a hall for each group from a short list; if it is unavailable the nearest hall is used
  let picks = new Map();
  let usedAgent = true;
  try {
    picks = await chooseHalls(ordered.map((g) => ({ key: g.key, gate: g.gate, stepFree: g.stepFree, size: g.students.length, candidates: g.candidates.slice(0, 3).map((c) => ({ hall: c.hall, minutes: c.minutes, free: free.get(c.hall) ?? 0 })) })));
  } catch (error) {
    if (!(error instanceof AiUnavailableError)) throw error;
    usedAgent = false;
  }

  const assignments = [];
  const unplaced = [];
  const summary = [];
  for (const g of ordered) {
    const preferred = picks.get(g.key);
    const order = preferred ? [g.candidates.find((c) => c.hall === preferred.hall), ...g.candidates.filter((c) => c.hall !== preferred.hall)] : g.candidates;
    const used = new Map();
    for (const s of g.students) {
      const c = order.find((x) => (free.get(x.hall) ?? 0) > 0);
      if (!c) {
        unplaced.push({ student: s.student, name: s.name, reason: "No hall has a free seat" });
        continue;
      }
      free.set(c.hall, free.get(c.hall) - 1);
      used.set(c.hall, (used.get(c.hall) ?? 0) + 1);
      const first = c.hall === preferred?.hall;
      assignments.push({ student: s.student, name: s.name, hall: c.hall, minutes: c.minutes, reason: first && preferred.reason ? preferred.reason : `${g.stepFree ? "Nearest step-free hall" : "Nearest hall"} with a free seat` });
    }
    summary.push({ key: g.key, gate: g.gate, stepFree: g.stepFree, size: g.students.length, halls: [...used].map(([hall, n]) => ({ hall, n })), reason: preferred?.reason ?? "" });
  }
  void exam;
  return { agent: agentCard("mazen"), usedAgent, groups: summary, assignments, unplaced };
}

export async function applyPlacement(user, examId, assignments) {
  const exam = mongoose.isValidObjectId(examId) ? await Exam.findById(examId).populate("course", "code").lean() : null;
  if (!exam) fail(404, "NOT_FOUND", "That exam does not exist.");
  if (!Array.isArray(assignments) || !assignments.length) fail(400, "NOTHING_TO_APPLY", "There is nothing to apply.");
  const { map, rooms } = await campus();
  const byCode = new Map(rooms.map((r) => [r.code, r]));
  const seats = new Map((await ExamSeat.find({ exam: exam._id, student: { $in: assignments.map((a) => a.student).filter(mongoose.isValidObjectId) } })).map((s) => [String(s.student), s]));
  const needers = await stepFreeNeeders([...seats.keys()], exam.date);
  const usage = await hallUsage(exam, [...seats.keys()]);
  const add = new Map();

  // Check everything first, so a bad line applies nothing
  for (const a of assignments) {
    const seat = seats.get(String(a.student));
    const hall = byCode.get(a.hall);
    if (!seat) fail(404, "NOT_FOUND", "One of the students is not in this exam.");
    if (!needers.has(String(a.student))) fail(409, "NOT_ELIGIBLE", "Halls are placed only for students with an approved medical arrangement.");
    if (!seat.gate) fail(409, "NO_GATE", "A student has not chosen a gate yet.");
    if (!hall || !HALL_KINDS.includes(hall.kind)) fail(400, "INVALID_HALL", `${a.hall} is not an exam hall.`);
    if (needers.has(String(a.student)) && !(hall.floor === 0 || hall.liftAccess)) fail(409, "NOT_STEP_FREE", `${a.hall} cannot be reached without steps, and a student needs a step-free hall.`);
    if (!findRoute(map, rooms, `gate:${seat.gate}`, `room:${a.hall}`, needers.has(String(a.student)) ? "stepfree" : "walk").ok) fail(409, "NO_ROUTE", `There is no way from gate ${seat.gate} to ${a.hall}.`);
    add.set(a.hall, (add.get(a.hall) ?? 0) + 1);
    if ((usage.get(a.hall) ?? 0) + add.get(a.hall) > hall.capacity) fail(409, "HALL_FULL", `${a.hall} would be over its capacity of ${hall.capacity}.`);
  }
  for (const a of assignments) {
    const seat = seats.get(String(a.student));
    seat.hall = a.hall;
    seat.stepFree = needers.has(String(a.student));
    seat.placedBy = user._id;
    seat.placedAt = new Date();
    seat.reason = String(a.reason ?? "").slice(0, 160) || "Chosen by the Coordinator";
    await seat.save();
    await createNotification({ recipient: seat.student, title: "Your exam hall", message: `${exam.course?.code} ${exam.kind.toLowerCase()} exam, ${day(exam.date)} at ${exam.startTime}: hall ${a.hall}. Enter by gate ${seat.gate}.`, type: "exam", link: `/exams/${exam._id}` });
  }
  return placementView(examId);
}

export async function clearHall(examId, studentId) {
  const seat = mongoose.isValidObjectId(examId) ? await ExamSeat.findOne({ exam: examId, student: studentId }) : null;
  if (!seat) fail(404, "NOT_FOUND", "That student is not in this exam.");
  seat.hall = null;
  seat.reason = "";
  await seat.save();
  return placementView(examId);
}

export async function routeFor(examId, studentId) {
  const seat = mongoose.isValidObjectId(examId) ? await ExamSeat.findOne({ exam: examId, student: studentId }).lean() : null;
  if (!seat?.gate || !seat?.hall) fail(404, "NOT_FOUND", "That student has no gate and hall yet.");
  const exam = await Exam.findById(examId).lean();
  const needs = (await stepFreeNeeders([seat.student], exam.date)).has(String(seat.student));
  const { map, rooms } = await campus();
  return { stepFree: needs, route: findRoute(map, rooms, `gate:${seat.gate}`, `room:${seat.hall}`, needs ? "stepfree" : "walk") };
}
