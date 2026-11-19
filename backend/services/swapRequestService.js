import mongoose from "mongoose";

import AcademicTerm from "../models/AcademicTerm.js";
import ScheduleTemplate from "../models/ScheduleTemplate.js";
import StudentSchedule, { NORMAL_STUDENT_STATUSES } from "../models/StudentSchedule.js";
import SwapRequest from "../models/SwapRequest.js";
// Populate needs these registered. This service does not query them directly.
import "../models/Course.js";
import "../models/Slot.js";
import { getEligibleSwapGroups, sameCourseCodeSet } from "./eligibleSwapGroupsService.js";
import { findCurrentTerm, termLabel, toWeeklySchedule } from "./weeklyScheduleService.js";
import { notifyStudent } from "./notificationService.js";

/*
| Member 7 - Requirements 35-39: whole-schedule swaps between normal students.
|
|   35  submit a swap request (one or more desired groups) before the deadline
|   36  view open requests that I am eligible to complete (requester stays anonymous)
|   37  complete an eligible request: both students' groups and slots are exchanged
|       atomically, and only the first valid completion succeeds
|   38  view my submitted or completed requests and their statuses
|   39  withdraw my own open request
|
| The student's schedule status (Schedule Assigned / Swap Request Open / Swap
| Completed / Swap Withdrawn / Swap Expired) is set here as each action completes,
| so the Coordinator dashboards read it without anyone editing it by hand.
*/

