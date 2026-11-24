import StudentSchedule from "../models/StudentSchedule.js";
import User from "../models/User.js";
import { findWorkingTerm } from "./dashboardService.js";
import { expireOverdueSwapRequests } from "./swapRequestService.js";

/*
| Requirement 122 - the coordinator's pending-work dashboard.
|
| Everything here is READ ONLY and derived from the schedule status that the
| workflow actions set (draft, review, change request, approval, settlement,
| processing, group swaps). Nothing on this page can overwrite a status.
|
| When a later feature adds a new status or request kind, add it to
| STATUS_INFO and it appears in every grouping without touching the page.
*/

// For each workflow status: what kind of request it stands for, who must act next,
// and whether somebody still has work to do
const STATUS_INFO = {
  // Normal students
  "Not Assigned": { requestType: "Standard group", waitingOn: "Coordinator", awaiting: true, blockingStep: "Coordinator to assign a standard group" },
  "Schedule Assigned": { requestType: "Standard group", waitingOn: null, awaiting: false },
  "Swap Request Open": { requestType: "Group swap", waitingOn: "Another student", awaiting: true, blockingStep: "Waiting for another student to complete the swap" },
  "Swap Completed": { requestType: "Group swap", waitingOn: null, awaiting: false },
  "Swap Withdrawn": { requestType: "Group swap", waitingOn: null, awaiting: false },
  "Swap Expired": { requestType: "Group swap", waitingOn: null, awaiting: false },

  // Advising students
  "Not Started": { requestType: "Draft schedule", waitingOn: "Advisor", awaiting: true, blockingStep: "Advisor to create draft schedule" },
  Draft: { requestType: "Draft schedule", waitingOn: "Advisor", awaiting: true, blockingStep: "Advisor to complete and validate the draft" },
  Reopened: { requestType: "Draft schedule", waitingOn: "Advisor", awaiting: true, blockingStep: "Advisor to update and re-validate the draft" },
  "Ready for Student Review": { requestType: "Student review", waitingOn: "Student", awaiting: true, blockingStep: "Student to review the schedule" },
  "Change Request Pending": { requestType: "Slot-change request", waitingOn: "Advisor", awaiting: true, blockingStep: "Advisor to resolve the slot-change request" },
  "Pending Approval": { requestType: "Approval", waitingOn: "Coordinator", awaiting: true, blockingStep: "Coordinator approval required" },
  "Awaiting Payment Choice": { requestType: "Payment choice", waitingOn: "Student", awaiting: true, blockingStep: "Student to choose a payment option" },
  "Deferred to Next Installment": { requestType: "Settlement", waitingOn: "Advisor", awaiting: true, blockingStep: "Advisor to process the schedule" },
  "Ready to Process": { requestType: "Processing", waitingOn: "Advisor", awaiting: true, blockingStep: "Advisor to process the schedule" },
  Processed: { requestType: "Processing", waitingOn: null, awaiting: false },
};

const UNKNOWN = { requestType: "Other", waitingOn: null, awaiting: false };

const TYPE_LABEL = { normal: "Normal students", advising: "Advising students" };

const infoFor = (status) => STATUS_INFO[status] ?? UNKNOWN;

function statusCounts(rows) {
  const counts = new Map();

  for (const row of rows) {
    counts.set(row.workflowStatus, (counts.get(row.workflowStatus) ?? 0) + 1);
  }

  return [...counts.entries()]
    .map(([status, count]) => ({ status, count, awaiting: infoFor(status).awaiting }))
    .sort((a, b) => b.count - a.count || a.status.localeCompare(b.status));
}

const advisorOf = (student) =>
  student.assignedAdvisor
    ? {
        id: String(student.assignedAdvisor._id),
        fullName: student.assignedAdvisor.fullName,
        email: student.assignedAdvisor.email,
      }
    : null;

