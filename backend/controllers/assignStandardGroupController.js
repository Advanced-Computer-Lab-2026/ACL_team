import {
  AssignStandardGroupError,
  assignStandardGroup,
  autoAssignUnscheduledStudents,
  getStandardGroupAssignment,
} from "../services/assignStandardGroupService.js";

function sendFailure(res, error, fallbackMessage) {
  if (error instanceof AssignStandardGroupError) {
    return res.status(error.status).json({
      code: error.code,
      message: error.message,
    });
  }

  console.error(fallbackMessage, error);
  return res.status(500).json({
    code: "SERVER_ERROR",
    message: fallbackMessage,
  });
}

export async function getStandardGroup(req, res) {
  try {
    const termId = typeof req.query.term === "string" && req.query.term ? req.query.term : undefined;
    const result = await getStandardGroupAssignment(req.params.studentId, new Date(), termId);
    return res.json(result);
  } catch (error) {
    return sendFailure(res, error, "The standard schedule group could not be loaded.");
  }
}

// After the term starts: random assignment for students who still have no schedule
export async function postAutoAssign(req, res) {
  try {
    const termId = typeof req.body?.termId === "string" && req.body.termId ? req.body.termId : undefined;
    const result = await autoAssignUnscheduledStudents({ coordinatorId: req.user._id, termId });
    return res.json(result);
  } catch (error) {
    return sendFailure(res, error, "Students could not be assigned automatically.");
  }
}

export async function putStandardGroup(req, res) {
  try {
    const templateId = req.body?.templateId;
    const result = await assignStandardGroup({
      studentId: req.params.studentId,
      templateId: typeof templateId === "string" ? templateId.trim() : templateId,
      coordinatorId: req.user._id,
      termId: typeof req.body?.termId === "string" && req.body.termId ? req.body.termId : undefined,
    });
    return res.json(result);
  } catch (error) {
    return sendFailure(res, error, "The standard schedule group could not be assigned.");
  }
}
