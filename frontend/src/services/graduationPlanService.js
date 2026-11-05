import api from "./api.js";

// Member 7 - Graduation plans (Requirements 103-107, 110-114)

/* ---------------- Advisor ---------------- */

// Req 110: my plans, including private drafts
export async function getMyGraduationPlans() {
  const response = await api.get("/graduation-plans/advisor/mine");
  return response.data.plans;
}

// Remaining courses, plan terms and my existing plan for one student
export async function getPlanEditorContext(studentId) {
  const response = await api.get(`/graduation-plans/advisor/students/${studentId}`);
  return response.data;
}

// Reqs 103, 106: assignments = [{ courseCode, termId }]
export async function createGraduationPlan(studentId, assignments) {
  const response = await api.post("/graduation-plans/advisor", { studentId, assignments });
  return response.data;
}

// Reqs 104, 106
export async function updateGraduationPlan(planId, assignments) {
  const response = await api.put(`/graduation-plans/advisor/${planId}`, { assignments });
  return response.data;
}

// Req 105
export async function deleteGraduationPlan(planId) {
  const response = await api.delete(`/graduation-plans/advisor/${planId}`);
  return response.data;
}

// Req 107
export async function submitGraduationPlan(planId) {
  const response = await api.post(`/graduation-plans/advisor/${planId}/submit`);
  return response.data;
}

/* ---------------- Coordinator ---------------- */

// Reqs 110-112: filters = { status, advisorId, from, to, q }
export async function getSubmittedPlans(filters = {}) {
  const params = Object.fromEntries(Object.entries(filters).filter(([, value]) => value));
  const response = await api.get("/graduation-plans/coordinator", { params });
  return response.data.plans;
}

export async function getSubmittedPlanFilters() {
  const response = await api.get("/graduation-plans/coordinator/filters");
  return response.data;
}

// Req 113: decision = "accept" | "reject"
export async function decideGraduationPlan(planId, decision, note) {
  const response = await api.post(`/graduation-plans/coordinator/${planId}/decision`, { decision, note });
  return response.data;
}

/* ---------------- Shared ---------------- */

export async function getGraduationPlan(planId) {
  const response = await api.get(`/graduation-plans/staff/${planId}`);
  return response.data.plan;
}

// Req 114: advising student's accepted plan
export async function getMyAcceptedPlan() {
  const response = await api.get("/graduation-plans/my");
  return response.data.plan;
}
