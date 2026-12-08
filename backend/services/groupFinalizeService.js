import CourseProject from "../models/CourseProject.js";
import GroupAuditLog from "../models/GroupAuditLog.js";
import GroupInvitation from "../models/GroupInvitation.js";
import GroupMember from "../models/GroupMember.js";
import JoinRequest from "../models/JoinRequest.js";
import MergeProposal from "../models/MergeProposal.js";
import ProjectGroup from "../models/ProjectGroup.js";
import Slot from "../models/Slot.js";
import StudentSchedule from "../models/StudentSchedule.js";
import User from "../models/User.js";
import { createNotification } from "./notificationService.js";

/*
| Feature 3, step 4: when team formation ends, the SYSTEM settles whoever is not in a complete group. Nobody has to
| do it by hand, and nothing happens silently: every student it moves is notified and every action is logged.
|
|   1. Groups below the minimum merge with each other when together they make a valid size (min..max)
|   2. Groups still below the minimum are topped up, from the students who have no group, until they reach the minimum
|   3. The students who are still left form leftover groups that each reach the minimum, and anyone who does not
|      fit one takes a free seat in an existing group; only if no seat exists do they form a smaller group
|
| It runs once per closing (the deadline passing, or the Coordinator closing early) and is safe to call again.
*/

const idOf = (value) => String(value?._id ?? value ?? "");

async function takingStudents(project) {
  const slotIds = await Slot.find({ course: project.course }).distinct("_id");
  return StudentSchedule.find({ term: project.term, $or: [{ courses: project.course }, { slots: { $in: slotIds } }] }).distinct("student");
}

async function activeGroups(project) {
  const groups = await ProjectGroup.find({ project: project._id, status: "Active" }).lean();
  const members = await GroupMember.find({ project: project._id, membershipStatus: "Active" }).sort({ joinedAt: 1 }).lean();
  const byGroup = new Map();
  for (const m of members) byGroup.set(idOf(m.group), [...(byGroup.get(idOf(m.group)) ?? []), m]);
  return groups.map((g) => ({ ...g, members: byGroup.get(idOf(g)) ?? [] })).filter((g) => g.members.length > 0);
}

const logSystem = (project, action, summary) => GroupAuditLog.create({ project: project._id, action, summary });

const notify = (recipient, title, message, project) => createNotification({ recipient, title, message, type: "groupFormation", link: `/course-projects/${project._id}` });

// Everything that was still waiting on a group that no longer exists in its old form
const clearWaiting = async (groupId) => {
  await GroupInvitation.updateMany({ group: groupId, status: "Pending" }, { status: "Cancelled", respondedAt: new Date() });
  await JoinRequest.updateMany({ group: groupId, status: "Pending" }, { status: "Cancelled", decidedAt: new Date(), decisionReason: "The group was merged or closed when team formation ended." });
  await MergeProposal.updateMany({ $or: [{ fromGroup: groupId }, { toGroup: groupId }], status: "Pending" }, { status: "Cancelled", decidedAt: new Date() });
};

async function addStudent(group, studentId, role = "member") {
  await GroupMember.create({ group: group._id, project: group.project, student: studentId, role });
  await ProjectGroup.updateOne({ _id: group._id }, { $inc: { memberCount: 1 } });
}

/* --------------------------------------------------------------------------------------------- run */

