import {
  AdvisingSlotError,
  assignGroup,
  changeGroup,
  getCourseGroups,
  getDraftOverview,
  removeGroup,
} from "../services/advisingSlotService.js";
import { getWorkflow, markReady, processSchedule, reopenSchedule } from "../services/advisingWorkflowService.js";

function sendError(res, error, label) {
  if (error instanceof AdvisingSlotError) {
    return res.status(error.status).json({ code: error.code, message: error.message, ...error.extra });
  }

  console.error(`${label}:`, error);

  return res.status(500).json({ code: "SERVER_ERROR", message: "The schedule could not be updated." });
}

// GET /api/advising-schedules/students/:studentId
export async function showDraft(req, res) {
  try {
    return res.status(200).json(await getDraftOverview(req.user, req.params.studentId, new Date(), req.query.termId));
  } catch (error) {
    return sendError(res, error, "showDraft");
  }
}

// GET /api/advising-schedules/students/:studentId/courses/:courseId/slots   (Requirement 75)
export async function showCourseGroups(req, res) {
  try {
    return res.status(200).json(await getCourseGroups(req.user, req.params.studentId, req.params.courseId, new Date(), req.query.termId));
  } catch (error) {
    return sendError(res, error, "showCourseGroups");
  }
}

// POST /api/advising-schedules/students/:studentId/courses/:courseId/slots   { type, groupNumber }   (Requirement 76)
export async function assign(req, res) {
  try {
    const result = await assignGroup(req.user, req.params.studentId, req.params.courseId, req.body, new Date(), req.query.termId);

    return res.status(201).json(result);
  } catch (error) {
    return sendError(res, error, "assign");
  }
}

// PATCH /api/advising-schedules/students/:studentId/courses/:courseId/slots/:type   { groupNumber }   (Requirement 77)
export async function change(req, res) {
  try {
    return res.status(200).json(await changeGroup(req.user, req.params.studentId, req.params.courseId, req.params.type, req.body, new Date(), req.query.termId));
  } catch (error) {
    return sendError(res, error, "change");
  }
}

// DELETE /api/advising-schedules/students/:studentId/courses/:courseId/slots/:type   (Requirement 78)
export async function remove(req, res) {
  try {
    return res.status(200).json(await removeGroup(req.user, req.params.studentId, req.params.courseId, req.params.type, new Date(), req.query.termId));
  } catch (error) {
    return sendError(res, error, "remove");
  }
}

/* ----------------------------------------------------------- Requirements 80-82 */

// GET /api/advising-schedules/students/:studentId/workflow
export async function showWorkflow(req, res) {
  try {
    return res.status(200).json(await getWorkflow(req.user, req.params.studentId, new Date(), req.query.termId));
  } catch (error) {
    return sendError(res, error, "showWorkflow");
  }
}

// POST /api/advising-schedules/students/:studentId/ready   (Requirement 80)
export async function ready(req, res) {
  try {
    return res.status(200).json(await markReady(req.user, req.params.studentId, new Date(), req.query.termId));
  } catch (error) {
    return sendError(res, error, "ready");
  }
}

// POST /api/advising-schedules/students/:studentId/process   (Requirement 81)
export async function processNow(req, res) {
  try {
    return res.status(200).json(await processSchedule(req.user, req.params.studentId, new Date(), req.query.termId));
  } catch (error) {
    return sendError(res, error, "processNow");
  }
}

// POST /api/advising-schedules/students/:studentId/reopen   { reason }   (Requirement 82)
export async function reopen(req, res) {
  try {
    return res.status(200).json(await reopenSchedule(req.user, req.params.studentId, req.body, new Date(), req.query.termId));
  } catch (error) {
    return sendError(res, error, "reopen");
  }
}
