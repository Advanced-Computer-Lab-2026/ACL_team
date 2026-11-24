import mongoose from "mongoose";

import Course from "../models/Course.js";
import SlotChangeRequest, { SLOT_CHANGE_STATUSES } from "../models/SlotChangeRequest.js";
import StudentSchedule from "../models/StudentSchedule.js";
import User from "../models/User.js";
import { notifyStudent } from "./notificationService.js";
import Slot from "../models/Slot.js";
import { parseCairoDate } from "../utils/cairoTime.js";
import { SlotChangeError } from "./slotChangeRequestService.js";
import { slotsOverlap } from "../utils/scheduleUtils.js";

/*
| Requirements 43-46: the Advisor's and Coordinator's side of slot-change requests.
|
|   43  list     an Advisor sees the requests of their assigned advising students,
|                a Coordinator sees every advising student's requests
|   44  search   by student ID, student name or course code
|   45  filter   by status, Advisor, course and submission date
|   46  open     one request with its full details
*/

const ESCAPE = /[.*+?^${}()|[\]\\]/g;
const MAX_ROWS = 500;

const isCoordinator = (user) => user.role === "coordinator";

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

function readFilters(query = {}) {
  const text = (value) => (typeof value === "string" ? value.trim() : "");
  const filters = {
    q: text(query.q),
    status: text(query.status),
    advisorId: text(query.advisorId),
    courseId: text(query.courseId),
    from: text(query.from),
    to: text(query.to),
  };

  if (filters.status && !SLOT_CHANGE_STATUSES.includes(filters.status)) {
    throw new SlotChangeError(400, "INVALID_STATUS", `The status must be one of ${SLOT_CHANGE_STATUSES.join(", ")}.`);
  }

  for (const key of ["advisorId", "courseId"]) {
    if (filters[key] && !(key === "advisorId" && filters[key] === "none") && !mongoose.isValidObjectId(filters[key])) {
      throw new SlotChangeError(400, "INVALID_FILTER", "One of the filters is not valid.");
    }
  }

  for (const key of ["from", "to"]) {
    if (filters[key] && !/^\d{4}-\d{2}-\d{2}$/.test(filters[key])) {
      throw new SlotChangeError(400, "INVALID_DATE", "Dates must be written as YYYY-MM-DD.");
    }
  }

  if (filters.from && filters.to && filters.from > filters.to) {
    throw new SlotChangeError(400, "INVALID_DATE_RANGE", "The start date must not be after the end date.");
  }

  return filters;
}

// The students whose requests this person may see: an Advisor's own, or everybody's for a Coordinator
async function studentsInScope(user) {
  const filter = { role: "student", studentType: "advising" };

  if (!isCoordinator(user)) filter.assignedAdvisor = user._id;

  return User.find(filter).select("fullName studentId major currentSemester assignedAdvisor").populate("assignedAdvisor", "fullName email").lean();
}

const rowView = (request, student, course) => ({
  id: String(request._id),
  status: request.status,
  submittedAt: request.submittedAt,
  note: request.note ?? "",
  student: student
    ? {
        id: String(student._id),
        studentId: student.studentId,
        fullName: student.fullName,
        major: student.major,
        semester: student.currentSemester,
      }
    : null,
  advisor: student?.assignedAdvisor
    ? { id: String(student.assignedAdvisor._id), fullName: student.assignedAdvisor.fullName, email: student.assignedAdvisor.email }
    : null,
  course: course ? { id: String(course._id), code: course.code, name: course.name } : null,
  slotType: request.slotType,
  currentSlot: plainSlot(request.currentSlot),
});