export async function finalizeProject(projectId) {
  // claim the run in one atomic step, so two callers at the same moment cannot both do it
  const project = await CourseProject.findOneAndUpdate({ _id: projectId, status: "Closed", finalizedAt: { $exists: false } }, { finalizedAt: new Date() }, { new: true });
  if (!project) return null;

  const { minTeamSize: min, maxTeamSize: max } = project;
  const result = { mergedGroups: 0, studentsAdded: 0, leftoverGroups: 0, leftoverStudents: 0, stillIncomplete: 0 };
  let groups = await activeGroups(project);

  /* 1. merge groups below the minimum that together make a valid size */
  for (;;) {
    const incomplete = groups.filter((g) => g.members.length < min).sort((a, b) => b.members.length - a.members.length || idOf(a).localeCompare(idOf(b)));
    let pair = null;
    for (const a of incomplete) {
      const partners = incomplete.filter((b) => b !== a && a.members.length + b.members.length >= min && a.members.length + b.members.length <= max).sort((x, y) => x.members.length - y.members.length);
      if (partners[0]) {
        pair = [a, partners[0]]; // a has at least as many members, so it keeps the group
        break;
      }
    }
    if (!pair) break;

    const [keep, from] = pair;
    await GroupMember.updateMany({ _id: { $in: from.members.map((m) => m._id) } }, { group: keep._id, role: "member" });
    await ProjectGroup.updateOne({ _id: keep._id }, { $inc: { memberCount: from.members.length }, origin: keep.origin === "students" ? "merged" : keep.origin });
    await ProjectGroup.updateOne({ _id: from._id }, { status: "Disbanded", memberCount: 0 });
    await clearWaiting(from._id);
    await clearWaiting(keep._id);
    const total = keep.members.length + from.members.length;
    for (const m of from.members) await notify(m.student, "Your group was merged", `Team formation ended and "${from.name}" was below the minimum, so it merged into "${keep.name}", which now has ${total} members.`, project);
    for (const m of keep.members) await notify(m.student, "Your group grew", `"${from.name}" merged into your group "${keep.name}", which now has ${total} members.`, project);
    await logSystem(project, "Groups merged automatically", `"${from.name}" (${from.members.length}) merged into "${keep.name}" (${keep.members.length}): ${total} members.`);

    keep.members = [...keep.members, ...from.members];
    groups = groups.filter((g) => g !== from);
    result.mergedGroups += 1;
  }

  /* 2. top up groups still below the minimum from students without a group */
  const placed = new Set((await GroupMember.find({ project: project._id, membershipStatus: "Active" }).distinct("student")).map(String));
  const taking = await takingStudents(project);
  const students = await User.find({ _id: { $in: taking.filter((id) => !placed.has(String(id))) }, role: "student" }).select("fullName studentId").lean();
  let free = students.sort((a, b) => String(a.studentId).localeCompare(String(b.studentId)));

  for (const group of groups.filter((g) => g.members.length < min).sort((a, b) => b.members.length - a.members.length)) {
    const need = Math.min(min - group.members.length, free.length);
    if (need <= 0) continue;
    const joining = free.slice(0, need);
    free = free.slice(need);
    for (const student of joining) {
      await addStudent(group, student._id);
      await notify(student._id, "You were placed in a group", `Team formation ended and you had no group, so you were placed in "${group.name}" because it needed ${min - group.members.length} more member${min - group.members.length === 1 ? "" : "s"}.`, project);
    }
    for (const m of group.members) await notify(m.student, "New members in your group", `${joining.map((s) => s.fullName).join(", ")} ${joining.length === 1 ? "was" : "were"} placed in "${group.name}" because team formation ended and the group was below the minimum.`, project);
    await logSystem(project, "Students placed automatically", `${joining.length} student${joining.length === 1 ? "" : "s"} without a group were placed in "${group.name}" to reach the minimum.`);
    group.members = [...group.members, ...joining.map((s) => ({ student: s._id }))];
    result.studentsAdded += joining.length;
  }

  /* 3. everyone still without a group: leftover groups of a valid size, and a seat in an existing group for the rest */
  // each student takes a seat in the existing group with the most room; those for whom no seat exists are returned
  const placeInExisting = async (students) => {
    const unplaced = [];
    for (const student of students) {
      const room = (await activeGroups(project)).filter((g) => g.members.length < max).sort((x, y) => x.members.length - y.members.length || idOf(x).localeCompare(idOf(y)))[0];
      if (!room) {
        unplaced.push(student);
        continue;
      }
      await addStudent(room, student._id);
      await notify(student._id, "You were placed in a group", `Team formation ended and you had no group, so you were placed in "${room.name}", which had a free seat.`, project);
      for (const m of room.members) await notify(m.student, "A new member in your group", `${student.fullName} was placed in "${room.name}" because team formation ended and they had no group.`, project);
      await logSystem(project, "Students placed automatically", `${student.fullName}, who had no group, was placed in "${room.name}" which had a free seat.`);
      result.studentsAdded += 1;
    }
    return unplaced;
  };

  if (free.length > 0) {
    // as many leftover groups as can each reach the minimum, never over the maximum
    const count = Math.floor(free.length / min);
    const forGroups = free.splice(0, Math.min(free.length, count * max));
    let rest = await placeInExisting(free); // whoever does not fit a leftover group takes a free seat elsewhere
    free = [];

    if (count > 0) {
      const size = Math.floor(forGroups.length / count);
      let extra = forGroups.length - size * count;
      let index = (await ProjectGroup.countDocuments({ project: project._id, origin: "leftover" })) + 1;

      for (let g = 0; g < count; g += 1) {
        const take = size + (extra > 0 ? 1 : 0);
        extra -= 1;
        const batch = forGroups.splice(0, take);
        const group = await ProjectGroup.create({ project: project._id, name: `Leftover group ${index}`, leader: batch[0]._id, memberCount: 0, origin: "leftover" });
        index += 1;
        for (const [i, student] of batch.entries()) {
          await addStudent(group, student._id, i === 0 ? "leader" : "member");
          await notify(student._id, "You were placed in a group", `Team formation ended and you had no group, so you were placed in "${group.name}" with ${batch.length - 1} other student${batch.length === 2 ? "" : "s"} who were also left without one.`, project);
        }
        await logSystem(project, "Leftover group formed", `${batch.length} student${batch.length === 1 ? "" : "s"} without a group formed "${group.name}".`);
        result.leftoverGroups += 1;
        result.leftoverStudents += batch.length;
      }
    } else {
      // too few students to make a group of the minimum size and no group has room: they form one smaller group
      rest = [...forGroups, ...rest];
    }

    if (rest.length > 0) {
      const index = (await ProjectGroup.countDocuments({ project: project._id, origin: "leftover" })) + 1;
      const group = await ProjectGroup.create({ project: project._id, name: `Leftover group ${index}`, leader: rest[0]._id, memberCount: 0, origin: "leftover" });
      for (const [i, student] of rest.entries()) {
        await addStudent(group, student._id, i === 0 ? "leader" : "member");
        await notify(student._id, "You were placed in a group", `Team formation ended and you had no group, so you were placed in "${group.name}" with ${rest.length - 1} other student${rest.length === 2 ? "" : "s"}. It is below the minimum size.`, project);
      }
      await logSystem(project, "Leftover group formed", `${rest.length} student${rest.length === 1 ? "" : "s"} without a group formed "${group.name}", which is below the minimum size.`);
      result.leftoverGroups += 1;
      result.leftoverStudents += rest.length;
    }
  }

  const stillBelow = (await activeGroups(project)).filter((g) => g.members.length < min).length;
  result.stillIncomplete = stillBelow;
  await CourseProject.updateOne({ _id: project._id }, { finalization: { ...result, ranAt: new Date() } });
  await logSystem(project, "Team formation finalized", `${result.mergedGroups} merge${result.mergedGroups === 1 ? "" : "s"}, ${result.studentsAdded} student${result.studentsAdded === 1 ? "" : "s"} added to short groups, ${result.leftoverGroups} leftover group${result.leftoverGroups === 1 ? "" : "s"} (${result.leftoverStudents} student${result.leftoverStudents === 1 ? "" : "s"}); ${stillBelow} group${stillBelow === 1 ? "" : "s"} still below the minimum.`);
  return result;
}

// Read only, for the Coordinator and the Administrator: where formation stands for a project
export async function formationStats(project) {
  const [groups, taking, placed] = await Promise.all([
    ProjectGroup.countDocuments({ project: project._id, status: "Active" }),
    takingStudents(project),
    GroupMember.find({ project: project._id, membershipStatus: "Active" }).distinct("student"),
  ]);
  const inGroup = new Set(placed.map(String));
  return { groups, eligible: taking.length, placed: placed.length, unmatched: taking.filter((id) => !inGroup.has(String(id))).length };
}
