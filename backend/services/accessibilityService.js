import mongoose from "mongoose";

import CrossAttendance from "../models/CrossAttendance.js";
import Slot from "../models/Slot.js";
import AcademicTerm from "../models/AcademicTerm.js";
import AccommodationRequest from "../models/AccommodationRequest.js";
import CampusMap from "../models/CampusMap.js";
import "../models/Course.js";
import Room from "../models/Room.js";
import StudentSchedule from "../models/StudentSchedule.js";
import User from "../models/User.js";
import { CampusError } from "./campusService.js";
import { findRoute } from "./campusRouting.js";
import { createNotification, notifyRole } from "./notificationService.js";

/*
| Accessibility feature, step 3: can a student really get from one class to the next?
| For each day the rooms are put in order, and the time needed to get from one room to the next (stairs avoided
| for someone who needs step-free routes, lift waiting included) is compared with the break between the two classes.
*/

const DAYS = ["Saturday", "Sunday", "Monday", "Tuesday", "Wednesday", "Thursday"];
const BUFFER_SECONDS = 180; // time to find the door and settle in
const minutes = (hhmm) => Number(hhmm.slice(0, 2)) * 60 + Number(hhmm.slice(3));
export const roomCode = (text) => String(text).split(" (group")[0].trim();

// How comfortable a break is: ok, tight (it can be done but with no time to spare), short (not enough time), blocked (no way to get there)
export function judgeTransition(route, gapMinutes) {
  if (!route.ok) return "blocked";
  const need = route.seconds + BUFFER_SECONDS;
  if (need <= gapMinutes * 60) return gapMinutes * 60 - need < 120 ? "tight" : "ok";
  return route.seconds <= gapMinutes * 60 ? "tight" : "short";
}

async function canSee(user, studentId) {
  if (user.role === "student") return String(user._id) === String(studentId);
  if (user.role === "coordinator" || user.role === "administrator") return true;
  if (user.role === "advisor") return (await User.exists({ _id: studentId, assignedAdvisor: user._id })) !== null;
  return false;
}


const slim = (r) => (r.ok ? { ok: true, minutes: r.minutes, meters: r.meters, seconds: r.seconds } : { ok: false, reason: r.reason });

// Everything the checks need about one student: the map, the mode, and their classes (cross attendance replaces the registered group)
async function loadContext(user, studentId, requestedMode) {
  const id = studentId || user._id;
  if (!(await canSee(user, id))) throw new CampusError(404, "NOT_FOUND", "That student does not exist.");
  const student = await User.findById(id).select("fullName studentId studentType").lean();
  if (!student) throw new CampusError(404, "NOT_FOUND", "That student does not exist.");
  const [map, rooms, term] = await Promise.all([
    CampusMap.findOne({ name: "GUC campus" }).lean(),
    Room.find().lean(),
    AcademicTerm.findOne({ termStart: { $lte: new Date() }, termEnd: { $gte: new Date() } }).sort({ termStart: -1 }).lean(),
  ]);
  if (!map) throw new CampusError(404, "NO_MAP", "The campus map has not been loaded yet.");
  const arrangements = await AccommodationRequest.find({ student: id, status: "Approved", endDate: { $gte: new Date() } }).select("needs kind startDate endDate").lean();
  const needsStepFree = arrangements.some((a) => a.needs.includes("stepFree") || a.needs.includes("lift"));
  const mode = ["walk", "stepfree"].includes(requestedMode) ? requestedMode : needsStepFree ? "stepfree" : "walk";
  const byCode = new Map(rooms.map((r) => [r.code, r]));
  const view = (s, extra = {}) => {
    const code = roomCode(s.room);
    const room = byCode.get(code);
    return { id: String(s._id), course: String(s.course?._id ?? s.course), day: s.day, startTime: s.startTime, endTime: s.endTime, type: s.type, groupNumber: s.groupNumber, lectureGroup: s.lectureGroup ?? null, courseCode: s.course?.code ?? "", courseName: s.course?.name ?? "", instructor: s.instructor ?? "", room: code, building: room?.building ?? null, floor: room?.floor ?? null, stepFree: room ? room.floor === 0 || room.liftAccess : null, ...extra };
  };
  const schedule = term ? await StudentSchedule.findOne({ student: id, term: term._id }).populate({ path: "slots", populate: { path: "course", select: "code name" } }).lean() : null;
  const cross = await CrossAttendance.find({ student: id, status: "Active", endDate: { $gte: new Date() } }).populate({ path: "altSlot", populate: { path: "course", select: "code name" } }).lean();
  const replaced = new Map(cross.map((c) => [String(c.slot), c]));
  const registered = (schedule?.slots ?? []).map((s) => view(s));
  const slots = (schedule?.slots ?? []).map((s) => {
    const c = replaced.get(String(s._id));
    if (!c?.altSlot) return view(s);
    return view(c.altSlot, { crossId: String(c._id), replacesGroup: s.groupNumber, ownRoom: roomCode(s.room), ownDay: s.day, ownStart: s.startTime, ownSlot: String(s._id), crossUntil: c.endDate });
  });
  return { id, student, map, rooms, term, mode, arrangements, needsStepFree, slots, registered, cross, view, byCode, memo: new Map() };
}