export class SwapRequestError extends Error {
  constructor(status, code, message) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

const OPEN_BLOCKING_STEP = "Waiting for another student to complete the swap";
const TEMPLATE_SELECT = "groupNumber tutorialNumber major semester";
const SLOT_POPULATE = {
  path: "slots",
  select: "course type groupNumber day startTime endTime room",
  populate: { path: "course", select: "code name" },
};

const CAIRO = "Africa/Cairo";
const dateLabel = (value) =>
  new Date(value).toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric", timeZone: CAIRO });

const idOf = (value) => (value == null ? null : String(value._id ?? value));

function groupLabel(template) {
  if (!template) return "Unknown group";

  return `Group ${template.groupNumber}${template.tutorialNumber ? ` · Tutorial ${template.tutorialNumber}` : ""}`;
}

function groupView(template, { withSchedule = false } = {}) {
  if (!template) return null;

  const view = {
    templateId: idOf(template),
    groupNumber: template.groupNumber,
    tutorialNumber: template.tutorialNumber ?? null,
    major: template.major,
    semester: template.semester,
    label: groupLabel(template),
  };

  return withSchedule ? { ...view, ...toWeeklySchedule(template.slots ?? []) } : view;
}

function courseCodeSet(courses = []) {
  return new Set(courses.map((course) => course?.code).filter(Boolean));
}

// A normal student's processed schedule: Requirement 30 creates it from the
// assigned group's published template, so an assigned group means processed
function isProcessedNormalSchedule(schedule) {
  return Boolean(
    schedule &&
      schedule.studentType === "normal" &&
      NORMAL_STUDENT_STATUSES.includes(schedule.status) &&
      schedule.template
  );
}

// The term in progress, with its swap deadline
async function loadCurrentTerm(now) {
  const current = await findCurrentTerm(now);

  if (!current) {
    throw new SwapRequestError(404, "NO_CURRENT_TERM", "There is no academic term in progress right now.");
  }

  return AcademicTerm.findById(current._id)
    .select("academicYear season termStart termEnd swapDeadline")
    .lean();
}

const deadlinePassed = (term, now) => Boolean(term?.swapDeadline) && now > new Date(term.swapDeadline);

function termView(term, now) {
  return {
    id: idOf(term),
    label: termLabel(term),
    swapDeadline: term.swapDeadline ?? null,
    deadlinePassed: deadlinePassed(term, now),
  };
}

function loadSchedule(studentId, termId, session = null) {
  return StudentSchedule.findOne({ student: studentId, term: termId })
    .select("student term studentType template courses slots status processedAt")
    .populate({ path: "template", select: TEMPLATE_SELECT })
    .populate({ path: "courses", select: "code name" })
    .populate(SLOT_POPULATE)
    .session(session)
    .lean();
}

async function loadMyProcessedSchedule(user, term) {
  const schedule = await loadSchedule(user._id, term._id);

  if (!isProcessedNormalSchedule(schedule)) {
    throw new SwapRequestError(
      404,
      "NO_SCHEDULE",
      `You do not have a processed standard schedule for ${termLabel(term)} yet.`
    );
  }

  return schedule;
}

/*
| Open requests whose term's swap deadline has passed become Expired, and the
| requester's schedule status follows. Runs whenever requests are loaded or acted
| on, so no background job is needed.
*/
export async function expireOverdueSwapRequests(filter = {}, now = new Date()) {
  const open = await SwapRequest.find({ ...filter, status: "Open" }).select("requester term").lean();

  if (open.length === 0) return 0;

  const termIds = [...new Set(open.map((request) => idOf(request.term)))];
  const terms = await AcademicTerm.find({ _id: { $in: termIds } }).select("swapDeadline").lean();
  const deadlineByTerm = new Map(terms.map((term) => [idOf(term), term.swapDeadline]));

  const overdue = open.filter((request) => {
    const deadline = deadlineByTerm.get(idOf(request.term));
    return deadline && now > new Date(deadline);
  });

  if (overdue.length === 0) return 0;

  await SwapRequest.updateMany(
    { _id: { $in: overdue.map((request) => request._id) }, status: "Open" },
    { $set: { status: "Expired", expiredAt: now } }
  );

  for (const request of overdue) {
    await StudentSchedule.updateOne(
      { student: request.requester, term: request.term, status: "Swap Request Open" },
      { $set: { status: "Swap Expired", blockingStep: null } }
    );
  }

  return overdue.length;
}

// Desired groups the student may choose: Requirement 34's eligible groups, plus each group's tutorial number
async function eligibleGroupsFor(user, now) {
  const result = await getEligibleSwapGroups(user._id, now);
  const templateIds = result.groups.map((group) => group.templateId);

  const templates = await ScheduleTemplate.find({ _id: { $in: templateIds } })
    .select("tutorialNumber")
    .lean();
  const tutorialById = new Map(templates.map((template) => [idOf(template), template.tutorialNumber ?? null]));

  return result.groups.map((group) => {
    const tutorialNumber = tutorialById.get(group.templateId) ?? null;

    return {
      ...group,
      tutorialNumber,
      label: groupLabel({ groupNumber: group.groupNumber, tutorialNumber }),
    };
  });
}

function requestSummary(request) {
  return {
    id: idOf(request),
    status: request.status,
    submittedAt: request.submittedAt,
    currentGroup: groupView(request.currentTemplate),
    desiredGroups: (request.desiredTemplates ?? []).filter(Boolean).map((template) => groupView(template)),
  };
}

/* ------------------------------------------------------------------ *
 * Overview for the "New swap request" page (Requirement 35)
 * ------------------------------------------------------------------ */

export async function getSwapOverview(user, now = new Date()) {
  const term = await loadCurrentTerm(now);

  await expireOverdueSwapRequests({ term: term._id }, now);

  const schedule = await loadMyProcessedSchedule(user, term);
  const eligibleGroups = await eligibleGroupsFor(user, now);

  const active = await SwapRequest.findOne({ requester: user._id, term: term._id, status: "Open" })
    .populate({ path: "currentTemplate", select: TEMPLATE_SELECT })
    .populate({ path: "desiredTemplates", select: TEMPLATE_SELECT })
    .lean();

  let reason = null;

  if (deadlinePassed(term, now)) {
    reason = `The swap deadline (${dateLabel(term.swapDeadline)}) has passed, so swap requests are closed.`;
  } else if (active) {
    reason = "You already have an open swap request. Withdraw it first if you want to choose different groups.";
  } else if (eligibleGroups.length === 0) {
    reason = "No other published group in this term has exactly the same registered courses as yours.";
  }

  return {
    term: termView(term, now),
    // Auto-populated from the processed schedule; the student cannot edit these
    currentGroup: groupView(schedule.template),
    courseCodes: [...courseCodeSet(schedule.courses)].sort((a, b) => a.localeCompare(b)),
    currentSchedule: toWeeklySchedule(schedule.slots),
    eligibleGroups,
    activeRequest: active ? requestSummary(active) : null,
    canSubmit: reason === null,
    reason,
  };
}

/* ------------------------------------------------------------------ *
 * Requirement 35: submit a swap request
 * ------------------------------------------------------------------ */

export async function createSwapRequest(user, { desiredTemplateIds } = {}, now = new Date()) {
  const requested = Array.isArray(desiredTemplateIds) ? [...new Set(desiredTemplateIds.map(String))] : [];

  if (requested.length === 0) {
    throw new SwapRequestError(400, "DESIRED_GROUPS_REQUIRED", "Choose at least one group you would like to move to.");
  }

  if (requested.some((id) => !mongoose.isValidObjectId(id))) {
    throw new SwapRequestError(400, "INVALID_GROUP", "One of the chosen groups is not valid.");
  }

  const term = await loadCurrentTerm(now);

  await expireOverdueSwapRequests({ term: term._id }, now);

  if (deadlinePassed(term, now)) {
    throw new SwapRequestError(
      409,
      "SWAP_DEADLINE_PASSED",
      `The swap deadline (${dateLabel(term.swapDeadline)}) has passed, so swap requests are closed.`
    );
  }

  const schedule = await loadMyProcessedSchedule(user, term);
  const eligibleIds = new Set((await eligibleGroupsFor(user, now)).map((group) => group.templateId));

  if (requested.some((id) => !eligibleIds.has(id))) {
    throw new SwapRequestError(
      400,
      "GROUP_NOT_ELIGIBLE",
      "You can only choose groups whose registered courses exactly match yours."
    );
  }

  // One active request per student. The unique index also blocks two submissions at the same moment.
  if (await SwapRequest.exists({ requester: user._id, term: term._id, status: "Open" })) {
    throw new SwapRequestError(409, "ACTIVE_REQUEST_EXISTS", "You already have an open swap request.");
  }

  let request;

  try {
    request = await SwapRequest.create({
      requester: user._id,
      term: term._id,
      currentTemplate: schedule.template._id,
      courseCodes: [...courseCodeSet(schedule.courses)].sort((a, b) => a.localeCompare(b)),
      desiredTemplates: requested,
      submittedAt: now,
    });
  } catch (error) {
    if (error?.code === 11000) {
      throw new SwapRequestError(409, "ACTIVE_REQUEST_EXISTS", "You already have an open swap request.");
    }

    throw error;
  }

  await StudentSchedule.updateOne(
    { _id: schedule._id, status: { $in: NORMAL_STUDENT_STATUSES } },
    { $set: { status: "Swap Request Open", blockingStep: OPEN_BLOCKING_STEP } }
  );

  const saved = await SwapRequest.findById(request._id)
    .populate({ path: "currentTemplate", select: TEMPLATE_SELECT })
    .populate({ path: "desiredTemplates", select: TEMPLATE_SELECT })
    .lean();

  await notifyStudent(user._id, "normal", {
    title: "Your group swap request is open",
    message: `Your request to move from ${groupLabel(saved.currentTemplate)} is open for eligible students to complete.`,
    type: "swapRequestOpened",
    link: "/swap-requests",
  });

  // Requirement 117: students who could complete this swap are told it is open (never who asked for it)
  try {
    const myCodes = courseCodeSet(schedule.courses);
    const candidates = await StudentSchedule.find({
      term: term._id,
      studentType: "normal",
      student: { $ne: user._id },
      template: { $in: requested },
    })
      .select("student studentType status template courses")
      .populate({ path: "courses", select: "code" })
      .lean();

    for (const candidate of candidates) {
      if (!isProcessedNormalSchedule(candidate) || !sameCourseCodeSet(myCodes, courseCodeSet(candidate.courses))) continue;

      await notifyStudent(candidate.student, "normal", {
        title: "A group swap you can complete is open",
        message: `A student in ${groupLabel(saved.currentTemplate)} wants to swap into your group. Open Swap requests to see it and complete the swap.`,
        type: "swapRequestAvailable",
        link: "/swap-requests",
      });
    }
  } catch (error) {
    console.error("Failed to notify the eligible students:", error.message);
  }

  return requestSummary(saved);
}

/* ------------------------------------------------------------------ *
 * Requirement 36: open requests I am eligible to complete
 * ------------------------------------------------------------------ */

export async function listCompletableSwapRequests(user, now = new Date()) {
  const term = await loadCurrentTerm(now);

  await expireOverdueSwapRequests({ term: term._id }, now);

  const mine = await loadMyProcessedSchedule(user, term);
  const myCodes = courseCodeSet(mine.courses);

  const requests = await SwapRequest.find({
    term: term._id,
    status: "Open",
    requester: { $ne: user._id },
    desiredTemplates: mine.template._id,
  })
    .sort({ submittedAt: 1 })
    .populate({ path: "desiredTemplates", select: TEMPLATE_SELECT })
    .lean();

  const requesterSchedules = await StudentSchedule.find({
    term: term._id,
    student: { $in: requests.map((request) => request.requester) },
  })
    .select("student studentType template courses slots status processedAt")
    .populate({ path: "template", select: TEMPLATE_SELECT })
    .populate({ path: "courses", select: "code" })
    .populate(SLOT_POPULATE)
    .lean();
  const scheduleByStudent = new Map(requesterSchedules.map((schedule) => [idOf(schedule.student), schedule]));

  const visible = requests.filter((request) => {
    const theirs = scheduleByStudent.get(idOf(request.requester));

    return (
      isProcessedNormalSchedule(theirs) &&
      idOf(theirs.template) === idOf(request.currentTemplate) &&
      idOf(theirs.template) !== idOf(mine.template) &&
      sameCourseCodeSet(myCodes, courseCodeSet(theirs.courses))
    );
  });

  return {
    term: termView(term, now),
    myGroup: groupView(mine.template),
    // The requester's identity is never sent: only their group, schedule and wishes
    requests: visible.map((request) => {
      const theirs = scheduleByStudent.get(idOf(request.requester));

      return {
        id: idOf(request),
        submittedAt: request.submittedAt,
        requesterGroup: groupView(theirs.template),
        requesterSchedule: toWeeklySchedule(theirs.slots),
        desiredGroups: (request.desiredTemplates ?? []).filter(Boolean).map((template) => groupView(template)),
      };
    }),
  };
}

/* ------------------------------------------------------------------ *
 * Requirement 37: complete an eligible open request
 * ------------------------------------------------------------------ */

export async function completeSwapRequest(user, requestId, now = new Date()) {
  if (!mongoose.isValidObjectId(requestId)) {
    throw new SwapRequestError(404, "REQUEST_NOT_FOUND", "That swap request could not be found.");
  }

  // A request that is past the deadline is saved as Expired before anything else
  await expireOverdueSwapRequests({ _id: requestId }, now);

  const session = await mongoose.startSession();
  let movedTo = null;
  let requesterId = null;

  try {
    await session.withTransaction(async () => {
      const request = await SwapRequest.findById(requestId).session(session).lean();

      if (!request) {
        throw new SwapRequestError(404, "REQUEST_NOT_FOUND", "That swap request could not be found.");
      }
      requesterId = request.requester;

      if (idOf(request.requester) === idOf(user._id)) {
        throw new SwapRequestError(400, "OWN_REQUEST", "You cannot complete your own swap request.");
      }

      if (request.status !== "Open") {
        throw new SwapRequestError(
          409,
          "REQUEST_NOT_OPEN",
          `This swap request is no longer open. It is ${request.status.toLowerCase()}.`
        );
      }

      // Revalidate the term and its deadline
      const term = await AcademicTerm.findById(request.term).select("swapDeadline").session(session).lean();
      const current = await findCurrentTerm(now);

      if (!term || !current || idOf(current) !== idOf(term)) {
        throw new SwapRequestError(409, "WRONG_TERM", "This swap request is not for the current term.");
      }

      if (deadlinePassed(term, now)) {
        throw new SwapRequestError(409, "SWAP_DEADLINE_PASSED", "The swap deadline has passed.");
      }

      // Revalidate both processed schedules, the desired group and the exact subject match
      const theirs = await loadSchedule(request.requester, request.term, session);
      const mine = await loadSchedule(user._id, request.term, session);

      if (!isProcessedNormalSchedule(mine)) {
        throw new SwapRequestError(409, "NO_SCHEDULE", "You do not have a processed standard schedule for this term.");
      }

      if (!isProcessedNormalSchedule(theirs) || idOf(theirs.template) !== idOf(request.currentTemplate)) {
        throw new SwapRequestError(409, "REQUEST_NO_LONGER_VALID", "The requester's schedule has changed, so this swap is no longer valid.");
      }

      if (!request.desiredTemplates.some((id) => idOf(id) === idOf(mine.template))) {
        throw new SwapRequestError(409, "NOT_A_DESIRED_GROUP", "Your current group is not one of the groups this student asked for.");
      }

      if (idOf(mine.template) === idOf(theirs.template)) {
        throw new SwapRequestError(409, "SAME_GROUP", "You are already in the same group.");
      }

      if (!sameCourseCodeSet(courseCodeSet(mine.courses), courseCodeSet(theirs.courses))) {
        throw new SwapRequestError(409, "SUBJECTS_DIFFER", "Your registered courses do not exactly match the requester's.");
      }

      // Claim the request first: a second completion at the same moment finds it no longer Open
      const claimed = await SwapRequest.updateOne(
        { _id: request._id, status: "Open" },
        { $set: { status: "Completed", completedAt: now, completedBy: user._id, destinationTemplate: mine.template._id } },
        { session }
      );

      if (claimed.modifiedCount !== 1) {
        throw new SwapRequestError(409, "REQUEST_NOT_OPEN", "Someone else completed this swap first.");
      }

      // Exchange the groups and every lecture, tutorial and lab slot. Registered
      // courses are not touched. Seat counts do not change: each slot loses one
      // student and gains one.
      const theirSlots = theirs.slots.filter(Boolean).map((slot) => slot._id);
      const mySlots = mine.slots.filter(Boolean).map((slot) => slot._id);

      const movedRequester = await StudentSchedule.updateOne(
        { _id: theirs._id, template: theirs.template._id, status: { $in: NORMAL_STUDENT_STATUSES } },
        { $set: { template: mine.template._id, slots: mySlots, status: "Swap Completed", blockingStep: null } },
        { session }
      );
      const movedMe = await StudentSchedule.updateOne(
        { _id: mine._id, template: mine.template._id, status: { $in: NORMAL_STUDENT_STATUSES } },
        { $set: { template: theirs.template._id, slots: theirSlots, status: "Swap Completed", blockingStep: null } },
        { session }
      );

      if (movedRequester.modifiedCount !== 1 || movedMe.modifiedCount !== 1) {
        // Throwing aborts the transaction, so neither schedule nor the request changes
        throw new SwapRequestError(409, "SCHEDULE_CHANGED", "One of the schedules changed. Nothing was swapped; please try again.");
      }

      // My own open request was about the group I just left, so it is withdrawn
      await SwapRequest.updateMany(
        { requester: user._id, term: request.term, status: "Open" },
        { $set: { status: "Withdrawn", withdrawnAt: now, withdrawnReason: "completedAnotherSwap" } },
        { session }
      );

      movedTo = groupView(theirs.template);
    });
  } finally {
    await session.endSession();
  }

  const completedNotification = {
    title: "Your group swap is complete",
    message: `Your schedule group swap is complete. Your new group is ${movedTo?.label ?? "updated"}.`,
    type: "swapRequestCompleted",
    link: "/schedule",
  };
  await Promise.all([
    notifyStudent(requesterId, "normal", completedNotification),
    notifyStudent(user._id, "normal", completedNotification),
  ]);

  return { id: String(requestId), status: "Completed", newGroup: movedTo };
}

/* ------------------------------------------------------------------ *
 * Requirement 38: my submitted or completed requests
 * ------------------------------------------------------------------ */

export async function listMySwapRequests(user, now = new Date()) {
  await expireOverdueSwapRequests({ requester: user._id }, now);

  const requests = await SwapRequest.find({ $or: [{ requester: user._id }, { completedBy: user._id }] })
    .sort({ submittedAt: -1 })
    .populate({ path: "term", select: "academicYear season" })
    .populate({ path: "currentTemplate", select: TEMPLATE_SELECT, populate: SLOT_POPULATE })
    .populate({ path: "desiredTemplates", select: TEMPLATE_SELECT, populate: SLOT_POPULATE })
    .populate({ path: "destinationTemplate", select: TEMPLATE_SELECT })
    .lean();

  return requests.map((request) => {
    const iAmRequester = idOf(request.requester) === idOf(user._id);

    return {
      id: idOf(request),
      role: iAmRequester ? "requester" : "completer",
      status: request.status,
      term: request.term ? termLabel(request.term) : null,
      submittedAt: request.submittedAt,
      completedAt: request.completedAt ?? null,
      withdrawnAt: request.withdrawnAt ?? null,
      withdrawnReason: request.withdrawnReason ?? null,
      expiredAt: request.expiredAt ?? null,
      courseCodes: request.courseCodes ?? [],
      // For the requester: the group they asked to leave, with its schedule
      currentGroup: groupView(request.currentTemplate, { withSchedule: true }),
      desiredGroups: (request.desiredTemplates ?? [])
        .filter(Boolean)
        .map((template) => groupView(template, { withSchedule: true })),
      // The group the requester moved into (the completer's former group)
      destinationGroup: groupView(request.destinationTemplate),
      canWithdraw: iAmRequester && request.status === "Open",
    };
  });
}

/* ------------------------------------------------------------------ *
 * Requirement 39: withdraw my own open request
 * ------------------------------------------------------------------ */

export async function withdrawSwapRequest(user, requestId, now = new Date()) {
  if (!mongoose.isValidObjectId(requestId)) {
    throw new SwapRequestError(404, "REQUEST_NOT_FOUND", "That swap request could not be found.");
  }

  await expireOverdueSwapRequests({ _id: requestId }, now);

  // The status check and the update are one step, so a completion at the same moment cannot be undone
  const withdrawn = await SwapRequest.findOneAndUpdate(
    { _id: requestId, requester: user._id, status: "Open" },
    { $set: { status: "Withdrawn", withdrawnAt: now, withdrawnReason: "student" } },
    { returnDocument: "after" }
  );

  if (!withdrawn) {
    const existing = await SwapRequest.findOne({ _id: requestId, requester: user._id }).select("status").lean();

    // Somebody else's request looks exactly like one that does not exist
    if (!existing) {
      throw new SwapRequestError(404, "REQUEST_NOT_FOUND", "That swap request could not be found.");
    }

    throw new SwapRequestError(
      409,
      "REQUEST_NOT_OPEN",
      `Only an open request can be withdrawn. This request is already ${existing.status.toLowerCase()}.`
    );
  }

  await StudentSchedule.updateOne(
    { student: user._id, term: withdrawn.term, status: "Swap Request Open" },
    { $set: { status: "Swap Withdrawn", blockingStep: null } }
  );

  return { id: idOf(withdrawn), status: withdrawn.status, withdrawnAt: withdrawn.withdrawnAt };
}
