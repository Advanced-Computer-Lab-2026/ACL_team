import api from "./api.js";

// Walking-time check of a student's schedule (accessibility feature, step 3)
export async function getScheduleCheck(studentId, mode) {
  return (await api.get("/accessibility/schedule-check", { params: { ...(studentId ? { student: studentId } : {}), ...(mode ? { mode } : {}) } })).data;
}

// Step 6: attend another group of the same course with the same instructor while an arrangement lasts
export async function getCross(studentId) {
  return (await api.get("/accessibility/cross", { params: studentId ? { student: studentId } : {} })).data;
}
export async function startCross(slot, altSlot) {
  return (await api.post("/accessibility/cross", { slot, altSlot })).data;
}
export async function cancelCross(id) {
  return (await api.post(`/accessibility/cross/${id}/cancel`)).data;
}

// The Schedule Planner (Mohsen for the Coordinator, "<first name> 2" for advisors)
export async function getPlan(studentId) {
  return (await api.get("/accessibility/plan", { params: studentId ? { student: studentId } : {} })).data;
}
