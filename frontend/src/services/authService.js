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

// Requirement 2, step 1: email a one-time password
export async function requestPasswordReset(email) {
  const response = await api.post("/auth/forgot-password", { email });
  return response.data;
}

// Requirement 2, step 2: set a new password with the emailed code
export async function resetPassword(email, code, newPassword) {
  const response = await api.post("/auth/reset-password", {
    email,
    code,
    newPassword,
  });
  return response.data;
}
