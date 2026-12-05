import mongoose from "mongoose";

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
import { CourseProjectError, projectsForStudent, syncProjectStatuses } from "./courseProjectService.js";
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
| Step 3 (below): the Group Finder and join requests
|   F3-10  the finder lists groups with seats for the projects the student can join, without member details
|   F3-11  filter by project; one waiting request per project
|   F3-08  the leader accepts or rejects a request with an optional reason; the seat is checked again on accept
|   F3-12  the applicant is told the decision, and a seat that just opened is highlighted in the finder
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

// A student who is placed no longer needs the requests they had waiting
const cancelRequestsOf = (student, project) =>
  JoinRequest.updateMany({ project: project._id, student: student._id, status: "Pending" }, { status: "Cancelled", decidedAt: new Date(), decisionReason: "The student joined a group." });

// A group whose only member is leaving it is closed down with everything that was waiting on it
async function disbandSoloGroup(student, group, membership, project) {
  membership.membershipStatus = "Left";
  membership.leftAt = new Date();
  await membership.save();
  group.status = "Disbanded";
  group.memberCount = 0;
  await group.save();
  await GroupInvitation.updateMany({ group: group._id, status: "Pending" }, { status: "Cancelled", respondedAt: new Date() });
  await JoinRequest.updateMany({ group: group._id, status: "Pending" }, { status: "Cancelled", decidedAt: new Date(), decisionReason: "The group was disbanded." });
  await MergeProposal.updateMany({ $or: [{ fromGroup: group._id }, { toGroup: group._id }], status: "Pending" }, { status: "Cancelled", decidedAt: new Date() });
  await logGroup(student, project, "Group disbanded", `"${group.name}" was disbanded when ${student.fullName} switched to another group.`);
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
    origin: group.origin ?? "students",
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

  // requests waiting for the leader, and the student's own request when they have no group yet
  const waiting = isLeader ? await JoinRequest.find({ group: group._id, status: "Pending" }).populate("student", "fullName studentId").sort({ requestedAt: 1 }).lean() : [];
  const own = !membership ? await JoinRequest.findOne({ project: project._id, student: student._id, status: "Pending" }).populate("group", "name").lean() : null;

  return {
    project: projectSummary(project),
    group: group ? await groupView(group, project) : null,
    myRole: membership?.role ?? null,
    joinRequests: waiting.map((r) => ({ id: String(r._id), student: { fullName: r.student?.fullName ?? "Student", studentId: r.student?.studentId ?? null }, message: r.message, requestedAt: r.requestedAt })),
    myRequest: own ? { id: String(own._id), groupName: own.group?.name ?? "a group", requestedAt: own.requestedAt } : null,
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

  await cancelRequestsOf(student, project);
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

  // A student who made a group of their own but is still alone in it can switch to the group that invited them
  const existing = await activeMembership(project._id, student._id);
  if (existing) {
    const own = await ProjectGroup.findById(existing.group);
    if (!own || own.memberCount > 1) {
      fail(409, "ALREADY_IN_GROUP", "You are in a group that has other members. Leave it first, or propose a merge in the Group Finder.");
    }
    if (group.memberCount >= project.maxTeamSize) fail(409, "GROUP_FULL", "That group is full.");
    await disbandSoloGroup(student, own, existing, project);
  }

  await addMember(group, project, student, "member");

  invitation.status = "Accepted";
  invitation.respondedAt = new Date();
  await invitation.save();
  // the student is placed, so their other open invitations for this project no longer apply
  await GroupInvitation.updateMany({ project: project._id, invitedStudent: student._id, status: "Pending" }, { status: "Cancelled", respondedAt: new Date() });
  await cancelRequestsOf(student, project);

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
  await ProjectGroup.updateOne({ _id: group._id }, { seatOpenedAt: new Date() });

  const rest = await GroupMember.find({ group: group._id, membershipStatus: "Active" }).sort({ joinedAt: 1 });
  if (rest.length === 0) {
    group.status = "Disbanded";
    await group.save();
    await GroupInvitation.updateMany({ group: group._id, status: "Pending" }, { status: "Cancelled", respondedAt: new Date() });
    await JoinRequest.updateMany({ group: group._id, status: "Pending" }, { status: "Cancelled", decidedAt: new Date(), decisionReason: "The group was disbanded." });
    await MergeProposal.updateMany({ $or: [{ fromGroup: group._id }, { toGroup: group._id }], status: "Pending" }, { status: "Cancelled", decidedAt: new Date() });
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

/* ------------------------------------------------------------------------- the Group Finder (step 3) */

const RECENT = 48 * 60 * 60 * 1000;

// Groups with seats in the projects this student can join. A group shows its name, size, seats and join rule,
// never who is in it.
export async function listFinder(student, { project: projectId } = {}) {
  const eligible = (await projectsForStudent(student)).filter((p) => p.status === "Open");
  const wanted = mongoose.isValidObjectId(projectId) ? eligible.filter((p) => idOf(p) === String(projectId)) : eligible;
  const ids = eligible.map((p) => p._id);

  const [placed, requests] = await Promise.all([
    GroupMember.find({ project: { $in: ids }, student: student._id, membershipStatus: "Active" }).distinct("project"),
    JoinRequest.find({ project: { $in: ids }, student: student._id, status: "Pending" }).lean(),
  ]);
  const inGroup = new Set(placed.map(String));
  const requestOf = new Map(requests.map((r) => [String(r.project), r]));

  const open = wanted.filter((p) => !inGroup.has(idOf(p)));
  const byProject = new Map(open.map((p) => [idOf(p), p]));
  const groups = await ProjectGroup.find({ project: { $in: open.map((p) => p._id) }, status: "Active" }).lean();
  const now = Date.now();

  // who is in each group: name and student ID only
  const memberRows = await GroupMember.find({ group: { $in: groups.map((g) => g._id) }, membershipStatus: "Active" }).sort({ joinedAt: 1 }).populate("student", "fullName studentId").lean();
  const membersOf = new Map();
  for (const m of memberRows) {
    const list = membersOf.get(String(m.group)) ?? [];
    list.push({ fullName: m.student?.fullName ?? "Student", studentId: m.student?.studentId ?? null, role: m.role });
    membersOf.set(String(m.group), list);
  }

  const items = groups.map((g) => {
    const p = byProject.get(String(g.project));
    const seatsLeft = Math.max(0, p.maxTeamSize - g.memberCount);
    const mine = requestOf.get(String(g.project));
    return {
      id: String(g._id),
      name: g.name,
      projectId: String(p._id),
      courseCode: p.courseCode,
      projectTitle: p.title,
      memberCount: g.memberCount,
      members: membersOf.get(String(g._id)) ?? [],
      minTeamSize: p.minTeamSize,
      maxTeamSize: p.maxTeamSize,
      seatsLeft,
      full: seatsLeft === 0,
      requireLeaderApproval: p.requireLeaderApproval,
      formationDeadline: p.formationDeadline,
      recentlyOpened: seatsLeft > 0 && Boolean(g.seatOpenedAt) && now - new Date(g.seatOpenedAt).getTime() < RECENT,
      myRequestId: mine && String(mine.group) === String(g._id) ? String(mine._id) : null,
      // the student already asked another group of this project and must withdraw that request first
      blockedByOtherRequest: Boolean(mine) && String(mine.group) !== String(g._id),
    };
  });

  items.sort((a, b) => Number(a.full) - Number(b.full) || Number(b.recentlyOpened) - Number(a.recentlyOpened) || b.seatsLeft - a.seatsLeft || a.name.localeCompare(b.name));

  return {
    projects: eligible.map((p) => ({ id: String(p._id), courseCode: p.courseCode, title: p.title, inGroup: inGroup.has(idOf(p)) })),
    groups: items,
    merges: await mergeSuggestions(student, wanted.filter((p) => inGroup.has(idOf(p)))),
  };
}

/* ----------------------------------------------------------------------------------- merging groups */

const memberList = async (groupId) =>
  (await GroupMember.find({ group: groupId, membershipStatus: "Active" }).sort({ joinedAt: 1 }).populate("student", "fullName studentId").lean()).map((m) => ({ id: idOf(m.student), fullName: m.student?.fullName ?? "Student", studentId: m.student?.studentId ?? null, role: m.role }));

// Merging exists to COMPLETE a group. For a student whose group is still below the minimum: the other groups of the
// project whose members, added to theirs, make a group of a valid size (at least the minimum, at most the maximum).
// A group that already has enough members gets no suggestions; every other group is still a normal card to join.
async function mergeSuggestions(student, projects) {
  const result = [];

  for (const project of projects) {
    const membership = await activeMembership(project._id, student._id);
    const mine = membership && (await ProjectGroup.findById(membership.group));
    // merging is the leaders' business: members see no merge panel and cannot propose or answer
    if (!mine || mine.status !== "Active" || membership.role !== "leader") continue;
    const incomplete = mine.memberCount < project.minTeamSize;

    const others = incomplete
      ? await ProjectGroup.find({ project: project._id, status: "Active", _id: { $ne: mine._id }, memberCount: { $gte: Math.max(1, project.minTeamSize - mine.memberCount), $lte: project.maxTeamSize - mine.memberCount } }).lean()
      : [];
    const proposals = await MergeProposal.find({ project: project._id, status: "Pending", $or: [{ fromGroup: mine._id }, { toGroup: mine._id }] }).lean();
    const isLeader = true;

    // a group that already proposed to this one is shown once, as an incoming proposal, never also as a suggestion
    const proposedToMe = new Set(proposals.filter((p) => idOf(p.toGroup) === idOf(mine)).map((p) => idOf(p.fromGroup)));

    const suggestions = [];
    for (const other of others.filter((o) => !proposedToMe.has(idOf(o)))) {
      const sent = proposals.find((p) => idOf(p.fromGroup) === idOf(mine) && idOf(p.toGroup) === idOf(other));
      suggestions.push({
        group: { id: idOf(other), name: other.name, memberCount: other.memberCount, members: await memberList(other._id) },
        combined: mine.memberCount + other.memberCount,
        proposalId: sent ? idOf(sent) : null,
      });
    }
    suggestions.sort((a, b) => b.combined - a.combined || a.group.name.localeCompare(b.group.name));

    // proposals other groups made to this one
    const incoming = [];
    if (isLeader) {
      for (const proposal of proposals.filter((p) => idOf(p.toGroup) === idOf(mine))) {
        const from = await ProjectGroup.findById(proposal.fromGroup).lean();
        if (from && from.status === "Active") incoming.push({ id: idOf(proposal), from: { id: idOf(from), name: from.name, memberCount: from.memberCount, members: await memberList(from._id) }, combined: mine.memberCount + from.memberCount, fits: mine.memberCount + from.memberCount <= project.maxTeamSize });
      }
    }

    result.push({
      projectId: String(project._id),
      courseCode: project.courseCode,
      maxTeamSize: project.maxTeamSize,
      minTeamSize: project.minTeamSize,
      myGroup: { id: idOf(mine), name: mine.name, memberCount: mine.memberCount, isLeader, incomplete, needs: Math.max(0, project.minTeamSize - mine.memberCount) },
      suggestions,
      incoming,
    });
  }

  return result;
}

// The leader of one group asks another group to merge with theirs; the members of the asking group would move over
export async function proposeMerge(student, targetGroupId) {
  const target = await loadGroup(targetGroupId);
  const project = await openProjectFor(student, target.project);

  const membership = await activeMembership(project._id, student._id);
  if (!membership) fail(403, "NOT_IN_GROUP", "You need a group of your own before you can propose a merge.");
  if (membership.role !== "leader") fail(403, "NOT_LEADER", "Only the group leader can propose a merge.");

  const mine = await ProjectGroup.findById(membership.group);
  if (idOf(mine) === idOf(target)) fail(400, "INVALID_MERGE", "That is your own group.");
  if (mine.memberCount >= project.minTeamSize) fail(409, "MERGE_NOT_NEEDED", "Your group already has enough members. Merging is only for completing a group that is below the minimum.");
  const combined = mine.memberCount + target.memberCount;
  if (combined > project.maxTeamSize) fail(409, "MERGE_TOO_BIG", `Together the groups would have ${combined} members, and the maximum is ${project.maxTeamSize}.`);
  if (combined < project.minTeamSize) fail(409, "MERGE_TOO_SMALL", `Together the groups would still have only ${combined} members, and a group needs at least ${project.minTeamSize}.`);
  if (await MergeProposal.exists({ status: "Pending", $or: [{ fromGroup: mine._id, toGroup: target._id }, { fromGroup: target._id, toGroup: mine._id }] })) {
    fail(409, "ALREADY_PROPOSED", "There is already a merge proposal between these two groups.");
  }

  try {
    await MergeProposal.create({ project: project._id, fromGroup: mine._id, toGroup: target._id, proposedBy: student._id });
  } catch (error) {
    if (isDuplicate(error)) fail(409, "ALREADY_PROPOSED", "There is already a merge proposal between these two groups.");
    throw error;
  }

  await createNotification({ recipient: target.leader, title: "A group wants to merge with yours", message: `"${mine.name}" (${mine.memberCount}) proposed to merge into "${target.name}" (${target.memberCount}).`, type: "groupMerge", link: "/group-finder" });
  return { ok: true };
}

export async function withdrawMerge(student, proposalId) {
  if (!mongoose.isValidObjectId(proposalId)) fail(400, "INVALID_ID", "The proposal is not valid.");
  const proposal = await MergeProposal.findById(proposalId);
  if (!proposal || idOf(proposal.proposedBy) !== idOf(student)) fail(404, "PROPOSAL_NOT_FOUND", "That proposal does not exist.");
  if (proposal.status !== "Pending") fail(409, "PROPOSAL_CLOSED", "That proposal has already been answered.");

  proposal.status = "Withdrawn";
  proposal.decidedAt = new Date();
  await proposal.save();
  return { ok: true };
}

// The leader of the receiving group answers. Accepting moves the other group's members in, if they still fit.
export async function answerMerge(student, proposalId, action) {
  if (!mongoose.isValidObjectId(proposalId)) fail(400, "INVALID_ID", "The proposal is not valid.");
  const proposal = await MergeProposal.findById(proposalId);
  if (!proposal) fail(404, "PROPOSAL_NOT_FOUND", "That proposal does not exist.");

  const to = await loadGroup(proposal.toGroup);
  if (idOf(to.leader) !== idOf(student)) fail(403, "NOT_LEADER", "Only the leader of the receiving group can answer.");
  const project = await openProjectFor(student, to.project);
  if (proposal.status !== "Pending") fail(409, "PROPOSAL_CLOSED", "That proposal has already been answered or withdrawn.");

  const from = await ProjectGroup.findById(proposal.fromGroup);
  const close = async (status) => {
    proposal.status = status;
    proposal.decidedAt = new Date();
    await proposal.save();
  };
  if (!from || from.status !== "Active") {
    await close("Cancelled");
    fail(409, "PROPOSAL_CLOSED", "The proposing group no longer exists.");
  }

  const movers = await GroupMember.find({ group: from._id, membershipStatus: "Active" });
  if (action === "decline") {
    await close("Declined");
    await createNotification({ recipient: proposal.proposedBy, title: "Merge declined", message: `"${to.name}" declined to merge with "${from.name}".`, type: "groupMerge", link: "/group-finder" });
    return { ok: true };
  }

  // the seats are taken in ONE atomic step, so the merged group can never go over the maximum
  const taken = await ProjectGroup.findOneAndUpdate(
    { _id: to._id, status: "Active", memberCount: { $lte: project.maxTeamSize - movers.length } },
    { $inc: { memberCount: movers.length } },
    { new: true },
  );
  if (!taken) {
    await close("Cancelled");
    fail(409, "MERGE_TOO_BIG", "The groups no longer fit together within the maximum size.");
  }

  await GroupMember.updateMany({ _id: { $in: movers.map((m) => m._id) } }, { group: to._id, role: "member" });
  from.status = "Disbanded";
  from.memberCount = 0;
  await from.save();
  await close("Accepted");

  await GroupInvitation.updateMany({ group: from._id, status: "Pending" }, { status: "Cancelled", respondedAt: new Date() });
  await JoinRequest.updateMany({ group: from._id, status: "Pending" }, { status: "Cancelled", decidedAt: new Date(), decisionReason: "The group merged into another." });
  await MergeProposal.updateMany({ _id: { $ne: proposal._id }, status: "Pending", $or: [{ fromGroup: from._id }, { toGroup: from._id }] }, { status: "Cancelled", decidedAt: new Date() });

  for (const m of movers) {
    await createNotification({ recipient: m.student, title: "Your group merged", message: `"${from.name}" merged into "${to.name}", which now has ${taken.memberCount} members.`, type: "groupMerge", link: `/course-projects/${project._id}` });
  }
  await logGroup(student, project, "Groups merged", `"${from.name}" merged into "${to.name}" (${taken.memberCount} members).`);
  return { ok: true };
}

// Joins at once when the project lets anyone take a free seat; otherwise sends a request to the group leader
export async function requestToJoin(student, groupId, body = {}) {
  const group = await loadGroup(groupId);
  const project = await openProjectFor(student, group.project);

  if (await activeMembership(project._id, student._id)) fail(409, "ALREADY_IN_GROUP", "You are already in a group for this project.");
  if (group.memberCount >= project.maxTeamSize) fail(409, "GROUP_FULL", "That group is full.");

  if (!project.requireLeaderApproval) {
    await addMember(group, project, student, "member");
    await GroupInvitation.updateMany({ project: project._id, invitedStudent: student._id, status: "Pending" }, { status: "Cancelled", respondedAt: new Date() });
    await cancelRequestsOf(student, project);
    await createNotification({ recipient: group.leader, title: "Someone joined your group", message: `${student.fullName} joined "${group.name}".`, type: "groupRequest", link: `/course-projects/${project._id}` });
    return { joined: true, workspace: await getMyWorkspace(student, project._id) };
  }

  let request;
  try {
    request = await JoinRequest.create({ group: group._id, project: project._id, student: student._id, message: String(body.message ?? "").trim().slice(0, 200) });
  } catch (error) {
    if (isDuplicate(error)) fail(409, "ALREADY_REQUESTED", "You already have a request waiting for this project. Withdraw it before asking another group.");
    throw error;
  }

  await createNotification({ recipient: group.leader, title: "New request to join your group", message: `${student.fullName} asked to join "${group.name}".`, type: "groupRequest", link: `/course-projects/${project._id}` });
  return { joined: false, requestId: String(request._id) };
}

export async function withdrawRequest(student, requestId) {
  if (!mongoose.isValidObjectId(requestId)) fail(400, "INVALID_ID", "The request is not valid.");
  const request = await JoinRequest.findById(requestId);
  if (!request || idOf(request.student) !== idOf(student)) fail(404, "REQUEST_NOT_FOUND", "That request does not exist.");
  if (request.status !== "Pending") fail(409, "REQUEST_CLOSED", "That request has already been answered.");

  request.status = "Withdrawn";
  request.decidedAt = new Date();
  await request.save();
  return { ok: true };
}

// The leader's answer. Accepting checks the seat again, so a group never goes over its maximum.
export async function decideRequest(leader, requestId, action, body = {}) {
  if (!mongoose.isValidObjectId(requestId)) fail(400, "INVALID_ID", "The request is not valid.");
  const request = await JoinRequest.findById(requestId);
  if (!request) fail(404, "REQUEST_NOT_FOUND", "That request does not exist.");

  const group = await loadGroup(request.group);
  if (idOf(group.leader) !== idOf(leader)) fail(403, "NOT_LEADER", "Only the group leader can answer a request.");
  const project = await openProjectFor(leader, group.project);
  if (request.status !== "Pending") fail(409, "REQUEST_CLOSED", "That request has already been answered or withdrawn.");

  const reason = String(body.reason ?? "").trim().slice(0, 200);
  const applicant = await User.findById(request.student);
  const close = async (status, why) => {
    request.status = status;
    request.decidedBy = leader._id;
    request.decidedAt = new Date();
    request.decisionReason = why;
    await request.save();
  };

  if (action === "reject") {
    await close("Rejected", reason);
    await createNotification({ recipient: request.student, title: "Request not accepted", message: `"${group.name}" did not accept your request${reason ? `: ${reason}` : "."}`, type: "groupRequest", link: "/group-finder" });
    return getMyWorkspace(leader, project._id);
  }

  try {
    await addMember(group, project, applicant, "member");
  } catch (error) {
    // the seat went to someone else first, or the applicant joined elsewhere: the request cannot be accepted
    if (error.code === "GROUP_FULL" || error.code === "ALREADY_IN_GROUP") {
      await close(error.code === "GROUP_FULL" ? "Rejected" : "Cancelled", error.code === "GROUP_FULL" ? "The group filled up before the request was accepted." : "The student joined another group.");
      await createNotification({ recipient: request.student, title: "Request not accepted", message: error.code === "GROUP_FULL" ? `"${group.name}" filled up before your request was accepted. You can ask another group.` : `Your request to "${group.name}" is no longer needed.`, type: "groupRequest", link: "/group-finder" });
    }
    throw error;
  }

  await close("Accepted", reason);
  await GroupInvitation.updateMany({ project: project._id, invitedStudent: applicant._id, status: "Pending" }, { status: "Cancelled", respondedAt: new Date() });
  await cancelRequestsOf(applicant, project);
  await createNotification({ recipient: request.student, title: "You joined a group", message: `"${group.name}" accepted your request.`, type: "groupRequest", link: `/course-projects/${project._id}` });
  return getMyWorkspace(leader, project._id);
}
