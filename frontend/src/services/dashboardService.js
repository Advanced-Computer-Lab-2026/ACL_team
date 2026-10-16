import api from "./api.js";

// The signed-in user's dashboard (the shape depends on their role)
export async function getMyDashboard() {
  const response = await api.get("/dashboard");

  return response.data;
}
