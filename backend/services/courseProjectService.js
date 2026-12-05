import mongoose from "mongoose";

import AcademicTerm from "../models/AcademicTerm.js";
import Course from "../models/Course.js";
import CourseProject, { MAX_TEAM_LIMIT } from "../models/CourseProject.js";
import GroupAuditLog from "../models/GroupAuditLog.js";

/*
| Feature 3, step 1: the course projects students will form groups for.
|
|   F3-01  create (and edit) a course project: course, size limits, formation deadline
|   F3-02  open it for team formation; it closes BY ITSELF when the deadline passes
|
| A project is Draft -> Open -> Closed. Only an Open project accepts group changes. The deadline is checked
| whenever a project is read or written and once a minute by the server, so no one has to remember to close it.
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

/* ----------------------------------------------------------------------------------- auto close */

// Closes every Open project whose deadline has passed. Safe to call as often as needed.
export async function closeExpiredProjects(now = new Date()) {
  const due = await CourseProject.find({ status: "Open", formationDeadline: { $lte: now } });

  for (const project of due) {
    // The status filter makes two callers racing each other close the project only once
    const closed = await CourseProject.findOneAndUpdate(
      { _id: project._id, status: "Open" },
      { status: "Closed", closedAt: project.formationDeadline, closedBy: "deadline" },
      { new: true },
    );
    if (closed) {
      await log(null, { action: "Closed automatically", project: closed, summary: `Team formation for ${closed.courseCode} closed by itself at its deadline.`, before: { status: "Open" }, after: { status: "Closed" } });
    }
  }

  return due.length;
}

/* ---------------------------------------------------------------------------------------- views */

function projectView(project, now = new Date()) {
  const deadline = new Date(project.formationDeadline);
  return {
    id: String(project._id),
    courseCode: project.courseCode,
    title: project.title,
    description: project.description,
    minTeamSize: project.minTeamSize,
    maxTeamSize: project.maxTeamSize,
    formationDeadline: project.formationDeadline,
    requireLeaderApproval: project.requireLeaderApproval,
    status: project.status,
    openedAt: project.openedAt ?? null,
    closedAt: project.closedAt ?? null,
    closedBy: project.closedBy ?? null,
    msLeft: project.status === "Open" ? Math.max(0, deadline - now) : null,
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

export async function listProjects({ status } = {}) {
  await closeExpiredProjects();

  const filter = PROJECT_FILTER.has(status) ? { status } : {};
  const projects = await CourseProject.find(filter).populate("term", "academicYear season").sort({ formationDeadline: 1 });
  return projects.map((p) => projectView(p));
}
const PROJECT_FILTER = new Set(["Draft", "Open", "Closed"]);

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

function readDeadline(value, now = new Date()) {
  const date = new Date(value);
  if (value === undefined || value === null || value === "" || Number.isNaN(date.getTime())) {
    fail(400, "INVALID_DEADLINE", "Give the formation deadline as a date and time.");
  }
  if (date <= now) fail(400, "INVALID_DEADLINE", "The formation deadline must be in the future.");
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

const snapshot = (p) => ({ title: p.title, minTeamSize: p.minTeamSize, maxTeamSize: p.maxTeamSize, formationDeadline: p.formationDeadline, requireLeaderApproval: p.requireLeaderApproval, status: p.status });

export async function createProject(user, body = {}) {
  await closeExpiredProjects();

  const course = await Course.findOne({ code: String(body.courseCode ?? "").trim() });
  if (!course) fail(404, "COURSE_NOT_FOUND", "Choose a course from the list.");

  const term = await currentTerm();
  if (!term) fail(409, "NO_TERM", "There is no academic term yet, so a project cannot be created.");

  if (await CourseProject.exists({ course: course._id, term: term._id })) {
    fail(409, "PROJECT_EXISTS", `${course.code} already has a project this term. Edit it instead.`);
  }

  const [minTeamSize, maxTeamSize] = readSizes(body.minTeamSize ?? 3, body.maxTeamSize ?? 5);
  const project = await CourseProject.create({
    course: course._id,
    courseCode: course.code,
    term: term._id,
    title: String(body.title ?? "").trim() || `${course.code} team project`,
    description: String(body.description ?? "").trim(),
    minTeamSize,
    maxTeamSize,
    formationDeadline: readDeadline(body.formationDeadline),
    requireLeaderApproval: body.requireLeaderApproval !== false,
    createdBy: user._id,
  });

  await log(user, { action: "Project created", project, summary: `Project "${project.title}" was created for ${project.courseCode}.`, after: snapshot(project) });
  return projectView(await project.populate("term", "academicYear season"));
}

export async function updateProject(user, projectId, body = {}) {
  await closeExpiredProjects();
  const project = await load(projectId);
  const before = snapshot(project);

  if (project.status === "Closed") {
    fail(409, "PROJECT_CLOSED", "Team formation is closed. Reopen it with a new deadline to change it.");
  }

  const sizesSent = body.minTeamSize !== undefined || body.maxTeamSize !== undefined;
  if (project.status === "Open" && sizesSent) {
    fail(409, "PROJECT_OPEN", "While team formation is open only the deadline, the title and the approval rule can change.");
  }

  if (body.title !== undefined) {
    const title = String(body.title).trim();
    if (!title) fail(400, "MISSING_FIELD", "The project needs a title.");
    project.title = title;
  }
  if (body.description !== undefined) project.description = String(body.description).trim();
  if (body.formationDeadline !== undefined) project.formationDeadline = readDeadline(body.formationDeadline);
  if (body.requireLeaderApproval !== undefined) project.requireLeaderApproval = body.requireLeaderApproval === true;
  if (sizesSent) [project.minTeamSize, project.maxTeamSize] = readSizes(body.minTeamSize ?? project.minTeamSize, body.maxTeamSize ?? project.maxTeamSize);

  await project.save();
  await log(user, { action: "Project edited", project, summary: `Project "${project.title}" was edited.`, before, after: snapshot(project) });
  return projectView(project);
}

// Draft -> Open, or Closed -> Open with a new deadline
export async function openProject(user, projectId, body = {}) {
  await closeExpiredProjects();
  const project = await load(projectId);
  const before = snapshot(project);

  if (project.status === "Open") fail(409, "ALREADY_OPEN", "Team formation is already open.");

  const reopening = project.status === "Closed";
  // A closed project needs a fresh deadline, otherwise it would close again at once
  project.formationDeadline = readDeadline(reopening ? body.formationDeadline : body.formationDeadline ?? project.formationDeadline);
  project.status = "Open";
  project.openedAt = new Date();
  project.closedAt = undefined;
  project.closedBy = undefined;

  await project.save();
  await log(user, { action: reopening ? "Project reopened" : "Project opened", project, summary: `Team formation for ${project.courseCode} ${reopening ? "was reopened" : "was opened"}; it closes by itself at the deadline.`, before, after: snapshot(project) });
  return projectView(project);
}

export async function closeProject(user, projectId) {
  await closeExpiredProjects();
  const project = await load(projectId);
  const before = snapshot(project);

  if (project.status !== "Open") fail(409, "NOT_OPEN", "Only an open project can be closed.");

  project.status = "Closed";
  project.closedAt = new Date();
  project.closedBy = "coordinator";

  await project.save();
  await log(user, { action: "Project closed", project, summary: `Team formation for ${project.courseCode} was closed by the Coordinator.`, before, after: snapshot(project) });
  return projectView(project);
}
