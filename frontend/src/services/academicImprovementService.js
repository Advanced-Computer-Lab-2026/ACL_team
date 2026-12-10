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

export async function getCoordinatorAcademicImprovementRequest(requestId) {
  return (await api.get(`/academic-improvement/coordinator/requests/${requestId}`)).data;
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

// The student's map: tick the advisor's steps and add up to five of their own
export async function saveMyPlanSteps(planId, steps) {
  const response = await api.put(`/academic-improvement/my/plans/${planId}/steps`, { steps });
  return response.data.steps;
}

// The student's own planner (a private draft of goals and targets)
export async function getMyPlanner() {
  return (await api.get("/academic-improvement/my/planner")).data.entries;
}

export async function saveMyPlanner(entries) {
  return (await api.put("/academic-improvement/my/planner", { entries })).data.entries;
}
