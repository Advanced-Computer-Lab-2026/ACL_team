import {
  StudentDirectoryError,
  getDirectoryStudents,
  getStudentDirectoryDetails,
  updateAccountStatus,
} from "../services/studentDirectoryService.js";

function handleError(res, error) {
  if (error instanceof StudentDirectoryError) {
    return res.status(error.status).json({
      error: {
        code: error.code,
        message: error.message,
      },
    });
  }

  console.error("Student directory error:", error);

  return res.status(500).json({
    error: {
      code: "INTERNAL_SERVER_ERROR",
      message: "An unexpected error occurred.",
    },
  });
}

export async function listStudents(req, res) {
  try {
    const result = await getDirectoryStudents(req.query);

    return res.status(200).json(result);
  } catch (error) {
    return handleError(res, error);
  }
}

export async function getStudentDetails(req, res) {
  try {
    const result = await getStudentDirectoryDetails(
      req.params.studentId,
      new Date(),
      req.user
    );

    return res.status(200).json(result);
  } catch (error) {
    return handleError(res, error);
  }
}

export async function changeAccountStatus(req, res) {
  try {
    const { active } = req.body;

    const result = await updateAccountStatus({
      userId: req.params.userId,
      active,
    });

    return res.status(200).json({
      message: `Account ${active ? "activated" : "deactivated"} successfully.`,
      user: result,
    });
  } catch (error) {
    return handleError(res, error);
  }
}