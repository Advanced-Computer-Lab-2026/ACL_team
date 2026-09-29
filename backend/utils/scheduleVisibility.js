import {
  NORMAL_STUDENT_STATUSES,
  ADVISING_STUDENT_STATUSES,
} from "../models/StudentSchedule.js";

/*
| Requirement 31 visibility rules.
|
| Normal Student: only their own processed standard schedule. Every normal
| status describes a schedule already processed from a group template.
|
| Advising Student: only their own schedule, from Ready for Student Review
| (Req 80) through the change-request, approval and payment states up to
| Processed (Req 81). Not Started, incomplete drafts and reopened schedules
| (Req 82) stay hidden.
|
| Advisor: advising students only, in any draft (every not-yet-final state),
| review-ready or processed state, while still in the advising system.
|
| Coordinator / Administrator (read-only): advising students in the same
| states as Advisors, and normal students' processed standard schedules.
|
| "Not Started" has no draft to show to anyone.
*/

export const STUDENT_VISIBLE_STATUSES = {
  normal: [...NORMAL_STUDENT_STATUSES],
  advising: [
    "Ready for Student Review",
    "Change Request Pending",
    "Pending Approval",
    "Awaiting Payment Choice",
    "Deferred to Next Installment",
    "Ready to Process",
    "Processed",
  ],
};

export const STAFF_VISIBLE_ADVISING_STATUSES = ADVISING_STUDENT_STATUSES.filter(
  (status) => status !== "Not Started"
);

// Student types each staff role may view
const STAFF_STUDENT_TYPES = {
  advisor: ["advising"],
  coordinator: ["advising", "normal"],
  administrator: ["advising", "normal"],
};

function isSameUser(a, b) {
  return a?._id != null && b?._id != null && String(a._id) === String(b._id);
}

function isProcessedStandardSchedule(schedule) {
  return (
    Boolean(schedule.template) &&
    NORMAL_STUDENT_STATUSES.includes(schedule.status)
  );
}

// Whether the viewer may look at this student's schedule at all
export function canAccessStudent(viewer, student) {
  if (!viewer || !student || student.role !== "student") {
    return false;
  }

  if (viewer.role === "student") {
    return isSameUser(viewer, student);
  }

  if (viewer.role === "advisor" && viewer.inAdvisingSystem !== true) {
    return false;
  }

  return STAFF_STUDENT_TYPES[viewer.role]?.includes(student.studentType) ?? false;
}

// Whether the schedule, in its current status, may be shown to the viewer
export function isScheduleVisibleTo(viewer, schedule) {
  if (!viewer || !schedule) {
    return false;
  }

  if (viewer.role === "student") {
    if (schedule.studentType === "normal") {
      return isProcessedStandardSchedule(schedule);
    }

    return STUDENT_VISIBLE_STATUSES.advising.includes(schedule.status);
  }

  if (!STAFF_STUDENT_TYPES[viewer.role]?.includes(schedule.studentType)) {
    return false;
  }

  if (schedule.studentType === "normal") {
    return isProcessedStandardSchedule(schedule);
  }

  return STAFF_VISIBLE_ADVISING_STATUSES.includes(schedule.status);
}
