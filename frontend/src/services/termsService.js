import api from "./api";

export async function getTerms() {
  const response = await api.get("/terms");
  return response.data;
}

export async function createTerm(termData) {
  const response = await api.post("/terms", termData);
  return response.data;
}

export async function updateTerm(termId, termData) {
  const response = await api.put(`/terms/${termId}`, termData);
  return response.data;
}