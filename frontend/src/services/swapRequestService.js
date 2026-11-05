import api from "./api.js";

// Member 7 - Whole-schedule swaps (Requirements 35-39)

export async function getSwapOverview() {
  const response = await api.get("/swap-requests/overview");
  return response.data;
}

// Requirement 35
export async function submitSwapRequest(desiredTemplateIds) {
  const response = await api.post("/swap-requests", { desiredTemplateIds });
  return response.data;
}

// Requirement 36
export async function getCompletableSwapRequests() {
  const response = await api.get("/swap-requests/open");
  return response.data;
}

// Requirement 37
export async function completeSwapRequest(requestId) {
  const response = await api.post(`/swap-requests/${requestId}/complete`);
  return response.data;
}

// Requirement 38
export async function getMySwapRequests() {
  const response = await api.get("/swap-requests/mine");
  return response.data.requests;
}

// Requirement 39
export async function withdrawSwapRequest(requestId) {
  const response = await api.post(`/swap-requests/${requestId}/withdraw`);
  return response.data;
}
