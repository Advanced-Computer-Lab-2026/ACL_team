import api from "./api.js";

// Special arrangements for medical reasons (accessibility feature, step 2)
export async function getAccommodationOptions() {
  return (await api.get("/accommodations/options")).data;
}
export async function submitAccommodation(form) {
  return (await api.post("/accommodations", form)).data.request;
}
export async function getMyAccommodations() {
  return (await api.get("/accommodations/mine")).data.requests;
}
export async function getAccommodation(id) {
  return (await api.get(`/accommodations/${id}`)).data;
}
export async function cancelAccommodation(id) {
  return (await api.post(`/accommodations/${id}/cancel`)).data.request;
}
export async function getAccommodationQueue(scope) {
  return (await api.get("/accommodations/review", { params: { scope } })).data.requests;
}
export async function decideAccommodation(id, decision, note) {
  return (await api.post(`/accommodations/${id}/decision`, { decision, note })).data;
}
// The medical file is private and needs the login token, so it is fetched and opened from here
export async function openEvidence(id) {
  const response = await api.get(`/accommodations/${id}/evidence`, { responseType: "blob" });
  const url = URL.createObjectURL(response.data);
  window.open(url, "_blank", "noopener");
  setTimeout(() => URL.revokeObjectURL(url), 60000);
}
// The analyst reads the excuse for the reviewers. The answer is kept on the request, so the file is read once.
export async function analyzeAccommodation(id, force = false) {
  return (await api.post(`/accommodations/${id}/analyze`, { force })).data;
}
