import api from "./api.js";

// Requirements 43-45: the list, with search (q) and filters (status, advisorId, courseId, from, to)
export async function getStaffSlotChangeRequests(params = {}) {
  const clean = Object.fromEntries(Object.entries(params).filter(([, value]) => value !== "" && value != null));
  const response = await api.get("/slot-change-requests/staff", { params: clean });

  return response.data;
}

// Values for the filter drop-downs
export async function getStaffSlotChangeFilters() {
  const response = await api.get("/slot-change-requests/staff/filters");

  return response.data;
}

// Requirement 46: one request in full
export async function getStaffSlotChangeRequest(id) {
  const response = await api.get(`/slot-change-requests/staff/${id}`);

  return response.data.request;
}

export async function resolveStaffSlotChangeRequest(id, resolution) {
  const response = await api.post(`/slot-change-requests/${id}/resolve`, resolution);

  return response.data;
}