// Time to walk between two rooms, remembered so that trying many what-if schedules stays quick
function walkBetween(ctx, a, b, mode) {
  const key = `${a}|${b}|${mode}`;
  if (!ctx.memo.has(key)) ctx.memo.set(key, a === b ? { ok: true, seconds: 0, minutes: 0, meters: 0, points: [] } : findRoute(ctx.map, ctx.rooms, `room:${a}`, `room:${b}`, mode));
  return ctx.memo.get(key);
}

// Looks at a list of classes day by day: every break between two classes, and every room the student cannot enter
function evaluate(ctx, slots, mode = ctx.mode) {
  const problems = [];
  let idle = 0;
  let walkMinutes = 0;
  const days = DAYS.map((day) => {
    const list = slots.filter((s) => s.day === day).sort((x, y) => x.startTime.localeCompare(y.startTime));
    const transitions = [];
    for (let i = 1; i < list.length; i += 1) {
      const a = list[i - 1];
      const b = list[i];
      const gap = minutes(b.startTime) - minutes(a.endTime);
      const walk = walkBetween(ctx, a.room, b.room, "walk");
      const stepfree = walkBetween(ctx, a.room, b.room, "stepfree");
      const shown = mode === "stepfree" ? stepfree : walk;
      // a room that cannot be entered is reported once, as a room problem, not again for every walk towards it
      const closedEnd = mode === "stepfree" && (a.stepFree === false || b.stepFree === false);
      const status = a.room === b.room ? "ok" : judgeTransition(shown, gap);
      if (gap > 0) idle += gap;
      if (shown.ok) walkMinutes += shown.minutes;
      transitions.push({ from: a.id, to: b.id, closedEnd, fromRoom: a.room, toRoom: b.room, gapMinutes: gap, walk: slim(walk), stepfree: slim(stepfree), status, points: shown.ok ? shown.points : [] });
      if (!closedEnd && (status === "short" || status === "blocked")) problems.push({ type: "gap", day, from: `${a.courseCode} ${a.type}`, to: `${b.courseCode} ${b.type}`, fromId: a.id, toId: b.id, status });
    }
    return { day, slots: list, transitions };
  }).filter((d) => d.slots.length > 0);
  const closed = mode === "stepfree" ? slots.filter((s) => s.stepFree === false) : [];
  closed.forEach((s) => problems.push({ type: "room", day: s.day, room: s.room, course: `${s.courseCode} ${s.type}`, slotId: s.id }));
  const all = days.flatMap((d) => d.transitions);
  return { days, problems, closed, metrics: { classes: slots.length, breaks: all.length, ok: all.filter((t) => t.status === "ok").length, tight: all.filter((t) => t.status === "tight").length, short: all.filter((t) => !t.closedEnd && ["short", "blocked"].includes(t.status)).length, closedRooms: closed.length, problems: problems.length, idleMinutes: idle, campusDays: days.length, walkMinutes } };
}

