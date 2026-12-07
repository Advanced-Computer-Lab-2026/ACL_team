import api from "./api.js";

// Walking-time check of a student's schedule (accessibility feature, step 3)
export async function getScheduleCheck(studentId, mode) {
  return (await api.get("/accessibility/schedule-check", { params: { ...(studentId ? { student: studentId } : {}), ...(mode ? { mode } : {}) } })).data;
}
