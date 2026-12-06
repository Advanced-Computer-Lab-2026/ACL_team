import mongoose from "mongoose";

import AcademicTerm from "../models/AcademicTerm.js";
import Course from "../models/Course.js";
import CourseProject, { MAX_TEAM_LIMIT } from "../models/CourseProject.js";
import GroupAuditLog from "../models/GroupAuditLog.js";
import GroupInvitation from "../models/GroupInvitation.js";
import GroupMember from "../models/GroupMember.js";
import JoinRequest from "../models/JoinRequest.js";
import ProjectGroup from "../models/ProjectGroup.js";
import Slot from "../models/Slot.js"; // registers the model that a schedule's slots are populated from
import StudentSchedule from "../models/StudentSchedule.js";
import { finalizeProject, formationStats } from "./groupFinalizeService.js";

/*
| Feature 3, step 1: the course projects students will form groups for.
|
|   F3-01  the Coordinator sets a project up: course, group size limits, opening date, formation deadline
|   F3-02  the system runs it: the project APPEARS to students on its opening date and CLOSES BY ITSELF at the deadline
|
| A project is Scheduled -> Open -> Closed, driven by the two dates. Only an Open project accepts group changes.
| The dates are checked whenever projects are read or written and once a minute by the server, so nobody has to
| remember to open or close anything. The Coordinator can still open early, close early or reopen.
*/

