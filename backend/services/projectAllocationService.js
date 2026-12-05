import mongoose from "mongoose";

import AllocationRound, { ALLOCATION_POLICIES } from "../models/AllocationRound.js";
import Course from "../models/Course.js";
import ProjectAuditLog from "../models/ProjectAuditLog.js";
import ProjectTopic, { GRADES } from "../models/ProjectTopic.js";
import Supervisor from "../models/Supervisor.js";

/*
| Bachelor-project allocation, steps 1 and 2: the round the Coordinator sets up and the topic catalogue they
| open for it.
|
|   F1-01  create (and edit) an allocation round
|   F1-02  browse the catalogue of topics and supervisors
|   F1-03  open or close topics for the round and change their capacity
|   F1-04  set a topic's eligibility rule
|   F1-05  see each supervisor's workload against their maximum
|
| Rules: one round is Open at a time; a supervisor's open topics together never exceed their maximum;
| a topic's capacity never drops below the students already allocated to it; every change is logged.
*/

export class ProjectAllocationError extends Error {
  constructor(status, code, message) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

const PROGRAMS = ["CS", "DMET"];
const idOf = (value) => String(value?._id ?? value ?? "");
const isId = (value) => mongoose.isValidObjectId(value);

function assertId(value, what) {
  if (!isId(value)) throw new ProjectAllocationError(400, "INVALID_ID", `The ${what} is not valid.`);
}

// The students already allocated to a topic. Allocation itself arrives in a later step, so nobody is yet.
async function allocatedCount() {
  return 0;
}

async function log(actor, { action, entityType, entity, round, summary, before, after }) {
  await ProjectAuditLog.create({
    actor: actor._id,
    action,
    entityType,
    entityId: entity._id,
    round: round?._id ?? round,
    summary,
    before,
    after,
  });
}

/* ------------------------------------------------------------------------------------------- rounds */

function parseDate(value, label) {
  const date = new Date(value);
  if (value === undefined || value === null || value === "" || Number.isNaN(date.getTime())) {
    throw new ProjectAllocationError(400, "INVALID_DATE", `${label} must be a valid date.`);
  }
  return date;
}

function roundView(round) {
  return {
    id: String(round._id),
    name: round.name,
    opensAt: round.opensAt,
    closesAt: round.closesAt,
    maxChoices: round.maxChoices,
    policy: round.policy,
    eligibility: { programs: round.eligibility?.programs ?? [], requireBachelorEligible: round.eligibility?.requireBachelorEligible ?? true },
    status: round.status,
    createdAt: round.createdAt,
  };
}

function checkRoundFields({ name, opensAt, closesAt, maxChoices, policy, programs }) {
  const clean = {};

  if (name !== undefined) {
    const text = String(name).trim();
    if (!text) throw new ProjectAllocationError(400, "NAME_REQUIRED", "Give the round a name.");
    if (text.length > 80) throw new ProjectAllocationError(400, "NAME_TOO_LONG", "The name can be at most 80 characters.");
    clean.name = text;
  }
  if (opensAt !== undefined) clean.opensAt = parseDate(opensAt, "The opening date");
  if (closesAt !== undefined) clean.closesAt = parseDate(closesAt, "The closing date");
  if (maxChoices !== undefined) {
    const n = Number(maxChoices);
    if (!Number.isInteger(n) || n < 1 || n > 10) {
      throw new ProjectAllocationError(400, "INVALID_CHOICES", "A student can rank between 1 and 10 topics.");
    }
    clean.maxChoices = n;
  }
  if (policy !== undefined) {
    if (!ALLOCATION_POLICIES.includes(policy)) {
      throw new ProjectAllocationError(400, "INVALID_POLICY", `The policy must be one of: ${ALLOCATION_POLICIES.join(", ")}.`);
    }
    clean.policy = policy;
  }
  if (programs !== undefined) {
    if (!Array.isArray(programs) || programs.length === 0 || programs.some((p) => !PROGRAMS.includes(p))) {
      throw new ProjectAllocationError(400, "INVALID_PROGRAMS", `Choose at least one program from: ${PROGRAMS.join(", ")}.`);
    }
    clean.programs = [...new Set(programs)];
  }
  return clean;
}

export async function createRound(user, body = {}) {
  const clean = checkRoundFields(body);

  if (!clean.name) throw new ProjectAllocationError(400, "MISSING_FIELD", "Give the round a name.");
  if (!clean.opensAt) throw new ProjectAllocationError(400, "MISSING_FIELD", "The round needs an opening date.");
  if (!clean.closesAt) throw new ProjectAllocationError(400, "MISSING_FIELD", "The round needs a closing date.");
  if (clean.closesAt <= clean.opensAt) {
    throw new ProjectAllocationError(400, "INVALID_DATES", "The round must close after it opens.");
  }

  const active = await AllocationRound.findOne({ status: { $in: ["Draft", "Open"] } }).lean();
  if (active) {
    throw new ProjectAllocationError(409, "ROUND_IN_PROGRESS", `"${active.name}" is still ${active.status === "Draft" ? "being set up" : "open"}. Edit it, or close it, before creating another round.`);
  }

  const round = await AllocationRound.create({
    name: clean.name,
    opensAt: clean.opensAt,
    closesAt: clean.closesAt,
    maxChoices: clean.maxChoices ?? 5,
    policy: clean.policy ?? "gpa-serial",
    eligibility: { programs: clean.programs ?? PROGRAMS, requireBachelorEligible: body.requireBachelorEligible !== false },
    createdBy: user._id,
  });

  await log(user, { action: "Round created", entityType: "Round", entity: round, round, summary: `Round "${round.name}" was created.`, after: roundView(round) });

  return roundView(round);
}

export async function listRounds() {
  const rounds = await AllocationRound.find().sort({ createdAt: -1 }).lean();
  return rounds.map(roundView);
}

// The round being set up or collecting rankings: the newest one that is Draft or Open
export async function getCurrentRound() {
  const round = await AllocationRound.findOne({ status: { $in: ["Draft", "Open"] } }).sort({ createdAt: -1 }).lean();
  if (!round) return null;

  const openTopics = await ProjectTopic.countDocuments({ round: round._id, status: "Open" });
  return { ...roundView(round), openTopics };
}

async function loadRound(roundId) {
  assertId(roundId, "round id");
  const round = await AllocationRound.findById(roundId);
  if (!round) throw new ProjectAllocationError(404, "ROUND_NOT_FOUND", "That allocation round does not exist.");
  return round;
}

export async function updateRound(user, roundId, body = {}) {
  const round = await loadRound(roundId);

  if (!["Draft", "Open"].includes(round.status)) {
    throw new ProjectAllocationError(409, "ROUND_LOCKED", `A round that is ${round.status} can no longer be edited.`);
  }

  const clean = checkRoundFields(body);

  // Once students are ranking, only the closing date and the policy may change
  if (round.status === "Open") {
    const locked = ["name", "opensAt", "maxChoices", "programs"].filter((f) => clean[f] !== undefined);
    if (locked.length) {
      throw new ProjectAllocationError(409, "ROUND_OPEN", "While a round is open only its closing date and policy can change.");
    }
  }

  const before = roundView(round);

  if (clean.name !== undefined) round.name = clean.name;
  if (clean.opensAt !== undefined) round.opensAt = clean.opensAt;
  if (clean.closesAt !== undefined) round.closesAt = clean.closesAt;
  if (clean.maxChoices !== undefined) round.maxChoices = clean.maxChoices;
  if (clean.policy !== undefined) round.policy = clean.policy;
  if (clean.programs !== undefined) round.eligibility.programs = clean.programs;
  if (body.requireBachelorEligible !== undefined) round.eligibility.requireBachelorEligible = Boolean(body.requireBachelorEligible);

  if (round.closesAt <= round.opensAt) {
    throw new ProjectAllocationError(400, "INVALID_DATES", "The round must close after it opens.");
  }

  await round.save();
  await log(user, { action: "Round edited", entityType: "Round", entity: round, round, summary: `Round "${round.name}" was edited.`, before, after: roundView(round) });

  return roundView(round);
}

export async function openRound(user, roundId) {
  const round = await loadRound(roundId);

  if (round.status !== "Draft") {
    throw new ProjectAllocationError(409, "NOT_DRAFT", `Only a Draft round can be opened; this one is ${round.status}.`);
  }

  const another = await AllocationRound.findOne({ status: "Open", _id: { $ne: round._id } }).lean();
  if (another) {
    throw new ProjectAllocationError(409, "ANOTHER_ROUND_OPEN", `"${another.name}" is still open. Close it before opening another round.`);
  }

  const openTopics = await ProjectTopic.countDocuments({ round: round._id, status: "Open" });
  if (openTopics === 0) {
    throw new ProjectAllocationError(409, "NO_OPEN_TOPICS", "Open at least one topic for this round before opening it to students.");
  }

  round.status = "Open";
  await round.save();
  await log(user, { action: "Round opened", entityType: "Round", entity: round, round, summary: `Round "${round.name}" was opened to students with ${openTopics} topics.` });

  return roundView(round);
}

export async function closeRound(user, roundId) {
  const round = await loadRound(roundId);

  if (round.status !== "Open") {
    throw new ProjectAllocationError(409, "NOT_OPEN", `Only an Open round can be closed; this one is ${round.status}.`);
  }

  round.status = "Closed";
  await round.save();
  await log(user, { action: "Round closed", entityType: "Round", entity: round, round, summary: `Round "${round.name}" was closed. Rankings are locked.` });

  return roundView(round);
}

/* -------------------------------------------------------------------------------- topics, supervisors */

function topicView(topic, supervisor, extra = {}) {
  return {
    id: String(topic._id),
    title: topic.title,
    description: topic.description,
    tags: topic.tags,
    area: topic.tags[0] ?? "General",
    difficulty: topic.difficulty,
    capacity: topic.capacity,
    requiredCourses: topic.requiredCourses ?? [],
    minGpa: topic.minGpa ?? 0,
    programs: topic.programs ?? [],
    status: topic.status,
    round: topic.round ? String(topic.round) : null,
    supervisor: supervisor
      ? { id: String(supervisor._id), name: `${supervisor.title} ${supervisor.fullName}`, email: supervisor.email, department: supervisor.department, officeHours: supervisor.officeHours, maxStudents: supervisor.maxStudents }
      : null,
    ...extra,
  };
}

export async function listTopics({ area, supervisor, status, q } = {}) {
  const filter = {};

  if (area) filter.tags = area;
  if (supervisor) {
    assertId(supervisor, "supervisor id");
    filter.supervisor = supervisor;
  }
  if (status) {
    if (!["Open", "Closed"].includes(status)) throw new ProjectAllocationError(400, "INVALID_STATUS", "Status must be Open or Closed.");
    filter.status = status;
  }

  const topics = await ProjectTopic.find(filter).sort({ title: 1 }).lean();
  const supervisors = await Supervisor.find({ _id: { $in: topics.map((t) => t.supervisor) } }).lean();
  const byId = new Map(supervisors.map((s) => [String(s._id), s]));

  let rows = topics.map((t) => topicView(t, byId.get(String(t.supervisor))));

  const needle = String(q ?? "").trim().toLowerCase();
  if (needle) {
    rows = rows.filter((t) => `${t.title} ${t.description} ${t.tags.join(" ")} ${t.supervisor?.name ?? ""}`.toLowerCase().includes(needle));
  }

  const areas = [...new Set((await ProjectTopic.find().select("tags").lean()).map((t) => t.tags[0]).filter(Boolean))].sort();

  return { topics: rows, areas };
}

async function loadTopic(topicId) {
  assertId(topicId, "topic id");
  const topic = await ProjectTopic.findById(topicId);
  if (!topic) throw new ProjectAllocationError(404, "TOPIC_NOT_FOUND", "That topic does not exist.");
  return topic;
}

// The seats a supervisor offers in a round, counting the topic about to change as it will be after the change
async function supervisorLoad(supervisorId, roundId, { exceptTopicId, addCapacity = 0 } = {}) {
  const others = await ProjectTopic.find({ supervisor: supervisorId, round: roundId, status: "Open", ...(exceptTopicId ? { _id: { $ne: exceptTopicId } } : {}) }).select("capacity").lean();
  return others.reduce((sum, t) => sum + t.capacity, 0) + addCapacity;
}

async function assertWithinSupervisorMax(topic, roundId, capacity) {
  const supervisor = await Supervisor.findById(topic.supervisor).lean();
  const load = await supervisorLoad(topic.supervisor, roundId, { exceptTopicId: topic._id, addCapacity: capacity });

  if (supervisor && load > supervisor.maxStudents) {
    throw new ProjectAllocationError(
      409,
      "SUPERVISOR_FULL",
      `${supervisor.title} ${supervisor.fullName} would supervise ${load} students in this round, above their maximum of ${supervisor.maxStudents}.`
    );
  }
}

async function targetRound(roundId) {
  if (roundId) return loadRound(roundId);

  const current = await AllocationRound.findOne({ status: { $in: ["Draft", "Open"] } }).sort({ createdAt: -1 });
  if (!current) throw new ProjectAllocationError(409, "NO_ROUND", "Create an allocation round first.");
  return current;
}

export async function setTopicStatus(user, topicId, { status, roundId } = {}) {
  if (!["Open", "Closed"].includes(status)) throw new ProjectAllocationError(400, "INVALID_STATUS", "Status must be Open or Closed.");

  const topic = await loadTopic(topicId);
  const before = { status: topic.status, round: topic.round ? String(topic.round) : null };

  if (status === "Open") {
    if (topic.status === "Open") return topicView(topic.toObject(), await Supervisor.findById(topic.supervisor).lean());

    const round = await targetRound(roundId);
    if (!["Draft", "Open"].includes(round.status)) {
      throw new ProjectAllocationError(409, "ROUND_LOCKED", `Topics can only be opened for a Draft or Open round; "${round.name}" is ${round.status}.`);
    }

    await assertWithinSupervisorMax(topic, round._id, topic.capacity);
    topic.status = "Open";
    topic.round = round._id;
  } else {
    if (topic.status === "Closed") return topicView(topic.toObject(), await Supervisor.findById(topic.supervisor).lean());

    const round = topic.round ? await AllocationRound.findById(topic.round).lean() : null;
    if (round && !["Draft", "Open"].includes(round.status)) {
      throw new ProjectAllocationError(409, "ROUND_LOCKED", `The round "${round.name}" is ${round.status}, so its topics can no longer be closed.`);
    }
    if ((await allocatedCount(topic._id)) > 0) {
      throw new ProjectAllocationError(409, "HAS_ALLOCATIONS", "Students are already allocated to this topic, so it cannot be closed.");
    }
    topic.status = "Closed";
  }

  await topic.save();
  await log(user, {
    action: status === "Open" ? "Topic opened" : "Topic closed",
    entityType: "Topic",
    entity: topic,
    round: topic.round,
    summary: `"${topic.title}" was ${status === "Open" ? "opened" : "closed"}.`,
    before,
    after: { status: topic.status, round: topic.round ? String(topic.round) : null },
  });

  return topicView(topic.toObject(), await Supervisor.findById(topic.supervisor).lean());
}

export async function updateTopic(user, topicId, body = {}) {
  const topic = await loadTopic(topicId);
  const round = topic.round ? await AllocationRound.findById(topic.round).lean() : null;

  if (topic.status === "Open" && round && !["Draft", "Open"].includes(round.status)) {
    throw new ProjectAllocationError(409, "ROUND_LOCKED", `The round "${round.name}" is ${round.status}, so its topics can no longer be changed.`);
  }

  const before = { capacity: topic.capacity, requiredCourses: topic.requiredCourses, minGpa: topic.minGpa, programs: topic.programs };

  if (body.capacity !== undefined) {
    const capacity = Number(body.capacity);
    if (!Number.isInteger(capacity) || capacity < 1 || capacity > 10) {
      throw new ProjectAllocationError(400, "INVALID_CAPACITY", "A topic holds between 1 and 10 students.");
    }
    const taken = await allocatedCount(topic._id);
    if (capacity < taken) {
      throw new ProjectAllocationError(409, "BELOW_ALLOCATED", `${taken} students are already allocated, so the capacity cannot be lower than ${taken}.`);
    }
    if (topic.status === "Open") await assertWithinSupervisorMax(topic, topic.round, capacity);
    topic.capacity = capacity;
  }

  if (body.minGpa !== undefined) {
    const gpa = Number(body.minGpa);
    if (Number.isNaN(gpa) || gpa < 0 || gpa > 4) throw new ProjectAllocationError(400, "INVALID_GPA", "The minimum GPA must be between 0 and 4.");
    topic.minGpa = gpa;
  }

  if (body.programs !== undefined) {
    if (!Array.isArray(body.programs) || body.programs.length === 0 || body.programs.some((p) => !PROGRAMS.includes(p))) {
      throw new ProjectAllocationError(400, "INVALID_PROGRAMS", `Choose at least one program from: ${PROGRAMS.join(", ")}.`);
    }
    topic.programs = [...new Set(body.programs)];
  }

  if (body.requiredCourses !== undefined) {
    if (!Array.isArray(body.requiredCourses)) throw new ProjectAllocationError(400, "INVALID_COURSES", "Required courses must be a list.");

    const wanted = body.requiredCourses.map((c) => ({ courseCode: String(c?.courseCode ?? "").trim(), minGrade: c?.minGrade ?? "D" }));

    for (const c of wanted) {
      if (!c.courseCode) throw new ProjectAllocationError(400, "INVALID_COURSES", "Every required course needs a course code.");
      if (!GRADES.includes(c.minGrade)) throw new ProjectAllocationError(400, "INVALID_GRADE", `${c.minGrade} is not a grade. Use one of: ${GRADES.join(", ")}.`);
    }

    const found = await Course.find({ code: { $in: wanted.map((c) => c.courseCode) } }).select("code").lean();
    const missing = wanted.filter((c) => !found.some((f) => f.code === c.courseCode));
    if (missing.length) {
      throw new ProjectAllocationError(400, "UNKNOWN_COURSE", `${missing.map((c) => c.courseCode).join(", ")} is not in the course catalogue.`);
    }

    topic.requiredCourses = wanted;
  }

  await topic.save();
  await log(user, {
    action: "Topic edited",
    entityType: "Topic",
    entity: topic,
    round: topic.round,
    summary: `"${topic.title}" was edited.`,
    before,
    after: { capacity: topic.capacity, requiredCourses: topic.requiredCourses, minGpa: topic.minGpa, programs: topic.programs },
  });

  return topicView(topic.toObject(), await Supervisor.findById(topic.supervisor).lean());
}

export async function listSupervisors() {
  const round = await AllocationRound.findOne({ status: { $in: ["Draft", "Open"] } }).sort({ createdAt: -1 }).lean();
  const supervisors = await Supervisor.find({ active: true }).sort({ fullName: 1 }).lean();
  const topics = await ProjectTopic.find({ supervisor: { $in: supervisors.map((s) => s._id) } }).select("supervisor capacity status round title").lean();

  return {
    round: round ? { id: String(round._id), name: round.name } : null,
    supervisors: supervisors.map((s) => {
      const mine = topics.filter((t) => idOf(t.supervisor) === String(s._id));
      const open = mine.filter((t) => t.status === "Open" && round && idOf(t.round) === String(round._id));

      return {
        id: String(s._id),
        name: `${s.title} ${s.fullName}`,
        email: s.email,
        department: s.department,
        researchAreas: s.researchAreas,
        officeHours: s.officeHours,
        maxStudents: s.maxStudents,
        topicCount: mine.length,
        openTopics: open.length,
        openSeats: open.reduce((sum, t) => sum + t.capacity, 0),
      };
    }),
  };
}

export async function listAudit({ roundId, limit = 100 } = {}) {
  const filter = {};
  if (roundId) {
    assertId(roundId, "round id");
    filter.round = roundId;
  }

  const rows = await ProjectAuditLog.find(filter).sort({ createdAt: -1 }).limit(Math.min(Number(limit) || 100, 300)).populate("actor", "fullName role").lean();

  return rows.map((r) => ({
    id: String(r._id),
    action: r.action,
    entityType: r.entityType,
    summary: r.summary,
    actor: r.actor ? { name: r.actor.fullName, role: r.actor.role } : null,
    at: r.createdAt,
  }));
}
