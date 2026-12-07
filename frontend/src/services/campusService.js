import api from "./api.js";

// The campus map and walking routes (accessibility feature)
export async function getCampus() {
  return (await api.get("/campus/map")).data;
}

export async function getRoutes(from, to) {
  return (await api.get("/campus/route", { params: { from, to } })).data;
}
