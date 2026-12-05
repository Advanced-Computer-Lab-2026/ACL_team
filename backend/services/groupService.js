import mongoose from "mongoose";

import CourseProject from "../models/CourseProject.js";
import GroupAuditLog from "../models/GroupAuditLog.js";
import GroupInvitation from "../models/GroupInvitation.js";
import GroupMember from "../models/GroupMember.js";
import ProjectGroup from "../models/ProjectGroup.js";
import Slot from "../models/Slot.js";
import StudentSchedule from "../models/StudentSchedule.js";
import User from "../models/User.js";
import { CourseProjectError, syncProjectStatuses } from "./courseProjectService.js";
import { createNotification } from "./notificationService.js";

/*
| Feature 3, step 2: students form groups for an open course project.
|
|   F3-06  create a group and become its leader
|   F3-07  the leader invites classmates and can cancel an invitation
|   F3-09  a member leaves before the deadline (the leader's seat passes on, an empty group is disbanded)
|   F3-13  an invited student accepts or declines
|   F3-14  a group never goes over its maximum, even when two students take the last seat at the same moment
|   F3-15  a student is in at most one group per project
|
| Everything here needs the project to be Open and the student to take the course this term.
*/

const fail = (status, code, message) => {
  throw new CourseProjectError(status, code, message);
};
const isDuplicate = (error) => error?.code === 11000;
const idOf = (value) => String(value?._id ?? value ?? "");

/* ----------------------------------------------------------------------------------- eligibility */

// A student takes a course when it is among the courses or slots of their schedule for the project's term
async function scheduleFilter(project) {
  const slotIds = await Slot.find({ course: project.course }).distinct("_id");
  return { term: project.term, $or: [{ courses: project.course }, { slots: { $in: slotIds } }] };
}

async function takesCourse(studentId, project) {
  return Boolean(await StudentSchedule.exists({ student: studentId, ...(await scheduleFilter(project)) }));
}

async function loadProject(projectId) {
  if (!mongoose.isValidObjectId(projectId)) fail(400, "INVALID_ID", "The project is not valid.");
  await syncProjectStatuses();
  const project = await CourseProject.findById(projectId);
  if (!project) fail(404, "PROJECT_NOT_FOUND", "That project does not exist.");
  return project;
}

// The project must be open for changes and the student must be taking its course
async function openProjectFor(student, projectId) {
  const project = await loadProject(projectId);
  if (!(await takesCourse(student._id, project))) fail(403, "NOT_ELIGIBLE", `You are not registered in ${project.courseCode} this term.`);
  if (project.status !== "Open") {
    fail(409, "PROJECT_NOT_OPEN", project.status === "Scheduled" ? "Team formation has not opened yet." : "Team formation is closed, so groups can no longer change.");
  }
  return project;
}

const activeMembership = (projectId, studentId) => GroupMember.findOne({ project: projectId, student: studentId, membershipStatus: "Active" });

async function loadGroup(groupId) {
  if (!mongoose.isValidObjectId(groupId)) fail(400, "INVALID_ID", "The group is not valid.");
  const group = await ProjectGroup.findById(groupId);
  if (!group || group.status !== "Active") fail(404, "GROUP_NOT_FOUND", "That group does not exist any more.");
  return group;
}

/* --------------------------------------------------------------------------------- capacity guard */

// Takes one seat in ONE atomic step: the update only matches while the group still has room, so two callers
// racing for the last seat cannot both succeed. Returns false when the group is full.
async function takeSeat(group, project) {
  const updated = await ProjectGroup.findOneAndUpdate(
    { _id: group._id, status: "Active", memberCount: { $lt: project.maxTeamSize } },
    { $inc: { memberCount: 1 } },
    { new: true },
  );
  return Boolean(updated);
}

const releaseSeat = (groupId) => ProjectGroup.updateOne({ _id: groupId, memberCount: { $gt: 0 } }, { $inc: { memberCount: -1 } });

// A seat is taken, then the membership is written; if the database refuses the membership (the student is
// already in a group of this project) the seat is given back
async function addMember(group, project, student, role) {
  if (!(await takeSeat(group, project))) fail(409, "GROUP_FULL", "That group is full.");
  try {
    return await GroupMember.create({ group: group._id, project: project._id, student: student._id, role });
  } catch (error) {
    await releaseSeat(group._id);
    if (isDuplicate(error)) fail(409, "ALREADY_IN_GROUP", "You are already in a group for this project.");
    throw error;
  }
}

/* ----------------------------------------------------------------------------------------- views */

async function groupView(group, project) {
  const members = await GroupMember.find({ group: group._id, membershipStatus: "Active" }).sort({ joinedAt: 1 }).populate("student", "fullName studentId").lean();
  return {
    id: String(group._id),
    name: group.name,
    leaderId: idOf(group.leader),
    members: members.map((m) => ({ id: idOf(m.student), fullName: m.student?.fullName ?? "Student", studentId: m.student?.studentId ?? null, role: m.role })),
    memberCount: members.length,
    minTeamSize: project.minTeamSize,
    maxTeamSize: project.maxTeamSize,
    seatsLeft: Math.max(0, project.maxTeamSize - members.length),
    complete: members.length >= project.minTeamSize,
  };
}

