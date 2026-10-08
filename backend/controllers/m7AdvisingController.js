import {
  AdvisingError,
  getStudentAcademicHistory,
  getStudentTranscriptByYear,
  getStudentYears,
  listAdvisorOptions,
} from "../services/advisingService.js";

function handleError(res, error) {
  if (error instanceof AdvisingError) {
    return res.status(error.status).json({
      error: { code: error.code, message: error.message },
    });
  }

  console.error("Advising (M7) error:", error);

  return res.status(500).json({
    error: {
      code: "INTERNAL_SERVER_ERROR",
      message: "An unexpected error occurred.",
    },
  });
}

function currentUserId(req) {
  return req.user?._id || req.user?.id;
}

/*
 * Any student (normal or advising) may read their OWN academic records.
 * Staff use the /students/:studentId/... routes instead.
 */
export function requireStudent(req, res, next) {
  if (req.user?.role !== "student") {
    return res.status(403).json({
      error: {
        code: "STUDENT_ONLY",
        message: "Only students can access their own academic records.",
      },
    });
  }
  return next();
}

const OWN_RECORDS = { includeNormal: true };

/*
 * Requirement 52
 * Advisor: list of advisors for the "Advisor" filter.
 * GET /api/advising/advisor/advisor-options
 */
export async function getAdvisorOptions(req, res) {
  try {
    const advisors = await listAdvisorOptions();
    return res.status(200).json({ advisors });
  } catch (error) {
    return handleError(res, error);
  }
}

/*
 * Requirement 55
 * Advisor / Coordinator: academic years the student actually attended.
 * GET /api/advising/students/:studentId/years
 */
export async function getYearsForStudent(req, res) {
  try {
    const result = await getStudentYears(req.params.studentId);
    return res.status(200).json(result);
  } catch (error) {
    return handleError(res, error);
  }
}

/*
 * Requirement 54
 * Any student (normal or advising): their OWN academic history.
 * Mandatory-course candidates are removed because Requirement 61
 * is for Advisors and Coordinators only.
 * GET /api/advising/my/history
 */
export async function getMyHistory(req, res) {
  try {
    const { mandatoryCandidates, ...result } = await getStudentAcademicHistory(
      currentUserId(req),
      OWN_RECORDS
    );
    return res.status(200).json(result);
  } catch (error) {
    return handleError(res, error);
  }
}

/*
 * Requirement 55
 * Any student (normal or advising): academic years they attended.
 * GET /api/advising/my/years
 */
export async function getMyYears(req, res) {
  try {
    const result = await getStudentYears(currentUserId(req), OWN_RECORDS);
    return res.status(200).json(result);
  } catch (error) {
    return handleError(res, error);
  }
}

/*
 * Requirement 55, 56
 * Any student (normal or advising): their OWN transcript for one academic year.
 * GET /api/advising/my/transcript/:year   (year is URL-encoded, e.g. 2024%2F2025)
 */
export async function getMyTranscript(req, res) {
  try {
    const result = await getStudentTranscriptByYear(
      currentUserId(req),
      req.params.year,
      OWN_RECORDS
    );
    return res.status(200).json(result);
  } catch (error) {
    return handleError(res, error);
  }
}