export class CourseProjectError extends Error {
  constructor(status, code, message) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

const fail = (status, code, message) => {
  throw new CourseProjectError(status, code, message);
};

async function log(actor, { action, project, summary, reason, before, after }) {
  await GroupAuditLog.create({ actor: actor?._id, action, project: project._id, summary, reason, before, after });
}

/* ------------------------------------------------------------------------------ automatic status */

// Opens every project whose opening date has come and closes every one whose deadline has passed.
// Safe to call as often as needed: each change is made once and logged once.
export async function syncProjectStatuses(now = new Date()) {
  let changed = 0;

  const toOpen = await CourseProject.find({ status: "Scheduled", formationOpensAt: { $lte: now }, formationDeadline: { $gt: now } });
  for (const project of toOpen) {
    // The status filter makes two callers racing each other change the project only once
    const opened = await CourseProject.findOneAndUpdate({ _id: project._id, status: "Scheduled" }, { status: "Open", openedAt: project.formationOpensAt }, { new: true });
    if (opened) {
      changed += 1;
      await log(null, { action: "Opened automatically", project: opened, summary: `${opened.courseCode} appeared to its students: team formation opened by itself on its opening date.`, before: { status: "Scheduled" }, after: { status: "Open" } });
    }
  }

  const toClose = await CourseProject.find({ status: { $in: ["Scheduled", "Open"] }, formationDeadline: { $lte: now } });
  for (const project of toClose) {
    const closed = await CourseProject.findOneAndUpdate({ _id: project._id, status: project.status }, { status: "Closed", closedAt: project.formationDeadline, closedBy: "deadline" }, { new: true });
    if (closed) {
      changed += 1;
      await log(null, { action: "Closed automatically", project: closed, summary: `Team formation for ${closed.courseCode} closed by itself at its deadline.`, before: { status: project.status }, after: { status: "Closed" } });
      await finalizeProject(closed._id);
    }
  }

  return changed;
}

/* ---------------------------------------------------------------------------------------- views */

function projectView(project, now = new Date()) {
  const opens = new Date(project.formationOpensAt);
  const deadline = new Date(project.formationDeadline);
  return {
    id: String(project._id),
    courseCode: project.courseCode,
    courseName: project.course?.name ?? null,
    title: project.title,
    description: project.description,
    minTeamSize: project.minTeamSize,
    maxTeamSize: project.maxTeamSize,
    formationOpensAt: project.formationOpensAt,
    formationDeadline: project.formationDeadline,
    requireLeaderApproval: project.requireLeaderApproval,
    status: project.status,
    openedAt: project.openedAt ?? null,
    closedAt: project.closedAt ?? null,
    closedBy: project.closedBy ?? null,
    msUntilOpen: project.status === "Scheduled" ? Math.max(0, opens - now) : null,
    msLeft: project.status === "Open" ? Math.max(0, deadline - now) : null,
    finalization: project.finalization ?? null,
    term: project.term?.academicYear ? `${project.term.season} ${project.term.academicYear}` : null,
  };
}

async function currentTerm() {
  const now = new Date();
  return (
    (await AcademicTerm.findOne({ termStart: { $lte: now }, termEnd: { $gte: now } }).sort({ termStart: -1 })) ??
    (await AcademicTerm.findOne().sort({ termStart: -1 }))
  );
}

async function load(projectId) {
  if (!mongoose.isValidObjectId(projectId)) fail(400, "INVALID_ID", "The project is not valid.");
  const project = await CourseProject.findById(projectId).populate("term", "academicYear season");
  if (!project) fail(404, "PROJECT_NOT_FOUND", "That project does not exist.");
  return project;
}

/* --------------------------------------------------------------------------------------- reading */

const STATUS_FILTER = new Set(["Scheduled", "Open", "Closed"]);

export async function listProjects({ status } = {}) {
  await syncProjectStatuses();

  const filter = STATUS_FILTER.has(status) ? { status } : {};
  const projects = await CourseProject.find(filter).populate("term", "academicYear season").sort({ formationDeadline: 1 });
  // read only numbers for the Coordinator and the Administrator: groups formed and students still without one
  return Promise.all(projects.map(async (p) => ({ ...projectView(p), stats: p.status === "Scheduled" ? null : await formationStats(p) })));
}

// What a student sees: the projects of the courses in their schedule this term. A project is shown as soon as
// it is Open (and as "opens on ..." before that), and stays visible after it closes.
export async function projectsForStudent(student) {
  await syncProjectStatuses();

  const projects = await CourseProject.find().populate("term", "academicYear season").populate("course", "name").sort({ formationDeadline: 1 });
  const schedules = await StudentSchedule.find({ student: student._id, term: { $in: projects.map((p) => p.term?._id) } })
    .populate({ path: "slots", select: "course" })
    .select("term courses slots")
    .lean();

  // The courses of each term the student takes, from the chosen courses and from the slots they hold
  const taking = new Map();
  for (const schedule of schedules) {
    const set = taking.get(String(schedule.term)) ?? new Set();
    for (const course of schedule.courses ?? []) set.add(String(course));
    for (const slot of schedule.slots ?? []) if (slot.course) set.add(String(slot.course));
    taking.set(String(schedule.term), set);
  }

  return projects.filter((p) => taking.get(String(p.term?._id))?.has(String(p.course?._id)));
}

export async function listMyProjects(student) {
  const mine = await projectsForStudent(student);
  const ids = mine.map((p) => p._id);

  // where the student stands in each project: their group, and the invitations waiting for an answer
  const [memberships, invitations, myRequests] = await Promise.all([
    GroupMember.find({ project: { $in: ids }, student: student._id, membershipStatus: "Active" }).populate("group", "name memberCount origin").lean(),
    GroupInvitation.find({ project: { $in: ids }, invitedStudent: student._id, status: "Pending" }).select("project").lean(),
    JoinRequest.find({ project: { $in: ids }, student: student._id, status: "Pending" }).populate("group", "name").lean(),
  ]);
  // requests waiting for the leaders of the groups this student leads
  const leading = memberships.filter((m) => m.role === "leader").map((m) => m.group?._id);
  const waiting = await JoinRequest.aggregate([{ $match: { group: { $in: leading }, status: "Pending" } }, { $group: { _id: "$group", n: { $sum: 1 } } }]);
  const waitingFor = new Map(waiting.map((w) => [String(w._id), w.n]));
  // the people in each of those groups, so a student sees their team without opening anything
  const teammates = await GroupMember.find({ group: { $in: memberships.map((m) => m.group?._id) }, membershipStatus: "Active" }).sort({ joinedAt: 1 }).populate("student", "fullName studentId").lean();
  const teamOf = new Map();
  for (const t of teammates) teamOf.set(String(t.group), [...(teamOf.get(String(t.group)) ?? []), { name: t.student?.fullName ?? "Student", studentId: t.student?.studentId ?? "", role: t.role }]);
  const requestIn = new Map(myRequests.map((r) => [String(r.project), r.group?.name ?? "a group"]));
  const groupOf = new Map(memberships.map((m) => [String(m.project), { name: m.group?.name, role: m.role, memberCount: m.group?.memberCount ?? 0, origin: m.group?.origin ?? "students", members: teamOf.get(String(m.group?._id)) ?? [], pendingRequests: m.role === "leader" ? waitingFor.get(String(m.group?._id)) ?? 0 : 0 }]));
  const invitedIn = new Map();
  for (const i of invitations) invitedIn.set(String(i.project), (invitedIn.get(String(i.project)) ?? 0) + 1);

  return mine.map((p) => ({ ...projectView(p), myGroup: groupOf.get(String(p._id)) ?? null, pendingInvitations: invitedIn.get(String(p._id)) ?? 0, myRequestTo: requestIn.get(String(p._id)) ?? null }));
}

// The courses a project can be created for, and whether they already have one this term
export async function listCourses() {
  const term = await currentTerm();
  const [courses, taken] = await Promise.all([
    Course.find({ active: { $ne: false } }).select("code name courseType").sort({ code: 1 }).lean(),
    term ? CourseProject.find({ term: term._id }).select("courseCode").lean() : [],
  ]);
  const used = new Set(taken.map((p) => p.courseCode));

  return courses.map((c) => ({ code: c.code, name: c.name, hasProject: used.has(c.code) }));
}

export async function listAudit({ projectId, limit = 100 } = {}) {
  const filter = mongoose.isValidObjectId(projectId) ? { project: projectId } : {};
  const entries = await GroupAuditLog.find(filter)
    .sort({ createdAt: -1 })
    .limit(Math.min(Number(limit) || 100, 300))
    .populate("actor", "fullName role")
    .populate("project", "courseCode title")
    .lean();

  return entries.map((e) => ({
    id: String(e._id),
    action: e.action,
    summary: e.summary,
    reason: e.reason ?? null,
    actor: e.actor ? { name: e.actor.fullName, role: e.actor.role } : { name: "System", role: "system" },
    project: e.project ? { id: String(e.project._id), courseCode: e.project.courseCode, title: e.project.title } : null,
    createdAt: e.createdAt,
  }));
}

/* ---------------------------------------------------------------------------------------- writing */

function readDate(value, label) {
  const date = new Date(value);
  if (value === undefined || value === null || value === "" || Number.isNaN(date.getTime())) {
    fail(400, "INVALID_DATE", `Give the ${label} as a date and time.`);
  }
  return date;
}

function readDeadline(value, opensAt, now = new Date()) {
  const date = readDate(value, "formation deadline");
  if (date <= now) fail(400, "INVALID_DEADLINE", "The formation deadline must be in the future.");
  if (date <= opensAt) fail(400, "INVALID_DEADLINE", "The project must close after it opens.");
  return date;
}

function readSizes(min, max) {
  const lo = Number(min);
  const hi = Number(max);
  if (!Number.isInteger(lo) || !Number.isInteger(hi) || lo < 1 || hi < 2 || hi > MAX_TEAM_LIMIT) {
    fail(400, "INVALID_SIZE", `Team sizes must be whole numbers, at least 1 and at most ${MAX_TEAM_LIMIT}.`);
  }
  if (lo > hi) fail(400, "INVALID_SIZE", "The minimum team size cannot be larger than the maximum.");
  return [lo, hi];
}

const snapshot = (p) => ({ title: p.title, minTeamSize: p.minTeamSize, maxTeamSize: p.maxTeamSize, formationOpensAt: p.formationOpensAt, formationDeadline: p.formationDeadline, requireLeaderApproval: p.requireLeaderApproval, status: p.status });

export async function createProject(user, body = {}) {
  await syncProjectStatuses();

  const course = await Course.findOne({ code: String(body.courseCode ?? "").trim() });
  if (!course) fail(404, "COURSE_NOT_FOUND", "Choose a course from the list.");

  const term = await currentTerm();
  if (!term) fail(409, "NO_TERM", "There is no academic term yet, so a project cannot be created.");

  if (await CourseProject.exists({ course: course._id, term: term._id })) {
    fail(409, "PROJECT_EXISTS", `${course.code} already has a project this term. Edit it instead.`);
  }

  const [minTeamSize, maxTeamSize] = readSizes(body.minTeamSize ?? 3, body.maxTeamSize ?? 5);
  const formationOpensAt = readDate(body.formationOpensAt, "opening date");
  const formationDeadline = readDeadline(body.formationDeadline, formationOpensAt);

  const project = await CourseProject.create({
    course: course._id,
    courseCode: course.code,
    term: term._id,
    title: String(body.title ?? "").trim() || `${course.code} team project`,
    description: String(body.description ?? "").trim(),
    minTeamSize,
    maxTeamSize,
    formationOpensAt,
    formationDeadline,
    requireLeaderApproval: body.requireLeaderApproval !== false,
    createdBy: user._id,
  });

  await log(user, { action: "Project created", project, summary: `Project "${project.title}" was created for ${project.courseCode}; it opens on its own on the opening date.`, after: snapshot(project) });
  await syncProjectStatuses(); // an opening date that is already past opens it straight away
  return projectView(await load(project._id));
}

export async function updateProject(user, projectId, body = {}) {
  await syncProjectStatuses();
  const project = await load(projectId);
  const before = snapshot(project);

  if (project.status === "Closed") {
    fail(409, "PROJECT_CLOSED", "Team formation is closed. Reopen it with a new deadline to change it.");
  }

  const sizesSent = body.minTeamSize !== undefined || body.maxTeamSize !== undefined;
  if (project.status === "Open" && (sizesSent || body.formationOpensAt !== undefined)) {
    fail(409, "PROJECT_OPEN", "While team formation is open only the deadline, the title and the approval rule can change.");
  }

  if (body.title !== undefined) {
    const title = String(body.title).trim();
    if (!title) fail(400, "MISSING_FIELD", "The project needs a title.");
    project.title = title;
  }
  if (body.description !== undefined) project.description = String(body.description).trim();
  if (body.formationOpensAt !== undefined) project.formationOpensAt = readDate(body.formationOpensAt, "opening date");
  if (body.formationDeadline !== undefined || body.formationOpensAt !== undefined) {
    project.formationDeadline = readDeadline(body.formationDeadline ?? project.formationDeadline, project.formationOpensAt);
  }
  if (body.requireLeaderApproval !== undefined) project.requireLeaderApproval = body.requireLeaderApproval === true;
  if (sizesSent) [project.minTeamSize, project.maxTeamSize] = readSizes(body.minTeamSize ?? project.minTeamSize, body.maxTeamSize ?? project.maxTeamSize);

  await project.save();
  await log(user, { action: "Project edited", project, summary: `Project "${project.title}" was edited.`, before, after: snapshot(project) });
  await syncProjectStatuses();
  return projectView(await load(projectId));
}

// Open before the opening date (Scheduled -> Open), or reopen a Closed project with a new deadline
export async function openProject(user, projectId, body = {}) {
  await syncProjectStatuses();
  const project = await load(projectId);
  const before = snapshot(project);

  if (project.status === "Open") fail(409, "ALREADY_OPEN", "Team formation is already open.");

  const reopening = project.status === "Closed";
  // A closed project needs a fresh deadline, otherwise it would close again at once
  project.formationDeadline = readDeadline(reopening ? body.formationDeadline : body.formationDeadline ?? project.formationDeadline, new Date(0));
  if (!reopening || project.formationOpensAt > new Date()) project.formationOpensAt = new Date();
  project.status = "Open";
  project.openedAt = new Date();
  project.closedAt = undefined;
  project.closedBy = undefined;
  // a reopened project is settled again when it next closes
  project.finalizedAt = undefined;
  project.finalization = undefined;

  await project.save();
  await log(user, { action: reopening ? "Project reopened" : "Project opened early", project, summary: `Team formation for ${project.courseCode} ${reopening ? "was reopened" : "was opened before its opening date"}; it closes by itself at the deadline.`, before, after: snapshot(project) });
  return projectView(project);
}

export async function closeProject(user, projectId) {
  await syncProjectStatuses();
  const project = await load(projectId);
  const before = snapshot(project);

  if (project.status !== "Open") fail(409, "NOT_OPEN", "Only an open project can be closed.");

  project.status = "Closed";
  project.closedAt = new Date();
  project.closedBy = "coordinator";

  await project.save();
  await finalizeProject(project._id);
  await log(user, { action: "Project closed", project, summary: `Team formation for ${project.courseCode} was closed by the Coordinator.`, before, after: snapshot(project) });
  return projectView(await load(projectId));
}
