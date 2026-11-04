import mongoose from "mongoose";

import Course from "../models/Course.js";
import SlotChangeRequest, { SLOT_CHANGE_STATUSES } from "../models/SlotChangeRequest.js";
import StudentSchedule from "../models/StudentSchedule.js";
import User from "../models/User.js";
import { parseCairoDate } from "../utils/cairoTime.js";
import { SlotChangeError } from "./slotChangeRequestService.js";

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

  const schedule = await StudentSchedule.findById(request.schedule).select("status blockingStep").lean();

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
