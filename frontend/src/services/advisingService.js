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
 * Requirement 59 (Advisor / Coordinator / Administrator): advising reason,
 * credit-hour allowance, schedule status and bachelor-project eligibility.
 */
export async function getStudentAdvisingOverview(studentId) {
  const response = await api.get(`/advising/students/${studentId}/overview`);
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

export async function requestMandatoryRemoval(studentId, courseCode, payload) {
  return requestMandatoryCourseRemoval(studentId, courseCode, payload);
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
export async function requestExtraHours(studentId, payload) {
  const response = await api.post(`/advising/students/${studentId}/extra-hours-requests`, payload);
  return response.data;
}

export async function getStudentExtraHoursRequests(studentId) {
  const response = await api.get(`/advising/students/${studentId}/extra-hours-requests`);
  return response.data;
}

/**
 * Requirements 84, 85, 86 (Coordinator)
 */
export async function getExtraHoursRequestsForCoordinator(query, filters = {}) {
  const params = {};
  if (query) params.query = query;
  for (const [key, value] of Object.entries(filters || {})) {
    if (value) params[key] = value;
  }
  const response = await api.get("/advising/extra-hours-requests", { params });
  return response.data;
}

export async function decideExtraHoursRequest(requestId, decision, note) {
  const response = await api.patch(`/advising/extra-hours-requests/${requestId}/decision`, {
    decision,
    note,
  });
  return response.data;
}
/**
 * Requirement 88: the advising student's own approved extra-hours requests.
 */
export async function getMyExtraHoursRequests() {
  const response = await api.get("/advising/my/extra-hours-requests");
  return response.data;
}
// The requesting advisor changes a pending request's courses, hours or note
export async function updateExtraHoursRequest(requestId, payload) {
  const { data } = await api.patch(`/advising/extra-hours-requests/${requestId}`, payload);
  return data;
}

export async function withdrawExtraHoursRequest(requestId) {
  const { data } = await api.patch(`/advising/extra-hours-requests/${requestId}/withdraw`);
  return data;
}

/**
 * Requirement 90: save pay-now or next-installment. The body has no amount.
 */
export async function chooseExtraHoursSettlement(requestId, option) {
  const response = await api.patch(
    `/advising/my/extra-hours-requests/${requestId}/settlement`,
    { option }
  );
  return response.data;
}

/**
 * Requirement 91: read-only payment preview. The approved amount comes from the server.
 */
export async function getExtraHoursPaymentPreview(requestId) {
  const response = await api.get(
    `/advising/my/extra-hours-requests/${requestId}/payment-preview`
  );
  return response.data;
}

/**
 * Requirement 91: save the schedule the student explicitly selected.
 */
export async function linkExtraHoursSchedule(requestId, scheduleId) {
  const response = await api.post(
    `/advising/my/extra-hours-requests/${requestId}/schedule-link`,
    { scheduleId }
  );
  return response.data;
}

/**
 * Requirement 91: pay the approved amount from the wallet. The body has no amount.
 */
export async function payExtraHoursWithWallet(requestId) {
  const response = await api.post(
    `/advising/my/extra-hours-requests/${requestId}/payments`,
    { method: "wallet" }
  );
  return response.data;
}

/**
 * Requirement 91: start a Paymob checkout. The body has no amount.
 * The returned URL is Paymob's hosted page. The browser return does not mean paid.
 */
export async function payExtraHoursWithGateway(requestId) {
  const response = await api.post(
    `/advising/my/extra-hours-requests/${requestId}/payments`,
    { method: "gateway" }
  );
  return response.data;
}

/**
 * Requirement 91: read the server's payment state after the browser returns.
 */
export async function getExtraHoursPaymentStatus(requestId) {
  const response = await api.get(
    `/advising/my/extra-hours-requests/${requestId}/payment-status`
  );
  return response.data;
}

/**
 * Requirement 92: read-only installment preview. The approved amount comes from the server.
 */
export async function getExtraHoursInstallmentPreview(requestId) {
  const response = await api.get(
    `/advising/my/extra-hours-requests/${requestId}/installment-preview`
  );
  return response.data;
}

/**
 * Requirement 92: confirm the next installment. The body has no amount.
 * The charge stays outstanding, and the approved hours are applied.
 */
export async function confirmExtraHoursInstallment(requestId) {
  const response = await api.post(
    `/advising/my/extra-hours-requests/${requestId}/installment-confirmation`,
    {}
  );
  return response.data;
}