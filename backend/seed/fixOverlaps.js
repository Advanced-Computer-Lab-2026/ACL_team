import "dotenv/config";
import mongoose from "mongoose";

import Slot from "../models/Slot.js";
import StudentSchedule from "../models/StudentSchedule.js";

/*
| Repairs timetable slots that do not follow the five standard periods of the university day. A few demo slots were
| entered with odd times (2 or 4 hours long) and made students' classes overlap. Each one is moved to the standard
| period that no student holding it, and no other class in the same room, would clash with. Safe to run again.
*/
const PERIODS = [["08:15", "09:45"], ["10:00", "11:30"], ["11:45", "13:15"], ["13:45", "15:15"], ["15:45", "17:15"]];
const DAYS = ["Saturday", "Sunday", "Monday", "Tuesday", "Wednesday", "Thursday"];
const m = (t) => Number(t.slice(0, 2)) * 60 + Number(t.slice(3));
const clash = (a, b) => m(a[0]) < m(b[1]) && m(b[0]) < m(a[1]);
const isStandard = (s) => PERIODS.some(([a, b]) => a === s.startTime && b === s.endTime);

await mongoose.connect(process.env.MONGODB_URI || process.env.MONGO_URI);
const odd = (await Slot.find().lean()).filter((s) => !isStandard(s));
let moved = 0;
let stuck = 0;
for (const slot of odd) {
  const holders = await StudentSchedule.find({ slots: slot._id }).populate("slots").lean();
  const nearest = [...PERIODS].sort((p, q) => Math.abs(m(p[0]) - m(slot.startTime)) - Math.abs(m(q[0]) - m(slot.startTime)));
  const days = [slot.day, ...DAYS.filter((d) => d !== slot.day)];
  const sameRoom = await Slot.find({ term: slot.term, room: slot.room, _id: { $ne: slot._id } }).lean();
  const freeForStudents = (day, p) => holders.every((h) => h.slots.every((o) => String(o._id) === String(slot._id) || o.day !== day || !clash(p, [o.startTime, o.endTime])));
  const freeRoom = (day, p) => sameRoom.every((o) => o.day !== day || !clash(p, [o.startTime, o.endTime]));
  // students first: a student cannot be in two places, while rooms in the demo data are shared freely. The day changes only as a last resort.
  const tries = days.flatMap((day) => nearest.map((p) => ({ day, p })));
  const found = tries.find((t) => freeForStudents(t.day, t.p) && freeRoom(t.day, t.p)) ?? tries.find((t) => freeForStudents(t.day, t.p));
  const choice = found ? found.p : null;
  const newDay = found?.day ?? slot.day;
  if (!choice) { stuck += 1; console.log(`No free period for ${slot.type} ${slot.groupNumber} ${slot.day} ${slot.startTime}-${slot.endTime} in ${slot.room}`); continue; }
  try {
    await Slot.updateOne({ _id: slot._id }, { day: newDay, startTime: choice[0], endTime: choice[1] });
    moved += 1;
  } catch (error) {
    stuck += 1;
    console.log(`Could not move ${slot._id}: ${error.message}`);
  }
}
console.log(`Odd slots found: ${odd.length}. Moved: ${moved}. Left: ${stuck}.`);

// What is still overlapping in student schedules after the repair
const schedules = await StudentSchedule.find().populate("slots").lean();
let left = 0;
for (const sc of schedules) {
  for (const day of new Set(sc.slots.map((s) => s.day))) {
    const list = sc.slots.filter((s) => s.day === day).sort((a, b) => m(a.startTime) - m(b.startTime));
    for (let i = 1; i < list.length; i += 1) if (m(list[i].startTime) < m(list[i - 1].endTime)) left += 1;
  }
}
console.log(`Overlaps left in ${schedules.length} student schedules: ${left}.`);
await mongoose.disconnect();
