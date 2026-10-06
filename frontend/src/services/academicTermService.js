import api from "./api.js";

// Academic terms are served at /api/terms (see backend/server.js)
export async function getAcademicTerms() {
  const response = await api.get("/terms");
  return response.data;
}