// Requirements 43, 44, 45: the list, with search and filters
export async function listSlotChangeRequests(user, query) {
  const filters = readFilters(query);
  const students = await studentsInScope(user);
  const studentOf = new Map(students.map((s) => [String(s._id), s]));

  const where = { student: { $in: students.map((s) => s._id) } };

  // Filters on who the student is
  if (filters.advisorId && isCoordinator(user)) {
    const wanted = filters.advisorId === "none" ? null : filters.advisorId;
    const ids = students.filter((s) => (s.assignedAdvisor ? String(s.assignedAdvisor._id) : null) === wanted).map((s) => s._id);

    where.student = { $in: ids };
  }

  if (filters.courseId) where.course = filters.courseId;

  if (filters.from || filters.to) {
    where.submittedAt = {};

    if (filters.from) where.submittedAt.$gte = parseCairoDate(filters.from);
    if (filters.to) where.submittedAt.$lte = parseCairoDate(filters.to, { endOfDay: true });
  }

  // Search: a student ID, a student name or a course code
  if (filters.q) {
    const pattern = new RegExp(filters.q.replace(ESCAPE, "\\$&"), "i");
    const studentHits = students.filter((s) => pattern.test(s.studentId ?? "") || pattern.test(s.fullName ?? "")).map((s) => s._id);
    const courseHits = (await Course.find({ code: pattern }).select("_id").lean()).map((c) => c._id);

    where.$or = [{ student: { $in: studentHits } }, { course: { $in: courseHits } }];
  }

  const found = await SlotChangeRequest.find(where)
    .sort({ submittedAt: -1 })
    .limit(MAX_ROWS)
    .populate("course", "code name")
    .populate("currentSlot", "type groupNumber day startTime endTime room")
    .lean();

  // The status counts ignore the status filter, so the pills always show what each choice would give
  const counts = { All: found.length };

  for (const request of found) counts[request.status] = (counts[request.status] ?? 0) + 1;

  const shown = filters.status ? found.filter((r) => r.status === filters.status) : found;

  // What still needs an answer comes first
  shown.sort((a, b) => (a.status === "Pending" ? 0 : 1) - (b.status === "Pending" ? 0 : 1));

  return {
    scope: isCoordinator(user) ? "all" : "assigned",
    counts,
    requests: shown.map((request) => rowView(request, studentOf.get(String(request.student)), request.course)),
  };
}

// Values for the filter drop-downs: only advisors and courses that actually appear
export async function slotChangeFilterOptions(user) {
  const students = await studentsInScope(user);
  const requests = await SlotChangeRequest.find({ student: { $in: students.map((s) => s._id) } })
    .select("student course")
    .populate("course", "code name")
    .lean();

  const studentOf = new Map(students.map((s) => [String(s._id), s]));
  const courses = new Map();
  const advisors = new Map();
  let withoutAdvisor = false;

  for (const request of requests) {
    if (request.course) courses.set(String(request.course._id), { id: String(request.course._id), code: request.course.code, name: request.course.name });

    const advisor = studentOf.get(String(request.student))?.assignedAdvisor;

    if (advisor) advisors.set(String(advisor._id), { id: String(advisor._id), fullName: advisor.fullName });
    else withoutAdvisor = true;
  }

  return {
    statuses: SLOT_CHANGE_STATUSES,
    courses: [...courses.values()].sort((a, b) => a.code.localeCompare(b.code)),
    // An Advisor only ever sees their own students, so they have nobody to choose between
    advisors: isCoordinator(user) ? [...advisors.values()].sort((a, b) => a.fullName.localeCompare(b.fullName)) : [],
    withoutAdvisor: isCoordinator(user) && withoutAdvisor,
  };
}

