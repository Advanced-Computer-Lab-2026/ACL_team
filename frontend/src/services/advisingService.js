import api from "./api";

export async function addAdvisor(email) {
  const response = await api.post("/advising/advisors", {
    email,
  });

  return response.data;
}

export async function removeAdvisor(email) {
  const response = await api.delete("/advising/advisors", {
    data: { email },
  });

  return response.data;
}

export async function getAdvisors() {
  const response = await api.get("/advising/advisors");
  return response.data;
}

export async function getAdvisingStudents() {
  const response = await api.get("/advising/students");
  return response.data;
}

export async function assignAdvisor(studentId, advisorEmail) {
  const response = await api.post(
    `/advising/students/${studentId}/advisor`,
    { advisorEmail }
  );

  return response.data;
}

export async function getMyAdvisor() {
  const response = await api.get("/advising/my-advisor");
  return response.data;
}

/**
 * Requirement 50, 51, 52
 * Advisor: advising students with optional search and filters.
 */
export async function getAdvisorStudents(query, filters = {}) {
  const params = {};
  if (query) params.query = query;
  for (const [key, value] of Object.entries(filters || {})) {
    if (value) params[key] = value;
  }
  const response = await api.get("/advising/advisor/students", { params });
  return response.data;
}

/**
 * Requirement 52
 * Advisor: list of advisors for the "Advisor" filter.
 */
export async function getAdvisorOptions() {
  const response = await api.get("/advising/advisor/advisor-options");
  return response.data;
}

/**
 * Requirement 54, 61 (Advisor / Coordinator)
 */
export async function getStudentAcademicHistory(studentId) {
  const response = await api.get(`/advising/students/${studentId}/history`);
  return response.data;
}

/**
 * Requirement 55 (Advisor / Coordinator): years the student attended.
 */
export async function getStudentYears(studentId) {
  const response = await api.get(`/advising/students/${studentId}/years`);
  return response.data;
}

/**
 * Requirement 55 (Advisor / Coordinator): transcript for one academic year.
 * The year contains a "/" (e.g. 2024/2025), so it must be URL-encoded.
 */
export async function getStudentTranscript(studentId, year) {
  const response = await api.get(
    `/advising/students/${studentId}/transcript/${encodeURIComponent(year)}`
  );
  return response.data;
}

/**
 * Requirement 54, 55, 56: the advising student's OWN data.
 */
export async function getMyAcademicHistory() {
  const response = await api.get("/advising/my/history");
  return response.data;
}

export async function getMyYears() {
  const response = await api.get("/advising/my/years");
  return response.data;
}

export async function getMyTranscript(year) {
  const response = await api.get(`/advising/my/transcript/${encodeURIComponent(year)}`);
  return response.data;
}

export async function requestMandatoryCourseRemoval(studentId, courseCode, request) {
  const response = await api.post(
    `/advising/students/${studentId}/mandatory-courses/${encodeURIComponent(courseCode)}/removal-request`,
    request
  );
  return response.data;
}

/**
 * Requirements 65, 66, 67, 68 (Coordinator)
 */
export async function getMandatoryRemovalRequestsForCoordinator(query, filters = {}) {
  const params = {};
  if (query) params.query = query;
  for (const [key, value] of Object.entries(filters || {})) {
    if (value) params[key] = value;
  }
  const response = await api.get("/advising/coordinator/mandatory-removals", { params });
  return response.data;
}

/**
 * Requirement 69 (Coordinator)
 */
export async function decideMandatoryRemovalRequest(requestId, decision, note) {
  const response = await api.patch(`/advising/coordinator/mandatory-removals/${requestId}/decision`, {
    decision,
    note,
  });
  return response.data;
}