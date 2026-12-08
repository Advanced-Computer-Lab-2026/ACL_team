import "dotenv/config";
import mongoose from "mongoose";

import AcademicTerm from "../../models/AcademicTerm.js";
import AccommodationRequest from "../../models/AccommodationRequest.js";
import Exam from "../../models/Exam.js";
import ExamSeat from "../../models/ExamSeat.js";
import StudentSchedule from "../../models/StudentSchedule.js";
import Room from "../../models/Room.js";
import User from "../../models/User.js";
import { createExam, enrolledCourses } from "../../services/examService.js";

/*
| Demo data for the accessibility feature. Safe to run again.
|  - one student with an approved step-free arrangement (so the schedule check and the exam placement have someone to protect)
|  - a final exam for the course with the most students, with most students already having chosen a gate
*/
await mongoose.connect(process.env.MONGODB_URI || process.env.MONGO_URI);
const term = await AcademicTerm.findOne({ termStart: { $lte: new Date() }, termEnd: { $gte: new Date() } }).sort({ termStart: -1 });
const coordinator = await User.findOne({ role: "coordinator" });
const day = 86400000;

const needy = await User.findOne({ email: "youssef.samir@student.guc.edu.eg" });
if (needy && !(await AccommodationRequest.exists({ student: needy._id, requestId: "ACC-DEMO-0001" }))) {
  await AccommodationRequest.create({ requestId: "ACC-DEMO-0001", student: needy._id, term: term._id, kind: "planned", condition: "Injury or surgery", needs: ["stepFree", "lift"], details: "Demo: recovering from a leg injury, uses crutches.", startDate: term.teachingStart, endDate: term.teachingEnd, status: "Approved", awaiting: null, approvals: [{ role: "advisor", approver: needy.assignedAdvisor, decision: "approved", note: "Demo", decidedAt: new Date() }, { role: "coordinator", approver: coordinator._id, decision: "approved", note: "Demo", decidedAt: new Date() }] });
}

const [top] = (await enrolledCourses()).sort((a, b) => b.students - a.students);
let exam = await Exam.findOne({ course: top.id, term: term._id, kind: "Final" });
if (!exam) {
  const made = await createExam(coordinator, { course: top.id, kind: "Final", date: new Date(Date.now() + 14 * day).toISOString().slice(0, 10), startTime: "10:00", endTime: "12:00" });
  exam = await Exam.findById(made.id);
}
// A handful of classmates also get an approved arrangement, so the placement list has several people
const classmates = await ExamSeat.find({ exam: exam._id }).limit(9).lean();
let n = 2;
for (const c of classmates) {
  if (needy && String(c.student) === String(needy._id)) continue;
  if (await AccommodationRequest.exists({ student: c.student, term: term._id, status: "Approved" })) continue;
  const st = await User.findById(c.student);
  await AccommodationRequest.create({ requestId: `ACC-DEMO-${String(c.student).slice(-6)}`, student: c.student, term: term._id, kind: "planned", condition: (n++) % 2 ? "Injury or surgery" : "Mobility aid (wheelchair, crutches, walker)", needs: n % 3 ? ["stepFree", "lift"] : ["stepFree"], details: "Demo arrangement.", startDate: term.teachingStart, endDate: term.teachingEnd, status: "Approved", awaiting: null, approvals: [{ role: "advisor", approver: st.assignedAdvisor ?? coordinator._id, decision: "approved", note: "Demo", decidedAt: new Date() }, { role: "coordinator", approver: coordinator._id, decision: "approved", note: "Demo", decidedAt: new Date() }] });
}
const gates = ["1", "11", "3", "4"];
const seats = await ExamSeat.find({ exam: exam._id, hall: null }).limit(60);
let i = 0;
for (const seat of seats) {
  if (i % 5 !== 4) seat.gate = gates[i % gates.length];
  else seat.gate = null;
  i += 1;
  await seat.save();
}
if (needy) await ExamSeat.updateOne({ exam: exam._id, student: needy._id }, { gate: "1" });
// A realistic problem for the walking-times demo: the lift of the third floor of building C is out of order, so
// third-floor classes cannot be reached step-free. (npm run seed:campus puts the lift back.)
const broken = await Room.findOne({ code: "C3.102" });
if (broken) { broken.liftAccess = false; await broken.save(); }
console.log(`Exam ${top.code} final created with ${await ExamSeat.countDocuments({ exam: exam._id })} seats. Step-free student: ${needy?.email ?? "none"}.`);
await mongoose.disconnect();
