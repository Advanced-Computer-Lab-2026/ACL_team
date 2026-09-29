import {
  AssignStandardGroupError,
  assignStandardGroup,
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
    const result = await getStandardGroupAssignment(req.params.studentId);
    return res.json(result);
  } catch (error) {
    return sendFailure(res, error, "The standard schedule group could not be loaded.");
  }
}

export async function putStandardGroup(req, res) {
  try {
    const templateId = req.body?.templateId;
    const result = await assignStandardGroup({
      studentId: req.params.studentId,
      templateId: typeof templateId === "string" ? templateId.trim() : templateId,
      coordinatorId: req.user._id,
    });
    return res.json(result);
  } catch (error) {
    return sendFailure(res, error, "The standard schedule group could not be assigned.");
  }
}
