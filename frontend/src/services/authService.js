import api from "./api.js";

export async function loginRequest(email, password) {
  const response = await api.post("/auth/login", { email, password });
  return response.data;
}