export async function scheduleCheck(user, studentId, requestedMode) {
  const ctx = await loadContext(user, studentId, requestedMode);
  const ev = evaluate(ctx, ctx.slots);
  const { metrics } = ev;
  return {
    student: { id: String(ctx.student._id), name: ctx.student.fullName, studentId: ctx.student.studentId },
    mode: ctx.mode,
    modeReason: requestedMode ? "chosen" : ctx.needsStepFree ? "arrangement" : "usual",
    arrangement: ctx.arrangements.length ? ctx.arrangements.map((a) => ({ kind: a.kind, needs: a.needs, from: a.startDate, to: a.endDate })) : [],
    days: ev.days,
    problemList: ev.problems,
    summary: { classes: metrics.classes, breaks: metrics.breaks, ok: metrics.ok, tight: metrics.tight, short: metrics.short, closedRooms: metrics.closedRooms, problems: metrics.problems },
  };
}

/* ------------------------------------------------------------------------------------ cross attendance */

async function guestCounts(slotIds) {
  const rows = await CrossAttendance.aggregate([{ $match: { altSlot: { $in: slotIds }, status: "Active", endDate: { $gte: new Date() } } }, { $group: { _id: "$altSlot", n: { $sum: 1 } } }]);
  return new Map(rows.map((r) => [String(r._id), r.n]));
}

// The classes that cause trouble, each with the groups taught by the same instructor that would fix it
async function findCrossOptions(ctx) {
  const base = evaluate(ctx, ctx.slots);
  const troubled = new Map();
  for (const p of base.problems) {
    for (const id of p.type === "room" ? [p.slotId] : [p.fromId, p.toId]) {
      const s = ctx.slots.find((x) => x.id === id);
      if (!s || s.crossId) continue; // a class that is already moved cannot be moved again
      if (!troubled.has(id)) troubled.set(id, { slot: s, reasons: [] });
      troubled.get(id).reasons.push(p);
    }
  }
  const out = [];
  for (const { slot, reasons } of troubled.values()) {
    const own = ctx.registered.find((r) => r.id === slot.id);
    const pool = await Slot.find({ term: ctx.term._id, course: slot.course, type: slot.type, instructor: slot.instructor, _id: { $ne: slot.id } }).populate("course", "code name").lean();
    const guests = await guestCounts(pool.map((p) => p._id));
    const options = [];
    for (const alt of pool) {
      if (!alt.instructor || alt.instructor !== slot.instructor || alt.groupNumber === slot.groupNumber) continue;
      const left = alt.maxCapacity - alt.assignedCount - (guests.get(String(alt._id)) ?? 0);
      if (left <= 0) continue;
      const v = ctx.view(alt);
      const trial = evaluate(ctx, ctx.slots.map((x) => (x.id === slot.id ? v : x)));
      if (trial.metrics.problems >= base.metrics.problems) continue;
      options.push({ slot: v, remaining: left, problemsAfter: trial.metrics.problems, tightAfter: trial.metrics.tight, idleMinutes: trial.metrics.idleMinutes });
    }
    options.sort((a, b) => a.problemsAfter - b.problemsAfter || a.tightAfter - b.tightAfter || a.idleMinutes - b.idleMinutes);
    out.push({ slot: own ?? slot, reasons: reasons.map((r) => (r.type === "room" ? `${r.room} cannot be reached without stairs` : r.status === "blocked" ? `No way to reach ${r.to} from ${r.from}` : `Not enough time between ${r.from} and ${r.to}`)), options: options.slice(0, 5) });
  }
  return { base, items: out };
}

