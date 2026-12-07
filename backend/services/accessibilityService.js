import AcademicTerm from "../models/AcademicTerm.js";
import AccommodationRequest from "../models/AccommodationRequest.js";
import CampusMap from "../models/CampusMap.js";
import "../models/Course.js";
import Room from "../models/Room.js";
import "../models/Slot.js";
import StudentSchedule from "../models/StudentSchedule.js";
import User from "../models/User.js";
import { CampusError } from "./campusService.js";
import { findRoute } from "./campusRouting.js";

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

export async function scheduleCheck(user, studentId, requestedMode) {
  const id = studentId || user._id;
  if (!(await canSee(user, id))) throw new CampusError(404, "NOT_FOUND", "That student does not exist.");
  const student = await User.findById(id).select("fullName studentId").lean();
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

  const schedule = term ? await StudentSchedule.findOne({ student: id, term: term._id }).populate({ path: "slots", populate: { path: "course", select: "code name" } }).lean() : null;
  const byCode = new Map(rooms.map((r) => [r.code, r]));
  const slots = (schedule?.slots ?? []).map((s) => {
    const code = roomCode(s.room);
    const room = byCode.get(code);
    return { id: String(s._id), day: s.day, startTime: s.startTime, endTime: s.endTime, type: s.type, groupNumber: s.groupNumber, courseCode: s.course?.code ?? "", courseName: s.course?.name ?? "", instructor: s.instructor ?? "", room: code, building: room?.building ?? null, floor: room?.floor ?? null, stepFree: room ? room.floor === 0 || room.liftAccess : null };
  });

  const problems = [];
  const days = DAYS.map((day) => {
    const list = slots.filter((s) => s.day === day).sort((a, b) => a.startTime.localeCompare(b.startTime));
    const transitions = [];
    for (let i = 1; i < list.length; i += 1) {
      const a = list[i - 1];
      const b = list[i];
      const gap = minutes(b.startTime) - minutes(a.endTime);
      const walk = a.room === b.room ? { ok: true, seconds: 0, minutes: 0, meters: 0, points: [] } : findRoute(map, rooms, `room:${a.room}`, `room:${b.room}`, "walk");
      const stepfree = a.room === b.room ? walk : findRoute(map, rooms, `room:${a.room}`, `room:${b.room}`, "stepfree");
      const shown = mode === "stepfree" ? stepfree : walk;
      const status = a.room === b.room ? "ok" : judgeTransition(shown, gap);
      const slim = (r) => (r.ok ? { ok: true, minutes: r.minutes, meters: r.meters, seconds: r.seconds } : { ok: false, reason: r.reason });
      transitions.push({ from: a.id, to: b.id, fromRoom: a.room, toRoom: b.room, gapMinutes: gap, walk: slim(walk), stepfree: slim(stepfree), status, points: shown.ok ? shown.points : [] });
      if (status === "short" || status === "blocked") problems.push({ type: "gap", day, from: `${a.courseCode} ${a.type}`, to: `${b.courseCode} ${b.type}`, status });
    }
    return { day, slots: list, transitions };
  }).filter((d) => d.slots.length > 0);

  const closed = mode === "stepfree" ? slots.filter((s) => s.stepFree === false) : [];
  closed.forEach((s) => problems.push({ type: "room", day: s.day, room: s.room, course: `${s.courseCode} ${s.type}` }));
  const all = days.flatMap((d) => d.transitions);
  return {
    student: { id: String(student._id), name: student.fullName, studentId: student.studentId },
    mode,
    modeReason: requestedMode ? "chosen" : needsStepFree ? "arrangement" : "usual",
    arrangement: arrangements.length ? arrangements.map((a) => ({ kind: a.kind, needs: a.needs, from: a.startDate, to: a.endDate })) : [],
    days,
    summary: { classes: slots.length, breaks: all.length, ok: all.filter((t) => t.status === "ok").length, tight: all.filter((t) => t.status === "tight").length, short: all.filter((t) => ["short", "blocked"].includes(t.status)).length, closedRooms: closed.length, problems: problems.length },
  };
}
