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
 * Get advising students with optional search and filters.
 */
export async function getAdvisorStudents(query, filters) {
  const params = { query };
  if (filters) {
    Object.assign(params, filters);
  }
  const response = await api.get("/advising/advisor/students", { params });
  return response.data;
}

/**
 * Requirement 54, 61
 * Get student academic history.
 */
export async function getStudentAcademicHistory(studentId) {
  const response = await api.get(`/advising/students/${studentId}/history`);
  return response.data;
}

/**
 * Requirement 55
 * Get student transcript for a specific year.
 */
export async function getStudentTranscript(studentId, year) {
  const response = await api.get(`/advising/students/${studentId}/transcript/${year}`);
  return response.data;
}
