import api from "./api.js";

// Exams, entry gates and hall placement (accessibility feature, step 4)
export const getMyExams = async () => (await api.get("/exams/mine")).data.exams;
export const getMyExam = async (id) => (await api.get(`/exams/mine/${id}`)).data;
export const chooseExamGate = async (id, gate) => (await api.post(`/exams/mine/${id}/gate`, { gate })).data;

export const getExamCourses = async () => (await api.get("/exams/courses")).data.courses;
export const getExams = async () => (await api.get("/exams")).data.exams;
export const createExam = async (body) => (await api.post("/exams", body)).data;
export const getPlacement = async (id) => (await api.get(`/exams/${id}/placement`)).data;
export const suggestPlacement = async (id) => (await api.post(`/exams/${id}/suggest`)).data;
export const applyPlacement = async (id, assignments) => (await api.post(`/exams/${id}/apply`, { assignments })).data;
export const clearPlacement = async (id, student) => (await api.post(`/exams/${id}/clear`, { student })).data;
export const getStudentRoute = async (id, student) => (await api.get(`/exams/${id}/route/${student}`)).data;