async function logGroup(actor, project, action, summary) {
  await GroupAuditLog.create({ actor: actor._id, action, project: project._id, summary });
}

function projectSummary(project) {
  return { id: String(project._id), courseCode: project.courseCode, title: project.title, status: project.status, minTeamSize: project.minTeamSize, maxTeamSize: project.maxTeamSize, formationDeadline: project.formationDeadline, formationOpensAt: project.formationOpensAt, requireLeaderApproval: project.requireLeaderApproval };
}

// Everything one student needs for one project: their group, the invitations waiting for them, and (as leader) the invitations they sent
export async function getMyWorkspace(student, projectId) {
  const project = await loadProject(projectId);
  if (!(await takesCourse(student._id, project))) fail(403, "NOT_ELIGIBLE", `You are not registered in ${project.courseCode} this term.`);

  const membership = await activeMembership(project._id, student._id);
  const group = membership ? await ProjectGroup.findById(membership.group) : null;

  const received = await GroupInvitation.find({ project: project._id, invitedStudent: student._id, status: "Pending" }).populate("group", "name leader memberCount status").lean();
  const leaders = new Map((await User.find({ _id: { $in: received.map((i) => i.group?.leader) } }).select("fullName").lean()).map((u) => [idOf(u), u.fullName]));

  const isLeader = membership?.role === "leader";
  const sent = isLeader ? await GroupInvitation.find({ group: group._id, status: "Pending" }).populate("invitedStudent", "fullName studentId").sort({ createdAt: -1 }).lean() : [];

  return {
    project: projectSummary(project),
    group: group ? await groupView(group, project) : null,
    myRole: membership?.role ?? null,
    invitationsForMe: received
      .filter((i) => i.group?.status === "Active")
      .map((i) => ({ id: String(i._id), groupName: i.group.name, leaderName: leaders.get(idOf(i.group.leader)) ?? "A classmate", seatsLeft: Math.max(0, project.maxTeamSize - i.group.memberCount), expiresAt: i.expiresAt })),
    sentInvitations: sent.map((i) => ({ id: String(i._id), student: { fullName: i.invitedStudent?.fullName ?? "Student", studentId: i.invitedStudent?.studentId ?? null }, createdAt: i.createdAt })),
  };
}

// Classmates who take the course and are not in a group yet, for the leader to invite. Name and ID only.
export async function listClassmates(student, projectId, { q } = {}) {
  const project = await openProjectFor(student, projectId);

  const [schedules, inGroups] = await Promise.all([
    StudentSchedule.find(await scheduleFilter(project)).distinct("student"),
    GroupMember.find({ project: project._id, membershipStatus: "Active" }).distinct("student"),
  ]);
  const taken = new Set(inGroups.map(String));
  const filter = { _id: { $in: schedules.filter((id) => !taken.has(String(id)) && String(id) !== String(student._id)) }, role: "student" };

  const text = String(q ?? "").trim();
  if (text) {
    const pattern = new RegExp(text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "i");
    filter.$or = [{ fullName: pattern }, { studentId: pattern }];
  }

  const found = await User.find(filter).select("fullName studentId").sort({ fullName: 1 }).limit(15).lean();
  return found.map((u) => ({ id: idOf(u), fullName: u.fullName, studentId: u.studentId }));
}

/* ------------------------------------------------------------------------------------- the groups */

export async function createGroup(student, projectId, body = {}) {
  const project = await openProjectFor(student, projectId);

  if (await activeMembership(project._id, student._id)) fail(409, "ALREADY_IN_GROUP", "You are already in a group for this project.");

  const count = await ProjectGroup.countDocuments({ project: project._id });
  const name = String(body.name ?? "").trim().slice(0, 40) || `Group ${count + 1}`;

  const group = await ProjectGroup.create({ project: project._id, name, leader: student._id, memberCount: 0 });
  try {
    await addMember(group, project, student, "leader");
  } catch (error) {
    await ProjectGroup.deleteOne({ _id: group._id });
    throw error;
  }

  await logGroup(student, project, "Group created", `${student.fullName} created "${group.name}" for ${project.courseCode}.`);
  return getMyWorkspace(student, projectId);
}

