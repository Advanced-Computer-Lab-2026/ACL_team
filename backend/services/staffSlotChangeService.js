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
    const allSlots = await Slot.find({
      course: request.course._id,
      type: request.slotType,
      term: request.term._id,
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

// Requirement: resolve a slot-change request (Approve or Reject)
export async function resolveSlotChangeRequest(user, requestId, resolution) {
  const { status, replacementSlotId, responseNote } = resolution;

  if (!SLOT_CHANGE_STATUSES.includes(status)) {
    throw new SlotChangeError(400, "INVALID_STATUS", "The resolution status is invalid.");
  }

  if (!mongoose.isValidObjectId(requestId)) {
    throw new SlotChangeError(404, "REQUEST_NOT_FOUND", "That request could not be found.");
  }

  const request = await SlotChangeRequest.findById(requestId)
    .populate("course")
    .populate("currentSlot")
    .populate("term")
    .lean();

  if (!request || request.status !== "Pending") {
    throw new SlotChangeError(409, "REQUEST_NOT_PENDING", "Only pending requests can be resolved.");
  }

  const student = await User.findById(request.student).select("assignedAdvisor").lean();
  const allowed = student && (isCoordinator(user) || String(student.assignedAdvisor?._id ?? "") === String(user._id));
  if (!allowed) {
    throw new SlotChangeError(403, "FORBIDDEN", "You are not authorized to resolve this request.");
  }

  const session = await mongoose.startSession();
  session.startTransaction();

  try {
    if (status === "Approved") {
      if (!replacementSlotId || !mongoose.isValidObjectId(replacementSlotId)) {
        throw new SlotChangeError(400, "REPLACEMENT_SLOT_REQUIRED", "A valid replacement slot must be selected for approval.");
      }

      const replacementSlot = await Slot.findById(replacementSlotId).lean();
      if (!replacementSlot) {
        throw new SlotChangeError(404, "SLOT_NOT_FOUND", "The selected replacement slot was not found.");
      }

      // Validate course, type, and term
      if (String(replacementSlot.course) !== String(request.course._id) ||
          replacementSlot.type !== request.slotType ||
          String(replacementSlot.term) !== String(request.term._id)) {
        throw new SlotChangeError(400, "INVALID_REPLACEMENT", "The replacement slot must match the requested course, type, and term.");
      }

      // Validate capacity
      if (replacementSlot.assignedCount >= replacementSlot.maxCapacity) {
        throw new SlotChangeError(409, "SLOT_FULL", "The selected replacement slot is already full.");
      }

      // Validate clashes
      const schedule = await StudentSchedule.findById(request.schedule).populate("slots").lean();
      const studentSlots = schedule?.slots || [];
      // The slot being replaced does not count; any other slot of the schedule that overlaps is a clash
      const clashWith = studentSlots.find(
        (s) => String(s._id) !== String(request.currentSlot._id) && slotsOverlap(replacementSlot, s)
      );

      if (clashWith) {
        throw new SlotChangeError(
          409,
          "TIMETABLE_CLASH",
          `The replacement slot overlaps another slot in the student's schedule (${clashWith.type} group ${clashWith.groupNumber}, ${clashWith.day} ${clashWith.startTime}-${clashWith.endTime}), so it cannot be approved.`
        );
      }

      // Atomic Seat Updates
      await Slot.releaseSeat(request.currentSlot._id);
      const reserveResult = await Slot.reserveSeat(replacementSlotId);
      if (!reserveResult.ok) {
        throw new SlotChangeError(409, "RESERVATION_FAILED", "Could not reserve a seat in the replacement slot.");
      }

      // Update Student Schedule
      await StudentSchedule.updateOne(
        { _id: request.schedule },
        { $set: { "slots.$[elem]": replacementSlotId } },
        { arrayFilters: [{ "elem": request.currentSlot._id }], session }
      );

      await SlotChangeRequest.findByIdAndUpdate(requestId, {
        status: "Approved",
        replacementSlot: replacementSlotId,
        resolvedBy: user._id,
        resolvedAt: new Date(),
        responseNote: responseNote?.trim(),
      }, { session });
    } else {
      // Rejected
      await SlotChangeRequest.findByIdAndUpdate(requestId, {
        status: "Rejected",
        resolvedBy: user._id,
        resolvedAt: new Date(),
        responseNote: responseNote?.trim(),
      }, { session });
    }

    // Schedule Status Management: Revert to 'Ready for Student Review' if no more pending requests
    const stillPending = await SlotChangeRequest.exists({ schedule: request.schedule, status: "Pending" }).session(session);
    let scheduleReadyForReview = false;
    if (!stillPending) {
      const result = await StudentSchedule.updateOne(
        { _id: request.schedule, status: "Change Request Pending" },
        { $set: { status: "Ready for Student Review", blockingStep: "Student to review the schedule" } },
        { session }
      );
      scheduleReadyForReview = result.modifiedCount === 1;
    }

    await session.commitTransaction();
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
      message: responseNote?.trim()
        ? `Your request for ${request.course.code} was ${status.toLowerCase()}: ${responseNote.trim()}`
        : `Your request for ${request.course.code} was ${status.toLowerCase()}.`,
      type: status === "Approved" ? "slotChangeApproved" : "slotChangeRejected",
      link: "/slot-changes",
    });
  } catch (error) {
    await session.abortTransaction();
    throw error;
  } finally {
    session.endSession();
  }

  return { ok: true };
}
