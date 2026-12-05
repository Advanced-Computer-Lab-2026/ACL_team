import api from "./api.js";

// Course projects and team formation, step 1 (Coordinator writes; Administrator reads)

export async function getProjects(params = {}) {
  const response = await api.get("/course-projects", { params });
  return response.data.projects;
}

// What a student sees: the projects of the courses in their schedule
export async function getMyProjects() {
  const response = await api.get("/course-projects/my");
  return response.data.projects;
}

export async function getProjectCourses() {
  const response = await api.get("/course-projects/courses");
  return response.data.courses;
}

export async function getProjectAudit(params = {}) {
  const response = await api.get("/course-projects/audit", { params });
  return response.data.entries;
}

export async function createProject(data) {
  const response = await api.post("/course-projects", data);
  return response.data.project;
}

export async function updateProject(projectId, data) {
  const response = await api.patch(`/course-projects/${projectId}`, data);
  return response.data.project;
}

export async function openProject(projectId, data = {}) {
  const response = await api.post(`/course-projects/${projectId}/open`, data);
  return response.data.project;
}

export async function closeProject(projectId) {
  const response = await api.post(`/course-projects/${projectId}/close`);
  return response.data.project;
}