// Requirement 46: open one request
export async function getSlotChangeRequestDetail(user, requestId) {
  if (!mongoose.isValidObjectId(requestId)) {
    throw new SlotChangeError(404, "REQUEST_NOT_FOUND", "That request could not be found.");
  }

  const request = await SlotChangeRequest.findById(requestId)
    .populate("course", "code name creditHours")
    .populate("currentSlot", "type groupNumber day startTime endTime room maxCapacity assignedCount")
    .populate("replacementSlot", "type groupNumber day startTime endTime room")
    .populate("resolvedBy", "fullName role")
    .populate("term", "season academicYear advisingDeadline")
    .lean();

  const student = request
    ? await User.findById(request.student)
        .select("fullName studentId email major currentSemester assignedAdvisor")
        .populate("assignedAdvisor", "fullName email")
        .lean()
    : null;

  // An Advisor only reaches their own students' requests; anything else looks like it does not exist
  const allowed =
    student && (isCoordinator(user) || String(student.assignedAdvisor?._id ?? "") === String(user._id));

  if (!request || !allowed) {
    throw new SlotChangeError(404, "REQUEST_NOT_FOUND", "That request could not be found.");
  }

  const schedule = await StudentSchedule.findById(request.schedule).populate("slots").lean();

  // Find available alternative slots
  let alternatives = [];
  if (request.status === "Pending") {
    // The student's current slot is what is being compared against, not an alternative
    const allSlots = await Slot.find({
      course: request.course._id,
      type: request.slotType,
      term: request.term._id,
      _id: { $ne: request.currentSlot?._id },
    }).lean();

    const studentSlots = schedule?.slots || [];

    alternatives = allSlots.map((slot) => {
      const hasCapacity = slot.assignedCount < slot.maxCapacity;
      const clash = studentSlots.some((s) => {
        if (String(s._id) === String(request.currentSlot._id)) return false;
        // One student cannot be in two places: any overlap with the rest of their schedule is a clash
        return slotsOverlap(slot, s);
      });

      return {
        ...plainSlot(slot),
        remainingCapacity: slot.maxCapacity - slot.assignedCount,
        available: hasCapacity,
        clashes: clash,
      };
    });
  }

  return {
    ...rowView(request, student, request.course),
    student: {
      id: String(student._id),
      studentId: student.studentId,
      fullName: student.fullName,
      email: student.email,
      major: student.major,
      semester: student.currentSemester,
    },
    currentSlot: {
      ...plainSlot(request.currentSlot),
      maxCapacity: request.currentSlot?.maxCapacity ?? null,
      assignedCount: request.currentSlot?.assignedCount ?? null,
    },
    term: request.term
      ? {
          id: String(request.term._id),
          label: `${request.term.season} ${request.term.academicYear}`,
          advisingDeadline: request.term.advisingDeadline,
        }
      : null,
    schedule: schedule ? { id: String(request.schedule), status: schedule.status, blockingStep: schedule.blockingStep ?? null } : null,
    alternatives,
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
  };
}

// The two answers staff can give; "Pending" and "Withdrawn" are not decisions
const DECISIONS = ["Approved", "Rejected"];

// A replacement can only be applied while the completed schedule is still under the student's review
const OPEN_SCHEDULE_STATUSES = ["Ready for Student Review", "Change Request Pending"];

