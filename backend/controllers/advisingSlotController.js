import {
  AdvisingSlotError,
  assignGroup,
  changeGroup,
  getCourseGroups,
  getDraftOverview,
  removeGroup,
} from "../services/advisingSlotService.js";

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
    return res.status(200).json(await getDraftOverview(req.user, req.params.studentId));
  } catch (error) {
    return sendError(res, error, "showDraft");
  }
}

// GET /api/advising-schedules/students/:studentId/courses/:courseId/slots   (Requirement 75)
export async function showCourseGroups(req, res) {
  try {
    return res.status(200).json(await getCourseGroups(req.user, req.params.studentId, req.params.courseId));
  } catch (error) {
    return sendError(res, error, "showCourseGroups");
  }
}

// POST /api/advising-schedules/students/:studentId/courses/:courseId/slots   { type, groupNumber }   (Requirement 76)
export async function assign(req, res) {
  try {
    const result = await assignGroup(req.user, req.params.studentId, req.params.courseId, req.body);

    return res.status(201).json(result);
  } catch (error) {
    return sendError(res, error, "assign");
  }
}

// PATCH /api/advising-schedules/students/:studentId/courses/:courseId/slots/:type   { groupNumber }   (Requirement 77)
export async function change(req, res) {
  try {
    return res.status(200).json(await changeGroup(req.user, req.params.studentId, req.params.courseId, req.params.type, req.body));
  } catch (error) {
    return sendError(res, error, "change");
  }
}

// DELETE /api/advising-schedules/students/:studentId/courses/:courseId/slots/:type   (Requirement 78)
export async function remove(req, res) {
  try {
    return res.status(200).json(await removeGroup(req.user, req.params.studentId, req.params.courseId, req.params.type));
  } catch (error) {
    return sendError(res, error, "remove");
  }
}