async function currentArrangement(ctx) {
  const now = new Date();
  return AccommodationRequest.findOne({ student: ctx.id, status: "Approved", startDate: { $lte: now }, endDate: { $gte: now } }).sort({ endDate: -1 }).lean();
}

export async function crossPlan(user, studentId) {
  const ctx = await loadContext(user, studentId, "");
  // Advising students are looked after by their advisor, who already weighs the walking distance. Only normal students can move to another group.
  if (ctx.student.studentType !== "normal") return { eligible: false, reason: "advisor", items: [], active: [] };
  const arrangement = await currentArrangement(ctx);
  if (!arrangement) return { eligible: false, items: [], active: [] };
  const { items } = await findCrossOptions(ctx);
  const active = ctx.cross.map((c) => ({ id: String(c._id), course: c.altSlot?.course?.code ?? "", type: c.altSlot?.type ?? "", instructor: c.instructor, group: c.altSlot?.groupNumber, day: c.altSlot?.day, startTime: c.altSlot?.startTime, endTime: c.altSlot?.endTime, room: c.altSlot ? roomCode(c.altSlot.room) : "", until: c.endDate, replaces: ctx.slots.find((s) => s.crossId === String(c._id))?.replacesGroup ?? null }));
  return { eligible: true, until: arrangement.endDate, items, active };
}

export async function startCross(user, body) {
  if (user.role !== "student") throw new CampusError(403, "FORBIDDEN", "Only the student can ask to attend another group.");
  const ctx = await loadContext(user, user._id, "");
  if (ctx.student.studentType !== "normal") throw new CampusError(403, "FORBIDDEN", "Your advisor looks after your classes.");
  const arrangement = await currentArrangement(ctx);
  if (!arrangement) throw new CampusError(409, "NO_ARRANGEMENT", "You need an approved arrangement that is in force today.");
  const { items } = await findCrossOptions(ctx);
  const item = items.find((i) => i.slot.id === String(body.slot));
  const option = item?.options.find((o) => o.slot.id === String(body.altSlot));
  if (!option) throw new CampusError(409, "NOT_AVAILABLE", "That group can no longer be used. Please look at the options again.");
  const own = item.slot;
  const record = await CrossAttendance.create({ student: user._id, request: arrangement._id, slot: own.id, altSlot: option.slot.id, course: own.course, instructor: own.instructor, why: item.reasons.join("; ").slice(0, 300), startDate: new Date(), endDate: arrangement.endDate });
  const text = `${user.fullName ?? "A student"} attends ${own.courseCode} ${own.type} group ${option.slot.groupNumber} (${option.slot.day} ${option.slot.startTime}) instead of group ${own.groupNumber}, with the same instructor, until ${arrangement.endDate.toISOString().slice(0, 10)}.`;
  await createNotification({ recipient: user._id, title: "You will attend another group", message: `For the length of your arrangement you attend ${own.courseCode} ${own.type} group ${option.slot.groupNumber} on ${option.slot.day} at ${option.slot.startTime} in ${option.slot.room}, with ${own.instructor}.`, type: "crossAttendance", link: "/accessibility/schedule" });
  await notifyRole("coordinator", { title: "Student moved to another group for a while", message: text, type: "crossAttendance", link: "/accommodations/review" }).catch(() => {});
  return { id: String(record._id) };
}

export async function cancelCross(user, id) {
  const record = mongoose.isValidObjectId(id) ? await CrossAttendance.findById(id) : null;
  const mine = record && String(record.student) === String(user._id);
  if (!record || record.status !== "Active" || !(mine || ["coordinator", "administrator"].includes(user.role))) throw new CampusError(404, "NOT_FOUND", "That arrangement does not exist.");
  record.status = "Cancelled";
  record.cancelledBy = user._id;
  record.cancelledAt = new Date();
  await record.save();
  if (!mine) await createNotification({ recipient: record.student, title: "Your temporary group was cancelled", message: "You attend your registered group again.", type: "crossAttendance", link: "/accessibility/schedule" });
  return { ok: true };
}

