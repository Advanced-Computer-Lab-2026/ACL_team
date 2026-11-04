import api from "./api.js";

// Is the page open for this advising student, and which assigned slots can be changed?
export async function getSlotChangeOptions() {
  const response = await api.get("/slot-change-requests/options");

  return response.data;
}

// Requirement 40: ask for a change to one assigned slot, with an optional preference note
export async function requestSlotChange(slotId, note) {
  const response = await api.post("/slot-change-requests", { slotId, note });

  return response.data;
}

// Requirement 41: my requests with their statuses and the advisor's or coordinator's response
export async function getMySlotChangeRequests() {
  const response = await api.get("/slot-change-requests/mine");

  return response.data.requests;
}

// Requirement 42: withdraw one of my requests while it is still pending
export async function withdrawSlotChangeRequest(id) {
  const response = await api.post(`/slot-change-requests/${id}/withdraw`);

  return response.data;
}
