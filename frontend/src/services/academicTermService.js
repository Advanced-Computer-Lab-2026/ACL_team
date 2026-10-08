import api from "./api.js";

// Schedule Templates lists terms through the existing term API.
export const ACADEMIC_TERMS_PATH = "/terms";

export function academicTermLabel(term) {
  return `${term.season} ${term.academicYear}`;
}

export async function getAcademicTerms() {
  const response = await api.get(ACADEMIC_TERMS_PATH);
  return response.data;
}