/* ------------------------------------------------------------------------------------ Kairos's plans */

const WEIGHTS = {
  safe: { label: "Safest walks", problem: 1000, tight: 120, idle: 0.5, day: 5, walk: 2 },
  compact: { label: "Fewest days on campus", problem: 1000, tight: 60, idle: 2, day: 90, walk: 1 },
  relaxed: { label: "Least waiting between classes", problem: 1000, tight: 60, idle: 3, day: 15, walk: 1 },
};
const scoreOf = (m, w) => m.problems * w.problem + m.tight * w.tight + m.idleMinutes * w.idle + m.campusDays * w.day + m.walkMinutes * w.walk;

// Local search: move one tutorial or lab at a time to the group that improves the score, until nothing improves
async function search(ctx, movable, pools, w) {
  let current = ctx.slots.slice();
  let best = scoreOf(evaluate(ctx, current).metrics, w);
  for (let pass = 0; pass < 6; pass += 1) {
    let improved = false;
    for (const own of movable) {
      const at = current.findIndex((s) => s.course === own.course && s.type === own.type);
      for (const alt of pools.get(`${own.course}|${own.type}`) ?? []) {
        if (alt.id === current[at].id) continue;
        const trial = current.slice();
        trial[at] = alt;
        const sc = scoreOf(evaluate(ctx, trial).metrics, w);
        if (sc < best - 0.01) { best = sc; current = trial; improved = true; }
      }
    }
    if (!improved) break;
  }
  return current;
}

// Builds a few different plans from the student's own tutorials and labs (same course, same lecture group, a free seat)
export async function buildPlans(user, studentId) {
  const ctx = await loadContext(user, studentId, "");
  // The Coordinator plans the schedules of normal students; an advisor plans only their own advising students
  if (user.role === "advisor" && ctx.student.studentType === "normal") throw new CampusError(404, "NOT_FOUND", "That student does not exist.");
  const base = evaluate(ctx, ctx.slots);
  const movable = ctx.slots.filter((s) => ["Tutorial", "Lab"].includes(s.type) && !s.crossId);
  const pools = new Map();
  for (const own of movable) {
    const found = await Slot.find({ term: ctx.term._id, course: own.course, type: own.type, lectureGroup: own.lectureGroup }).populate("course", "code name").lean();
    pools.set(`${own.course}|${own.type}`, found.filter((f) => f.maxCapacity - f.assignedCount > 0 || String(f._id) === own.id).map((f) => ctx.view(f)));
  }
  const plans = [];
  for (const [key, w] of Object.entries(WEIGHTS)) {
    const result = await search(ctx, movable, pools, w);
    const changes = result.map((s, i) => (s.id !== ctx.slots[i].id ? { course: s.courseCode, type: s.type, from: ctx.slots[i], to: s } : null)).filter(Boolean);
    const m = evaluate(ctx, result).metrics;
    const sig = changes.map((c) => c.to.id).sort().join(",");
    if (!changes.length || plans.some((p) => p.sig === sig)) continue;
    plans.push({ key, label: w.label, sig, changes: changes.map((c) => ({ course: c.course, type: c.type, from: pick(c.from), to: pick(c.to) })), after: m });
  }
  return { mode: ctx.mode, needsStepFree: ctx.needsStepFree, student: { id: String(ctx.student._id), name: ctx.student.fullName }, before: base.metrics, plans, current: ctx.slots.length };
}
const pick = (s) => (s ? { day: s.day, startTime: s.startTime, endTime: s.endTime, room: s.room, groupNumber: s.groupNumber, instructor: s.instructor } : null);
