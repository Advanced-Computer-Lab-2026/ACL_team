
import {
  SchedulingPreferenceError,
  getMyPreferences,
  saveMyPreferences,
  getStudentPreferences,
} from "../services/schedulingPreferenceService.js";

function handleError(res, error) {
  if (error instanceof SchedulingPreferenceError) {
    return res.status(error.status).json({
      error: {
        code: error.code,
        message: error.message,
      },
    });
  }

  if (error.name === "ValidationError" || error.name === "CastError") {
    return res.status(400).json({
      error: {
        code: "INVALID_PREFERENCES",
        message: error.message,
      },
    });
  }

  console.error("Scheduling preference error:", error);

  return res.status(500).json({
    error: {
      code: "INTERNAL_SERVER_ERROR",
      message: "An unexpected error occurred.",
    },
  });
}

export async function getMySchedulingPreferences(req, res) {
  try {
    const result = await getMyPreferences(
      req.user._id,
      req.params.termId
    );

    return res.json(result);
  } catch (error) {
    return handleError(res, error);
  }
}

export async function saveMySchedulingPreferences(req, res) {
  try {
    const preferences = await saveMyPreferences({
      studentId: req.user._id,
      termId: req.params.termId,
      body: req.body,
    });

    return res.json({
      message: "Scheduling preferences saved successfully.",
      preferences,
    });
  } catch (error) {
    return handleError(res, error);
  }
}

export async function getStudentSchedulingPreferences(req, res) {
  try {
    const result = await getStudentPreferences({
      viewer: req.user,
      studentId: req.params.studentId,
      termId: req.params.termId,
    });

    return res.json(result);
  } catch (error) {
    return handleError(res, error);
  }
}

