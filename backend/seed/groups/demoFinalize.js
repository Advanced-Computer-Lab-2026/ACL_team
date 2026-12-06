import "dotenv/config";
import mongoose from "mongoose";

import CourseProject from "../../models/CourseProject.js";
import GroupAuditLog from "../../models/GroupAuditLog.js";
import GroupInvitation from "../../models/GroupInvitation.js";
import GroupMember from "../../models/GroupMember.js";
import JoinRequest from "../../models/JoinRequest.js";
import MergeProposal from "../../models/MergeProposal.js";
import ProjectGroup from "../../models/ProjectGroup.js";
import Slot from "../../models/Slot.js";
import StudentSchedule from "../../models/StudentSchedule.js";
import User from "../../models/User.js";

/*
| Demo of the automatic group formation (feature 3). Prepares ONE project (DMET 501, which nobody has touched) so
| that its deadline passes in a few minutes, with groups that are too small, so you can watch the system merge them.
| Only that project is reset. Run it again to repeat the demo.   npm run demo:groups [minutes, default 3]
*/

const CODE = "DMET 501";
const minutes = Number(process.argv[2] ?? 3);

await mongoose.connect(process.env.MONGO_URI ?? process.env.MONGODB_URI);
const project = await CourseProject.findOne({ courseCode: CODE });
if (!project) throw new Error(`Run npm run seed:groups first: there is no ${CODE} project.`);

// start from a clean project
const ids = { project: project._id };
await Promise.all([GroupMember, GroupInvitation, JoinRequest, MergeProposal, GroupAuditLog].map((M) => M.deleteMany(ids)));
await MergeProposal.deleteMany({ $or: [{ fromGroup: { $in: await ProjectGroup.find(ids).distinct("_id") } }] });
await ProjectGroup.deleteMany(ids);

const slotIds = await Slot.find({ course: project.course }).distinct("_id");
const taking = await StudentSchedule.find({ term: project.term, $or: [{ courses: project.course }, { slots: { $in: slotIds } }] }).distinct("student");
const students = (await User.find({ _id: { $in: taking } }).sort({ studentId: 1 })).filter((u) => u.role === "student");
if (students.length < 8) console.log(`Only ${students.length} students take ${CODE}; the demo works best with 8 or more.`);

await CourseProject.collection.updateOne(
  { _id: project._id },
  { $set: { status: "Open", minTeamSize: 3, maxTeamSize: 4, requireLeaderApproval: true, formationOpensAt: new Date(Date.now() - 864e5), openedAt: new Date(), formationDeadline: new Date(Date.now() + minutes * 60 * 1000) }, $unset: { closedAt: "", closedBy: "", finalizedAt: "", finalization: "" } },
);

// the first 5 students make groups that are too small: two pairs, a single, a pair, a single; everyone else has no group
const make = async (name, members) => {
  const group = await ProjectGroup.create({ project: project._id, name, leader: members[0]._id, memberCount: members.length });
  for (const [i, m] of members.entries()) await GroupMember.create({ group: group._id, project: project._id, student: m._id, role: i === 0 ? "leader" : "member" });
};
const s = students;
if (s.length >= 5) {
  await make("Team Alpha", [s[0], s[1]]);
  await make("Team Beta", [s[2], s[3]]);
  await make("Team Gamma", [s[4]]);
  await make("Team Delta", [s[5], s[6]]);
  await make("Team Epsilon", [s[7]]);
}

console.log(`\n${CODE} closes in ${minutes} minutes (minimum 3, maximum 4). The server checks every minute and settles it.`);
console.log("Before the deadline:  Alpha (2), Beta (2), Gamma (1), Delta (2), Epsilon (1); the other students have no group.\n");
console.log("Log in (password Eval@12345 unless SEED_PASSWORD is set) as:");
for (const [i, u] of s.slice(0, 10).entries()) console.log(`  ${u.email}  ${u.fullName}  ${["Alpha","Alpha","Beta","Beta","Gamma","Delta","Delta","Epsilon"][i] ? "(in Team " + ["Alpha","Alpha","Beta","Beta","Gamma","Delta","Delta","Epsilon"][i] + ")" : "(no group)"}`);
console.log(`\nAs coordinator: coordinator@guc.edu.eg sees the result on the Team Projects card.`);
await mongoose.disconnect();
