import api from "./api.js";

export async function getMyAcademicImprovement() {
  return (await api.get("/academic-improvement/mine")).data;
}

export async function submitAcademicImprovement(body) {
  return (await api.post("/academic-improvement", body)).data.request;
}

export async function getAcademicImprovementInbox() {
  return (await api.get("/academic-improvement/inbox")).data.requests;
}

export async function getCoordinatorAcademicImprovementRequests() {
  return (await api.get("/academic-improvement/coordinator/requests")).data.requests;
}

export async function getAdvisorAcademicImprovementRequest(requestId) {
  return (await api.get(`/academic-improvement/advisor/requests/${requestId}`)).data;
}

export async function saveAcademicImprovementPlan(requestId, body) {
  return (await api.put(`/academic-improvement/advisor/requests/${requestId}/plan`, body)).data;
}

export async function publishAcademicImprovementPlan(requestId) {
  return (await api.post(`/academic-improvement/advisor/requests/${requestId}/plan/publish`)).data;
}

export async function getMyAcademicImprovementPlans() {
  return (await api.get("/academic-improvement/my/plans")).data.plans;
}

export async function reviewAcademicImprovementPlan(planId, decision, note = "") {
  return (await api.patch(`/academic-improvement/my/plans/${planId}/review`, { decision, note })).data;
}

export async function simulateAdvisorScenarios(requestId, body) {
  return (await api.post(`/academic-improvement/advisor/requests/${requestId}/simulate`, body)).data;
}

export async function simulateMyScenarios(body) {
  return (await api.post("/academic-improvement/my/simulate", body)).data;
}
