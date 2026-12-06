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
  return (await api.post("/documents/requests", data)).data.request;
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
