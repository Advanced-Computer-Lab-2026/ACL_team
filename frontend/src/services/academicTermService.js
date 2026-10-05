import api from "./api.js";

export async function getAcademicTerms() {
  const response = await api.get("/academic-terms");
  return response.data;
}