import api from "./api.js";

// Get all schedule templates
export async function getScheduleTemplates(filters = {}) {
  const response = await api.get("/schedule-templates", {
    params: filters,
  });

  return response.data;
}

// Create a standard schedule template
export async function createScheduleTemplate(data) {
  const response = await api.post("/schedule-templates", data);

  return response.data;
}

// Update a standard schedule template
export async function updateScheduleTemplate(data) {
  const response = await api.patch("/schedule-templates", data);

  return response.data;
}

// Which courses of a major and semester still need a published offering or slots
export async function getTemplateReadiness({ term, major, semester, slots = [] }) {
  const response = await api.get("/schedule-templates/readiness", {
    params: { term, major, semester, slots: slots.join(",") },
  });

  return response.data;
}

// Delete a standard schedule template (blocked while students are assigned to it)
export async function deleteScheduleTemplate(id) {
  const response = await api.delete(`/schedule-templates/${id}`);

  return response.data;
}