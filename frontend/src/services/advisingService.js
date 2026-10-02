import api from "./api";

export async function addAdvisor(email) {
  const response = await api.post("/advising/advisors", {
    email,
  });

  return response.data;
}

export async function removeAdvisor(email) {
  const response = await api.delete("/advising/advisors", {
    data: { email },
  });

  return response.data;
}

export async function getAdvisors() {
  const response = await api.get("/advising/advisors");
  return response.data;
}

export async function getAdvisingStudents() {
  const response = await api.get("/advising/students");
  return response.data;
}

export async function assignAdvisor(studentId, advisorEmail) {
  const response = await api.post(
    `/advising/students/${studentId}/advisor`,
    { advisorEmail }
  );

  return response.data;
}

export async function getMyAdvisor() {
  const response = await api.get("/advising/my-advisor");
  return response.data;
}