// Requirement 48: approve (choosing the exact replacement slot) or reject a slot-change request.
//
// Everything that changes - the request, both seat counts and the schedule - happens in ONE
// transaction, and the request is only claimed while it is still Pending. So two staff members
// answering at once, or the student withdrawing at the same moment, can never both succeed, and
// a failed step (full slot, clash, closed schedule) leaves every seat count exactly as it was.
export async function resolveSlotChangeRequest(user, requestId, resolution = {}) {
  const { status, replacementSlotId } = resolution;
  const responseNote = typeof resolution.responseNote === "string" ? resolution.responseNote.trim() : "";

  if (!DECISIONS.includes(status)) {
    throw new SlotChangeError(400, "INVALID_STATUS", "The decision must be Approved or Rejected.");
  }

  if (responseNote.length > 500) {
    throw new SlotChangeError(400, "NOTE_TOO_LONG", "The response note can be at most 500 characters.");
  }

  if (!mongoose.isValidObjectId(requestId)) {
    throw new SlotChangeError(404, "REQUEST_NOT_FOUND", "That request could not be found.");
  }

  if (status === "Approved" && !mongoose.isValidObjectId(replacementSlotId)) {
    throw new SlotChangeError(400, "REPLACEMENT_SLOT_REQUIRED", "A valid replacement slot must be selected for approval.");
  }

  const request = await SlotChangeRequest.findById(requestId).populate("course", "code").lean();

  if (!request || request.status !== "Pending") {
    throw new SlotChangeError(409, "REQUEST_NOT_PENDING", "Only pending requests can be resolved.");
  }

  const student = await User.findById(request.student).select("assignedAdvisor").lean();
  const allowed = student && (isCoordinator(user) || String(student.assignedAdvisor ?? "") === String(user._id));

  if (!allowed) {
    throw new SlotChangeError(403, "FORBIDDEN", "You are not authorized to resolve this request.");
  }

  const session = await mongoose.startSession();
  let filledSlot = null;
  let scheduleReadyForReview = false;

  try {
    // withTransaction retries on write conflicts; a retry finds the request already claimed
    await session.withTransaction(async () => {
      filledSlot = null;
      scheduleReadyForReview = false;

      // Claim the request first: only one answer (or a withdrawal) can ever win
      const claimed = await SlotChangeRequest.findOneAndUpdate(
        { _id: requestId, status: "Pending" },
        {
          $set: {
            status,
            resolvedBy: user._id,
            resolvedAt: new Date(),
            responseNote,
            ...(status === "Approved" ? { replacementSlot: replacementSlotId } : {}),
          },
        },
        { session, returnDocument: "after" }
      );

      if (!claimed) {
        throw new SlotChangeError(409, "REQUEST_NOT_PENDING", "This request has just been answered or withdrawn.");
      }

      if (status === "Approved") {
        const schedule = await StudentSchedule.findById(request.schedule).session(session).lean();

        if (!schedule || !OPEN_SCHEDULE_STATUSES.includes(schedule.status)) {
          throw new SlotChangeError(
            409,
            "SCHEDULE_NOT_OPEN",
            `The schedule is ${schedule?.status ?? "missing"}, so a replacement slot can no longer be applied.`
          );
        }

        if (!schedule.slots.some((id) => String(id) === String(request.currentSlot))) {
          throw new SlotChangeError(409, "SLOT_NO_LONGER_ASSIGNED", "The slot in this request is no longer part of the student's schedule.");
        }

        if (String(replacementSlotId) === String(request.currentSlot)) {
          throw new SlotChangeError(400, "SAME_SLOT", "Choose a different slot from the one the student already has.");
        }

        const replacement = await Slot.findById(replacementSlotId).session(session).lean();

        if (!replacement) {
          throw new SlotChangeError(404, "SLOT_NOT_FOUND", "The selected replacement slot was not found.");
        }

        if (
          String(replacement.course) !== String(request.course._id) ||
          replacement.type !== request.slotType ||
          String(replacement.term) !== String(request.term)
        ) {
          throw new SlotChangeError(400, "INVALID_REPLACEMENT", "The replacement slot must match the requested course, type, and term.");
        }

        // Revalidate clashes against the schedule as it is now; the slot being replaced does not count
        const otherSlots = await Slot.find({ _id: { $in: schedule.slots, $ne: request.currentSlot } }).session(session).lean();
        const clashWith = otherSlots.find((s) => slotsOverlap(replacement, s));

        if (clashWith) {
          throw new SlotChangeError(
            409,
            "TIMETABLE_CLASH",
            `The replacement slot overlaps another slot in the student's schedule (${clashWith.type} group ${clashWith.groupNumber}, ${clashWith.day} ${clashWith.startTime}-${clashWith.endTime}), so it cannot be approved.`
          );
        }

        // Revalidate capacity: the conditional increment is the check, so the last seat cannot go twice
        const reserved = await Slot.reserveSeat(replacementSlotId, { session });

        if (!reserved.ok) {
          throw new SlotChangeError(409, "SLOT_FULL", "The selected replacement slot is already full.");
        }

        filledSlot = reserved.slot;
        await Slot.releaseSeat(request.currentSlot, { session });

        await StudentSchedule.updateOne(
          { _id: request.schedule },
          { $set: { "slots.$[elem]": replacement._id } },
          { arrayFilters: [{ elem: request.currentSlot }], session }
        );
      }

      // The schedule stays under review; with no open request left it waits for the student again
      const stillPending = await SlotChangeRequest.exists({ schedule: request.schedule, status: "Pending" }).session(session);

      if (!stillPending) {
        const result = await StudentSchedule.updateOne(
          { _id: request.schedule, status: "Change Request Pending" },
          { $set: { status: "Ready for Student Review", blockingStep: "Student to review the schedule" } },
          { session }
        );
        scheduleReadyForReview = result.modifiedCount === 1;
      }
    });
  } finally {
    await session.endSession();
  }

  // After commit: none of these can undo the decision if they fail
  if (filledSlot) {
    await Slot.ensureOverflowGroup(filledSlot).catch((error) => console.error("ensureOverflowGroup:", error));
  }

  if (scheduleReadyForReview) {
    await notifyStudent(request.student, "advising", {
      title: "Your schedule is ready for review",
      message: "Your advisor has resolved the open slot-change requests. Review your updated schedule.",
      type: "advisingScheduleReadyForReview",
      link: "/schedule",
    });
  }

  await notifyStudent(request.student, "advising", {
    title: `Your slot-change request was ${status.toLowerCase()}`,
    message: responseNote
      ? `Your request for ${request.course.code} was ${status.toLowerCase()}: ${responseNote}`
      : `Your request for ${request.course.code} was ${status.toLowerCase()}.`,
    type: status === "Approved" ? "slotChangeApproved" : "slotChangeRejected",
    link: "/slot-changes",
  });

  return { ok: true };
}
