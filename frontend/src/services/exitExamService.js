import api from "./api.js";

// Member 7 - Exit exams (Requirements 108, 109, 115)

// Req 108: eligibility and this student's requests
export async function getExitExamContext(studentId) {
  const response = await api.get(`/exit-exams/advisor/students/${studentId}`);
  return response.data;
}

// Req 108
export async function requestExitExam(studentId, courseCode, reason) {
  const response = await api.post("/exit-exams/advisor", { studentId, courseCode, reason });
  return response.data;
}

// Req 109: filters = { status, q }
export async function getExitExamRequests(filters = {}) {
  const params = Object.fromEntries(Object.entries(filters).filter(([, value]) => value));
  const response = await api.get("/exit-exams/coordinator", { params });
  return response.data.requests;
}

// Req 109: decision = "approve" | "reject"
export async function decideExitExamRequest(requestId, decision, note) {
  const response = await api.post(`/exit-exams/coordinator/${requestId}/decision`, { decision, note });
  return response.data;
}

// Req 115
export async function getMyExitExamRequests() {
  const response = await api.get("/exit-exams/my");
  return response.data.requests;
}
