import api from "./api";

/**
 * Terms whose advising deadline has not passed (Advisor / Coordinator).
 */
export async function getDraftTerms() {
  const response = await api.get("/drafts/terms");
  return response.data;
}

/**
 * The advising student's draft for one term; draft is null when none exists.
 */
export async function getStudentDraft(studentId, termId) {
  const response = await api.get(`/drafts/students/${studentId}`, {
    params: { termId },
  });
  return response.data;
}

/**
 * Requirement 62: create an open draft schedule.
 */
export async function createStudentDraft(studentId, termId) {
  const response = await api.post(`/drafts/students/${studentId}`, { termId });
  return response.data;
}

/**
 * Requirement 63: save the mandatory courses the draft includes.
 */
export async function selectMandatoryCourses(studentId, termId, courseIds) {
  const response = await api.put(`/drafts/students/${studentId}/mandatory`, {
    termId,
    courseIds,
  });
  return response.data;
}

/**
 * Requirement 71: add an eligible non-mandatory course to the draft.
 */
export async function addDraftCourse(studentId, termId, courseId) {
  const response = await api.post(`/drafts/students/${studentId}/courses`, {
    termId,
    courseId,
  });
  return response.data;
}

/**
 * Requirement 72: remove a non-mandatory course from the draft.
 */
export async function removeDraftCourse(studentId, termId, courseId) {
  const response = await api.delete(`/drafts/students/${studentId}/courses/${courseId}`, {
    params: { termId },
  });
  return response.data;
}

/**
 * Requirement 74: save an incomplete draft (with optional notes) to continue later.
 */
export async function saveDraft(studentId, termId, notes) {
  const response = await api.put(`/drafts/students/${studentId}/save`, { termId, notes });
  return response.data;
}

/**
 * Requirement 60: add the bachelor project (Winter or Spring) to the draft.
 */
export async function addBachelorProject(studentId, termId, season) {
  const response = await api.put(`/drafts/students/${studentId}/bachelor`, { termId, season });
  return response.data;
}

/**
 * Requirement 60: remove the bachelor project from the draft.
 */
export async function removeBachelorProject(studentId, termId) {
  const response = await api.delete(`/drafts/students/${studentId}/bachelor`, {
    params: { termId },
  });
  return response.data;
}
