import api from "./api.js";

// Verifiable official documents, step 1: the Administrator configures the types and templates

export async function getDocumentMeta() {
  return (await api.get("/documents/meta")).data;
}

export async function getDocumentTypes() {
  return (await api.get("/documents/types")).data.types;
}

export async function createDocumentType(data) {
  return (await api.post("/documents/types", data)).data.type;
}

export async function updateDocumentType(id, data) {
  return (await api.patch(`/documents/types/${id}`, data)).data.type;
}

export async function setDocumentTypeActive(id, active) {
  return (await api.post(`/documents/types/${id}/${active ? "activate" : "deactivate"}`)).data.type;
}

export async function getDocumentTemplates() {
  return (await api.get("/documents/templates")).data.templates;
}

export async function getTemplateVersions(key) {
  return (await api.get(`/documents/templates/${key}/versions`)).data.versions;
}

export async function saveDocumentTemplate(key, data) {
  return (await api.post(`/documents/templates/${key}`, data)).data;
}

export async function getDocumentEvents() {
  return (await api.get("/documents/events")).data.events;
}

// Student side (step 2): the documents a student can ask for, with eligibility from the real records
export async function getDocumentCatalogue() {
  return (await api.get("/documents/catalogue")).data.documents;
}

// Asking for a document (step 3)
export async function getCatalogueEntry(key) {
  return (await api.get(`/documents/catalogue/${key}`)).data.document;
}

export async function submitDocumentRequest(data) {
  return (await api.post("/documents/requests", data)).data;
}

export async function getMyDocumentRequests() {
  return (await api.get("/documents/requests")).data.requests;
}

export async function getMyDocumentRequest(id) {
  return (await api.get(`/documents/requests/${id}`)).data.request;
}

export async function cancelDocumentRequest(id) {
  return (await api.post(`/documents/requests/${id}/cancel`)).data.request;
}

export async function replyToDocumentRequest(id, message) {
  return (await api.post(`/documents/requests/${id}/reply`, { message })).data.request;
}

// Advisors and the Coordinator (step 4)
export async function getReviewQueue(scope = "waiting") {
  return (await api.get("/documents/review", { params: { scope } })).data.requests;
}

export async function getReviewRequest(id) {
  return (await api.get(`/documents/review/${id}`)).data;
}

export async function decideOnRequest(id, data) {
  return (await api.post(`/documents/review/${id}/decision`, data)).data.request;
}

// Issued documents
export async function getMyDocuments() {
  return (await api.get("/documents/my-documents")).data.documents;
}

export async function getIssuedDocuments(params) {
  return (await api.get("/documents/issued", { params })).data.documents;
}

export async function revokeIssuedDocument(id, reason) {
  return (await api.post(`/documents/issued/${id}/revoke`, { reason })).data.document;
}

export async function replaceIssuedDocument(id, reason) {
  return (await api.post(`/documents/issued/${id}/replace`, { reason })).data.document;
}

// The PDF needs the login token, so it is fetched and saved from here rather than opened as a link
export async function downloadDocumentPdf(id, filename, admin = false) {
  const response = await api.get(admin ? `/documents/issued/${id}/download` : `/documents/my-documents/${id}/download`, { responseType: "blob" });
  const url = URL.createObjectURL(response.data);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

// Public: the check behind the QR code. No login needed.
export async function verifyDocument(code) {
  return (await api.get(`/verify/${encodeURIComponent(code)}`)).data;
}

export async function getMyDocument(id) {
  return (await api.get(`/documents/my-documents/${id}`)).data.document;
}