export async function getPendingWork(now = new Date()) {
  const working = await findWorkingTerm(now);

  // Swap requests expire lazily; settle any overdue ones first so no student is shown
  // as "Swap Request Open" after the swap deadline has passed
  if (working.term) await expireOverdueSwapRequests({ term: working.term._id }, now);

  const students = await User.find({ role: "student", active: { $ne: false } })
    .select("fullName studentId studentType assignedAdvisor")
    .populate("assignedAdvisor", "fullName email")
    .lean();

  const schedules = working.term
    ? await StudentSchedule.find({ term: working.term._id, student: { $in: students.map((s) => s._id) } })
        .select("student status blockingStep updatedAt")
        .lean()
    : [];

  const scheduleOf = new Map(schedules.map((s) => [String(s.student), s]));

  const rows = students.map((student) => {
    const schedule = scheduleOf.get(String(student._id));
    const type = student.studentType === "advising" ? "advising" : "normal";
    const workflowStatus = schedule?.status ?? (type === "advising" ? "Not Started" : "Not Assigned");
    const info = infoFor(workflowStatus);

    return {
      id: String(student._id),
      studentId: student.studentId,
      fullName: student.fullName,
      studentType: type,
      advisor: type === "advising" ? advisorOf(student) : null,
      workflowStatus,
      blockingStep: schedule?.blockingStep || info.blockingStep || null,
      requestType: info.requestType,
      waitingOn: info.waitingOn,
      awaitingAction: info.awaiting,
      lastUpdateTime: schedule?.updatedAt ?? null,
    };
  });

  // Whoever has waited longest comes first
  rows.sort((a, b) => {
    if (a.awaitingAction !== b.awaitingAction) return a.awaitingAction ? -1 : 1;

    return (a.lastUpdateTime ? new Date(a.lastUpdateTime).getTime() : 0) - (b.lastUpdateTime ? new Date(b.lastUpdateTime).getTime() : 0);
  });

  const byStudentType = ["advising", "normal"].map((type) => {
    const group = rows.filter((r) => r.studentType === type);

    return {
      type,
      label: TYPE_LABEL[type],
      total: group.length,
      awaiting: group.filter((r) => r.awaitingAction).length,
      statuses: statusCounts(group),
    };
  });

  const requestTypes = [...new Set(rows.map((r) => r.requestType))];
  const byRequestType = requestTypes
    .map((requestType) => {
      const group = rows.filter((r) => r.requestType === requestType);
      const waiting = group.filter((r) => r.awaitingAction);

      return {
        requestType,
        total: group.length,
        awaiting: waiting.length,
        waitingOn: [...new Set(waiting.map((r) => r.waitingOn).filter(Boolean))],
        statuses: statusCounts(group),
      };
    })
    .sort((a, b) => b.awaiting - a.awaiting || b.total - a.total || a.requestType.localeCompare(b.requestType));

  const advisingRows = rows.filter((r) => r.studentType === "advising");
  const advisorKeys = [...new Set(advisingRows.map((r) => r.advisor?.id ?? "none"))];
  const byAdvisor = advisorKeys
    .map((key) => {
      const group = advisingRows.filter((r) => (r.advisor?.id ?? "none") === key);

      return {
        advisor: group[0].advisor,
        total: group.length,
        awaiting: group.filter((r) => r.awaitingAction).length,
        statuses: statusCounts(group),
      };
    })
    .sort((a, b) => b.awaiting - a.awaiting || b.total - a.total);

  return {
    term: working.term
      ? { id: String(working.term._id), label: `${working.term.season} ${working.term.academicYear}`, phase: working.phase }
      : null,
    generatedAt: now,
    totals: {
      students: rows.length,
      normal: rows.filter((r) => r.studentType === "normal").length,
      advising: advisingRows.length,
      awaitingAction: rows.filter((r) => r.awaitingAction).length,
      upToDate: rows.filter((r) => !r.awaitingAction).length,
    },
    byStudentType,
    byRequestType,
    byAdvisor,
    rows,
  };
}
