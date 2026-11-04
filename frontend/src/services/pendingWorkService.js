import api from "./api.js";

// Requirement 122: the coordinator's pending-work dashboard (read only)
export async function getPendingWork() {
  const response = await api.get("/pending-work");

  return response.data;
}
