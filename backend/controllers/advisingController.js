import {
  AdvisingError,
  addAdvisorByEmail,
  removeAdvisorByEmail,
  assignAdvisorToStudent,
  getMyAdvisor,
  listAdvisingAdvisors,
  listAdvisingStudents,
  searchAndFilterAdvisingStudents,
  getStudentAcademicHistory,
  getStudentTranscriptByYear,
  createMandatoryRemovalRequest,
  createExtraHoursRequest,
  listStudentExtraHoursRequests,
  listExtraHoursRequestsForCoordinator,
  decideExtraHoursRequest,
  listMyExtraHoursRequests,
  withdrawExtraHoursRequest,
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
/*
 * Requirement 50, 51, 52
 * Advisor's Student List with Search and Filters.
 */
export async function getAdvisorStudents(req, res) {
  try {
    const { query, ...filters } = req.query;
    const currentAdvisorId = req.user?._id || req.user?.id;

    const students = await searchAndFilterAdvisingStudents({
      query,
      filters,
      currentAdvisorId,
    });

    return res.status(200).json({
      students,
    });
  } catch (error) {
    return handleError(res, error);
  }
}

/*
 * Requirement 54, 61
 * Student Academic History.
 */
export async function getAcademicHistory(req, res) {
  try {
    const studentId = req.user?.role === "student"
      ? req.user._id
      : req.params.studentId;

    const result = await getStudentAcademicHistory(studentId);

    return res.status(200).json(result);
  } catch (error) {
    return handleError(res, error);
  }
}

/*
 * Requirement 55
 * Student Transcript by Year.
 */
export async function getTranscript(req, res) {
  try {
    const studentId = req.user?.role === "student"
      ? req.user._id
      : req.params.studentId;

    const { year } = req.params;
    const result = await getStudentTranscriptByYear(studentId, year);

    return res.status(200).json(result);
  } catch (error) {
    return handleError(res, error);
  }
}
export async function requestMandatoryRemoval(req, res) {
  try {
    const { studentId, courseCode } = req.params;
    const { reasonType, reason, relatedCourseCode } = req.body || {};
    const advisorId = req.user?._id || req.user?.id;

    const result = await createMandatoryRemovalRequest({
      studentId, courseCode, reasonType, reason, relatedCourseCode, advisorId,
    });

    return res.status(201).json({ message: "Removal request submitted.", ...result });
  } catch (error) {
    return handleError(res, error);
  }
}
export async function requestExtraHours(req, res) {
  try {
    const { studentId } = req.params;
    const { items, note } = req.body || {};
    const advisorId = req.user?._id || req.user?.id;

    const result = await createExtraHoursRequest({ studentId, items, note, advisorId });
    return res.status(201).json({ message: "Extra-hours request submitted.", ...result });
  } catch (error) {
    return handleError(res, error);
  }
}

export async function getExtraHoursRequests(req, res) {
  try {
    const result = await listStudentExtraHoursRequests(req.params.studentId);
    return res.status(200).json(result);
  } catch (error) {
    return handleError(res, error);
  }
}
/*
 * Requirements 84, 85, 86
 * Coordinator: all extra-hours requests with search and filters.
 */
export async function getAllExtraHoursRequests(req, res) {
  try {
    const { query, ...filters } = req.query;
    const result = await listExtraHoursRequestsForCoordinator({ query, filters });
    return res.status(200).json(result);
  } catch (error) {
    return handleError(res, error);
  }
}
/*
 * Requirement 87
 * Coordinator: approve or reject an extra-hours request.
 */
export async function decideExtraHours(req, res) {
  try {
    const { requestId } = req.params;
    const { decision, note } = req.body || {};
    const coordinatorId = req.user?._id || req.user?.id;

    const result = await decideExtraHoursRequest({ requestId, decision, note, coordinatorId });

    return res.status(200).json({
      message: decision === "approved" ? "Request approved." : "Request rejected.",
      ...result,
    });
  } catch (error) {
    return handleError(res, error);
  }
}
/*
 * Requirements 88 and 95
 * Advising student: my extra-hours requests and their status history.
 */
export async function getMyExtraHours(req, res) {
  try {
    const userId = req.user?._id || req.user?.id;
    const result = await listMyExtraHoursRequests(userId);
    return res.status(200).json(result);
  } catch (error) {
    return handleError(res, error);
  }
}
export async function withdrawExtraHours(req, res) {
  try {
    const result = await withdrawExtraHoursRequest({
      requestId: req.params.requestId,
      advisorId: req.user?.id || req.user?._id,
    });
    res.json(result);
  } catch (error) {
    handleError(res, error);
  }
}