export async function invite(student, groupId, body = {}) {
  const group = await loadGroup(groupId);
  const project = await openProjectFor(student, group.project);

  if (idOf(group.leader) !== idOf(student)) fail(403, "NOT_LEADER", "Only the group leader can invite students.");
  if (group.memberCount >= project.maxTeamSize) fail(409, "GROUP_FULL", "Your group is full.");

  const invitee = await User.findOne({ role: "student", ...(mongoose.isValidObjectId(body.studentUserId) ? { _id: body.studentUserId } : { studentId: String(body.studentId ?? "").trim() }) });
  if (!invitee) fail(404, "STUDENT_NOT_FOUND", "No student matches that ID.");
  if (idOf(invitee) === idOf(student)) fail(400, "INVALID_INVITEE", "You are already in your own group.");
  if (!(await takesCourse(invitee._id, project))) fail(409, "INVITEE_NOT_ELIGIBLE", `${invitee.fullName} is not registered in ${project.courseCode} this term.`);
  if (await activeMembership(project._id, invitee._id)) fail(409, "INVITEE_IN_GROUP", `${invitee.fullName} is already in a group for this project.`);

  let invitation;
  try {
    invitation = await GroupInvitation.create({ group: group._id, project: project._id, invitedStudent: invitee._id, invitedBy: student._id, expiresAt: project.formationDeadline });
  } catch (error) {
    if (isDuplicate(error)) fail(409, "ALREADY_INVITED", `${invitee.fullName} already has an invitation to your group.`);
    throw error;
  }

  await createNotification({ recipient: invitee._id, title: "Invitation to a project group", message: `${student.fullName} invited you to "${group.name}" for ${project.courseCode}.`, type: "groupInvitation", link: "/course-projects" });
  return getMyWorkspace(student, project._id);
}

export async function cancelInvitation(student, invitationId) {
  if (!mongoose.isValidObjectId(invitationId)) fail(400, "INVALID_ID", "The invitation is not valid.");
  const invitation = await GroupInvitation.findById(invitationId);
  if (!invitation || invitation.status !== "Pending") fail(404, "INVITATION_NOT_FOUND", "That invitation is no longer waiting.");

  const group = await loadGroup(invitation.group);
  if (idOf(group.leader) !== idOf(student)) fail(403, "NOT_LEADER", "Only the group leader can cancel an invitation.");
  await openProjectFor(student, invitation.project);

  invitation.status = "Cancelled";
  invitation.respondedAt = new Date();
  await invitation.save();
  return getMyWorkspace(student, invitation.project);
}

async function loadMyInvitation(student, invitationId) {
  if (!mongoose.isValidObjectId(invitationId)) fail(400, "INVALID_ID", "The invitation is not valid.");
  const invitation = await GroupInvitation.findById(invitationId);
  if (!invitation || idOf(invitation.invitedStudent) !== idOf(student)) fail(404, "INVITATION_NOT_FOUND", "That invitation does not exist.");
  if (invitation.status !== "Pending") fail(409, "INVITATION_CLOSED", "That invitation has already been answered or withdrawn.");
  return invitation;
}

export async function acceptInvitation(student, invitationId) {
  const invitation = await loadMyInvitation(student, invitationId);
  const project = await openProjectFor(student, invitation.project);
  const group = await loadGroup(invitation.group);

  if (await activeMembership(project._id, student._id)) fail(409, "ALREADY_IN_GROUP", "You are already in a group for this project. Leave it first.");

  await addMember(group, project, student, "member");

  invitation.status = "Accepted";
  invitation.respondedAt = new Date();
  await invitation.save();
  // the student is placed, so their other open invitations for this project no longer apply
  await GroupInvitation.updateMany({ project: project._id, invitedStudent: student._id, status: "Pending" }, { status: "Cancelled", respondedAt: new Date() });

  await createNotification({ recipient: group.leader, title: "Someone joined your group", message: `${student.fullName} accepted your invitation to "${group.name}".`, type: "groupInvitation", link: "/course-projects" });
  return getMyWorkspace(student, project._id);
}

export async function declineInvitation(student, invitationId) {
  const invitation = await loadMyInvitation(student, invitationId);
  invitation.status = "Declined";
  invitation.respondedAt = new Date();
  await invitation.save();

  const group = await ProjectGroup.findById(invitation.group);
  if (group) await createNotification({ recipient: group.leader, title: "Invitation declined", message: `${student.fullName} declined your invitation to "${group.name}".`, type: "groupInvitation", link: "/course-projects" });
  return getMyWorkspace(student, invitation.project);
}

export async function leaveGroup(student, groupId) {
  const group = await loadGroup(groupId);
  const project = await openProjectFor(student, group.project);

  const membership = await GroupMember.findOne({ group: group._id, student: student._id, membershipStatus: "Active" });
  if (!membership) fail(403, "NOT_A_MEMBER", "You are not in that group.");

  membership.membershipStatus = "Left";
  membership.leftAt = new Date();
  await membership.save();
  await releaseSeat(group._id);

  const rest = await GroupMember.find({ group: group._id, membershipStatus: "Active" }).sort({ joinedAt: 1 });
  if (rest.length === 0) {
    group.status = "Disbanded";
    await group.save();
    await GroupInvitation.updateMany({ group: group._id, status: "Pending" }, { status: "Cancelled", respondedAt: new Date() });
    await logGroup(student, project, "Group disbanded", `"${group.name}" was disbanded when its last member left.`);
  } else {
    if (membership.role === "leader") {
      // leadership passes to the member who has been in the group longest
      rest[0].role = "leader";
      await rest[0].save();
      group.leader = rest[0].student;
      await group.save();
      await createNotification({ recipient: rest[0].student, title: "You are the group leader", message: `${student.fullName} left "${group.name}", so you are now its leader.`, type: "groupInvitation", link: "/course-projects" });
    }
    await logGroup(student, project, "Member left", `${student.fullName} left "${group.name}".`);
  }

  return getMyWorkspace(student, project._id);
}
