import api from "./api.js";

export async function loginRequest(email, password) {
  const response = await api.post("/auth/login", { email, password });
  return response.data;
}

// Requirement 4: the logged-in user's own profile, plus the current term
export async function fetchMe() {
  const response = await api.get("/auth/me");
  return response.data;
}
