import {
  AdvisingError,
  addAdvisorByEmail,
  removeAdvisorByEmail,
  assignAdvisorToStudent,
  getMyAdvisor,
  listAdvisingAdvisors,
  listAdvisingStudents,
} from "../services/advisingService.js";

function handleError(res, error) {
  if (error instanceof AdvisingError) {
    return res.status(error.status).json({
      error: {
        code: error.code,
        message: error.message,
      },
    });
  }

  console.error("Advising error:", error);

  return res.status(500).json({
    error: {
      code: "INTERNAL_SERVER_ERROR",
      message: "An unexpected error occurred.",
    },
  });
}

/*
 * Requirement 11
 */
export async function addAdvisor(req, res) {
  try {
const { email } = req.body || {};
    const result = await addAdvisorByEmail(email);

    return res.status(200).json({
      message: "Advisor added to the advising system successfully.",
      ...result,
    });
  } catch (error) {
    return handleError(res, error);
  }
}

/*
 * Requirement 12
 */
export async function removeAdvisor(req, res) {
  try {
    const { email } = req.body || {};

    const result = await removeAdvisorByEmail(email);

    return res.status(200).json({
      message: "Advisor removed from the advising system successfully.",
      ...result,
    });
  } catch (error) {
    return handleError(res, error);
  }
}

/*
 * Requirement 14
 */
export async function assignAdvisor(req, res) {
  try {
    const { studentId } = req.params;
    const { advisorEmail } = req.body || {};

    const assignedBy = req.user?._id || req.user?.id;

    const result = await assignAdvisorToStudent({
      studentId,
      advisorEmail,
      assignedBy,
    });

    return res.status(200).json({
      message: result.reassigned
        ? "Advisor assigned successfully."
        : result.message,

      ...result,
    });
  } catch (error) {
    return handleError(res, error);
  }
}

/*
 * Requirement 15
 */
export async function getCurrentAdvisor(req, res) {
  try {
    const userId = req.user?._id || req.user?.id;

    const result = await getMyAdvisor(userId);

    return res.status(200).json(result);
  } catch (error) {
    return handleError(res, error);
  }
}

/*
 * Coordinator: get available advisors.
 */
export async function getAdvisors(req, res) {
  try {
    const advisors = await listAdvisingAdvisors();

    return res.status(200).json({
      advisors,
    });
  } catch (error) {
    return handleError(res, error);
  }
}

/*
 * Coordinator: get advising students.
 */
export async function getAdvisingStudents(req, res) {
  try {
    const students = await listAdvisingStudents();

    return res.status(200).json({
      students,
    });
  } catch (error) {
    return handleError(res, error);
  }
}