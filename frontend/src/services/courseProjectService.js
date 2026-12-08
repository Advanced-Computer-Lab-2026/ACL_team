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

/* ----------------------------------------------------------------- students forming groups (step 2) */

export async function getWorkspace(projectId) {
  const response = await api.get(`/course-projects/${projectId}/mine`);
  return response.data;
}

export async function getClassmates(projectId, q = "") {
  const response = await api.get(`/course-projects/${projectId}/classmates`, { params: { q } });
  return response.data.students;
}

export async function createGroup(projectId, name) {
  const response = await api.post(`/course-projects/${projectId}/groups`, { name });
  return response.data;
}

export async function inviteStudent(groupId, studentUserId) {
  const response = await api.post(`/course-projects/groups/${groupId}/invitations`, { studentUserId });
  return response.data;
}

export async function leaveGroup(groupId) {
  const response = await api.post(`/course-projects/groups/${groupId}/leave`);
  return response.data;
}

export async function answerInvitation(invitationId, action) {
  const response = await api.post(`/course-projects/invitations/${invitationId}/${action}`);
  return response.data;
}

/* ----------------------------------------------------------------- the Group Finder (step 3) */

export async function getFinder(project = "") {
  const response = await api.get("/course-projects/finder", { params: project ? { project } : {} });
  return response.data;
}

export async function proposeMerge(groupId) {
  const response = await api.post(`/course-projects/groups/${groupId}/merge-proposals`);
  return response.data;
}

export async function answerMerge(proposalId, action) {
  const response = await api.post(`/course-projects/merge-proposals/${proposalId}/${action}`);
  return response.data;
}

export async function requestToJoin(groupId, message = "") {
  const response = await api.post(`/course-projects/groups/${groupId}/join`, { message });
  return response.data;
}

export async function withdrawRequest(requestId) {
  const response = await api.post(`/course-projects/requests/${requestId}/withdraw`);
  return response.data;
}

export async function decideRequest(requestId, action, reason = "") {
  const response = await api.post(`/course-projects/requests/${requestId}/${action}`, { reason });
  return response.data;
}

export async function withdrawMerge(proposalId) {
  const response = await api.post(`/course-projects/merge-proposals/${proposalId}/withdraw`);
  return response.data;
}
