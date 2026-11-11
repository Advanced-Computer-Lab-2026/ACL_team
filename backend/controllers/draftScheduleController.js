import {
  DraftScheduleError,
  listDraftTerms,
  getDraft,
  createDraft,
  selectMandatoryCourses,
  addCourse,
  removeCourse,
  saveDraft,
  validateDraft,
  addBachelorProject,
  removeBachelorProject,
} from "../services/draftScheduleService.js";

function handleError(res, error) {
  if (error instanceof DraftScheduleError) {
    return res.status(error.status).json({
      error: {
        code: error.code,
        message: error.message,
      },
    });
  }

  console.error("Draft schedule error:", error);

  return res.status(500).json({
    error: {
      code: "INTERNAL_SERVER_ERROR",
      message: "An unexpected error occurred.",
    },
  });
}

/*
 * Terms whose advising deadline has not passed.
 */
export async function getDraftTerms(req, res) {
  try {
    return res.status(200).json(await listDraftTerms());
  } catch (error) {
    return handleError(res, error);
  }
}

/*
 * The student's draft for ?termId= (draft is null when none exists).
 */
export async function getStudentDraft(req, res) {
  try {
    const result = await getDraft({
      viewer: req.user,
      studentId: req.params.studentId,
      termId: req.query.termId,
    });

    return res.status(200).json(result);
  } catch (error) {
    return handleError(res, error);
  }
}

/*
 * Requirement 62
 * Create an open draft schedule.
 */
export async function createStudentDraft(req, res) {
  try {
    const result = await createDraft({
      viewer: req.user,
      studentId: req.params.studentId,
      termId: req.body?.termId,
    });

    return res.status(201).json(result);
  } catch (error) {
    return handleError(res, error);
  }
}

/*
 * Requirement 63
 * Select the mandatory courses the draft includes.
 */
export async function selectStudentMandatoryCourses(req, res) {
  try {
    const result = await selectMandatoryCourses({
      viewer: req.user,
      studentId: req.params.studentId,
      termId: req.body?.termId,
      courseIds: req.body?.courseIds,
    });

    return res.status(200).json(result);
  } catch (error) {
    return handleError(res, error);
  }
}

/*
 * Requirement 71
 * Add an eligible non-mandatory course.
 */
export async function addStudentDraftCourse(req, res) {
  try {
    const result = await addCourse({
      viewer: req.user,
      studentId: req.params.studentId,
      termId: req.body?.termId,
      courseId: req.body?.courseId,
    });

    return res.status(200).json(result);
  } catch (error) {
    return handleError(res, error);
  }
}

/*
 * Requirement 72
 * Remove a non-mandatory course (?termId=).
 */
export async function removeStudentDraftCourse(req, res) {
  try {
    const result = await removeCourse({
      viewer: req.user,
      studentId: req.params.studentId,
      termId: req.query.termId,
      courseId: req.params.courseId,
    });

    return res.status(200).json(result);
  } catch (error) {
    return handleError(res, error);
  }
}

/*
 * Requirement 74
 * Save an incomplete draft to continue later.
 */
export async function saveStudentDraft(req, res) {
  try {
    const result = await saveDraft({
      viewer: req.user,
      studentId: req.params.studentId,
      termId: req.body?.termId,
      notes: req.body?.notes,
    });

    return res.status(200).json(result);
  } catch (error) {
    return handleError(res, error);
  }
}

/*
 * Requirement 79
 * Every validation issue of the draft (?termId=).
 */
export async function getStudentDraftValidation(req, res) {
  try {
    const result = await validateDraft({
      viewer: req.user,
      studentId: req.params.studentId,
      termId: req.query.termId,
    });

    return res.status(200).json(result);
  } catch (error) {
    return handleError(res, error);
  }
}

/*
 * Requirement 60
 * Add the bachelor project (Winter or Spring) to an eligible student's draft.
 */
export async function addStudentBachelorProject(req, res) {
  try {
    const result = await addBachelorProject({
      viewer: req.user,
      studentId: req.params.studentId,
      termId: req.body?.termId,
      season: req.body?.season,
    });

    return res.status(200).json(result);
  } catch (error) {
    return handleError(res, error);
  }
}

/*
 * Requirement 60
 * Remove the bachelor project from the draft (?termId=).
 */
export async function removeStudentBachelorProject(req, res) {
  try {
    const result = await removeBachelorProject({
      viewer: req.user,
      studentId: req.params.studentId,
      termId: req.query.termId,
    });

    return res.status(200).json(result);
  } catch (error) {
    return handleError(res, error);
  }
}
