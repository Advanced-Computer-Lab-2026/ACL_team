import mongoose from "mongoose";

import SlotChangeRequest from "../models/SlotChangeRequest.js";
import StudentSchedule from "../models/StudentSchedule.js";
import User from "../models/User.js";
import { notifyUser } from "./notificationService.js";
import { findWorkingTerm } from "./dashboardService.js";

export class SlotChangeError extends Error {
  constructor(status, code, message) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

// A student may ask for a slot change only while the completed schedule waits for their
// review (or already has an open request), and never after it is processed
const OPEN_STATUSES = ["Ready for Student Review", "Change Request Pending"];

export const NOTE_MAX = 500;

const CAIRO = "Africa/Cairo";

const dateLabel = (value) =>
  new Date(value).toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric", timeZone: CAIRO });

function reasonForStatus(status) {
  if (status === "Processed") return "Your schedule has already been processed, so slot changes are closed.";

  if (["Not Started", "Draft", "Reopened"].includes(status)) {
    return "Your advisor is still preparing your schedule. You can ask for a change once it is ready for your review.";
  }

  return "Slot changes are only open while your schedule is ready for your review.";
}

// The schedule the request is about, plus whether a request may be made right now
async function loadContext(user, now) {
  const working = await findWorkingTerm(now);
  const term = working.term;

  if (!term) {
    return { term: null, schedule: null, eligible: false, reason: "There is no academic term yet." };
  }

  const schedule = await StudentSchedule.findOne({ student: user._id, term: term._id })
    .populate({
      path: "slots",
      select: "type groupNumber day startTime endTime room course",
      populate: { path: "course", select: "code name" },
    })
    .lean();

  if (!schedule) {
    return { term, schedule: null, eligible: false, reason: "You do not have a schedule for this term yet." };
  }

  if (!OPEN_STATUSES.includes(schedule.status)) {
    return { term, schedule, eligible: false, reason: reasonForStatus(schedule.status) };
  }

  if (now > new Date(term.advisingDeadline)) {
    return {
      term,
      schedule,
      eligible: false,
      reason: `The advising deadline (${dateLabel(term.advisingDeadline)}) has passed, so slot changes are closed.`,
    };
  }

  return { term, schedule, eligible: true, reason: null };
}

const slotView = (slot, pending) => ({
  slotId: String(slot._id),
  course: slot.course ? { id: String(slot.course._id), code: slot.course.code, name: slot.course.name } : null,
  type: slot.type,
  groupNumber: slot.groupNumber,
  day: slot.day,
  startTime: slot.startTime,
  endTime: slot.endTime,
  room: slot.room,
  pendingRequest: pending ? { id: String(pending._id), submittedAt: pending.submittedAt } : null,
});

// What the "request a slot change" page needs: whether it is open, and the assigned slots
export async function getSlotChangeOptions(user, now = new Date()) {
  const { term, schedule, eligible, reason } = await loadContext(user, now);

  const pending = schedule
    ? await SlotChangeRequest.find({ schedule: schedule._id, status: "Pending" }).select("currentSlot submittedAt").lean()
    : [];
  const pendingBySlot = new Map(pending.map((r) => [String(r.currentSlot), r]));

  return {
    eligible,
    reason,
    status: schedule?.status ?? null,
    term: term
      ? { id: String(term._id), label: `${term.season} ${term.academicYear}`, advisingDeadline: term.advisingDeadline }
      : null,
    slots: (schedule?.slots ?? [])
      .filter(Boolean)
      .map((slot) => slotView(slot, pendingBySlot.get(String(slot._id))))
      .sort((a, b) => (a.course?.code ?? "").localeCompare(b.course?.code ?? "") || a.type.localeCompare(b.type)),
  };
}

// Requirement 40: submit a request to change one assigned slot, with an optional note
export async function createSlotChangeRequest(user, { slotId, note } = {}, now = new Date()) {
  if (!mongoose.isValidObjectId(slotId)) {
    throw new SlotChangeError(400, "SLOT_REQUIRED", "Choose the slot you want to change.");
  }

  const cleanNote = typeof note === "string" ? note.trim() : "";

  if (cleanNote.length > NOTE_MAX) {
    throw new SlotChangeError(400, "NOTE_TOO_LONG", `The note can be at most ${NOTE_MAX} characters.`);
  }

  const { term, schedule, eligible, reason } = await loadContext(user, now);

  if (!eligible) {
    throw new SlotChangeError(409, "SLOT_CHANGE_CLOSED", reason);
  }

  const slot = (schedule.slots ?? []).filter(Boolean).find((s) => String(s._id) === String(slotId));

  if (!slot) {
    throw new SlotChangeError(400, "SLOT_NOT_IN_SCHEDULE", "That slot is not part of your schedule.");
  }

  const advisor = await User.findById(user._id).select("assignedAdvisor").lean();

  let request;

  try {
    request = await SlotChangeRequest.create({
      student: user._id,
      advisor: advisor?.assignedAdvisor ?? undefined,
      term: term._id,
      schedule: schedule._id,
      course: slot.course._id,
      slotType: slot.type,
      currentSlot: slot._id,
      note: cleanNote,
    });
  } catch (error) {
    if (error?.code === 11000) {
      throw new SlotChangeError(409, "REQUEST_ALREADY_PENDING", "You already have a pending request for this slot.");
    }

    throw error;
  }

  // While a request is open the schedule shows it; the status moves back when the last one is answered
  await StudentSchedule.updateOne(
    { _id: schedule._id, status: "Ready for Student Review" },
    { $set: { status: "Change Request Pending", blockingStep: "Advisor to resolve the slot-change request" } }
  );

  if (advisor?.assignedAdvisor) {
    await notifyUser(advisor.assignedAdvisor, {
      title: "Assigned student submitted a slot-change request",
      message: `${user.fullName} (${user.studentId}) submitted a slot-change request for ${slot.course.code}.`,
      type: "slotChangeSubmitted",
      link: `/slot-change-requests/${request._id}`,
    });
  }

  return {
    id: String(request._id),
    status: request.status,
    submittedAt: request.submittedAt,
    note: request.note,
    course: { id: String(slot.course._id), code: slot.course.code, name: slot.course.name },
    slotType: slot.type,
    currentSlot: slotView(slot, null),
  };
}

/* ------------------------------------------------------------------ *
 * REQUIREMENTS 41 AND 42 - THE STUDENT'S OWN REQUESTS
 * ------------------------------------------------------------------ */

const plainSlot = (slot) =>
  slot
    ? {
        slotId: String(slot._id),
        type: slot.type,
        groupNumber: slot.groupNumber,
        day: slot.day,
        startTime: slot.startTime,
        endTime: slot.endTime,
        room: slot.room,
      }
    : null;

// Requirement 41: the student's requests with their status and the Advisor or Coordinator response.
// An approved request names the replacement slot.
export async function listMySlotChangeRequests(user) {
  const requests = await SlotChangeRequest.find({ student: user._id })
    .sort({ submittedAt: -1 })
    .populate("course", "code name")
    .populate("currentSlot", "type groupNumber day startTime endTime room")
    .populate("replacementSlot", "type groupNumber day startTime endTime room")
    .populate("resolvedBy", "fullName role")
    .lean();

  return requests.map((request) => ({
    id: String(request._id),
    status: request.status,
    submittedAt: request.submittedAt,
    note: request.note ?? "",
    course: request.course ? { id: String(request.course._id), code: request.course.code, name: request.course.name } : null,
    slotType: request.slotType,
    currentSlot: plainSlot(request.currentSlot),
    response:
      request.status === "Approved" || request.status === "Rejected"
        ? {
            note: request.responseNote ?? "",
            answeredAt: request.resolvedAt ?? null,
            answeredBy: request.resolvedBy ? { fullName: request.resolvedBy.fullName, role: request.resolvedBy.role } : null,
            replacementSlot: plainSlot(request.replacementSlot),
          }
        : null,
    withdrawnAt: request.status === "Withdrawn" ? request.resolvedAt ?? null : null,
  }));
}

// Requirement 42: withdraw my own request, but only while it is still Pending
export async function withdrawSlotChangeRequest(user, requestId, now = new Date()) {
  if (!mongoose.isValidObjectId(requestId)) {
    throw new SlotChangeError(404, "REQUEST_NOT_FOUND", "That request could not be found.");
  }

  // The status check and the update are one step, so an answer arriving at the same moment cannot be undone
  const withdrawn = await SlotChangeRequest.findOneAndUpdate(
    { _id: requestId, student: user._id, status: "Pending" },
    { $set: { status: "Withdrawn", resolvedAt: now, resolvedBy: user._id } },
    { returnDocument: "after" }
  );

  if (!withdrawn) {
    const existing = await SlotChangeRequest.findOne({ _id: requestId, student: user._id }).select("status").lean();

    // Somebody else's request looks exactly like one that does not exist
    if (!existing) {
      throw new SlotChangeError(404, "REQUEST_NOT_FOUND", "That request could not be found.");
    }

    throw new SlotChangeError(
      409,
      "REQUEST_NOT_PENDING",
      `Only a pending request can be withdrawn. This request is already ${existing.status.toLowerCase()}.`
    );
  }

  // With no open request left, the schedule goes back to waiting for the student's review
  const stillPending = await SlotChangeRequest.exists({ schedule: withdrawn.schedule, status: "Pending" });

  if (!stillPending) {
    await StudentSchedule.updateOne(
      { _id: withdrawn.schedule, status: "Change Request Pending" },
      { $set: { status: "Ready for Student Review", blockingStep: "Student to review the schedule" } }
    );
  }

  const student = await User.findById(user._id).select("assignedAdvisor").lean();
  if (student?.assignedAdvisor) {
    await notifyUser(student.assignedAdvisor, {
      title: "Assigned student withdrew a slot-change request",
      message: `${user.fullName} (${user.studentId}) withdrew their slot-change request.`,
      type: "slotChangeWithdrawn",
      link: "/slot-change-requests",
    });
  }

  return { id: String(withdrawn._id), status: withdrawn.status, withdrawnAt: withdrawn.resolvedAt };
}
