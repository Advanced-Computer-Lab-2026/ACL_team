import api from "./api.js";

const base = (studentId) => `/advising-schedules/students/${studentId}`;

// The student's chosen courses and which lecture, tutorial and lab groups are assigned
export async function getDraft(studentId) {
  const response = await api.get(base(studentId));

  return response.data;
}

// Requirement 75: one chosen course's groups with capacity and remaining seats
export async function getCourseGroups(studentId, courseId) {
  const response = await api.get(`${base(studentId)}/courses/${courseId}/slots`);

  return response.data;
}

// Requirement 76: assign a group
export async function assignGroup(studentId, courseId, type, groupNumber) {
  const response = await api.post(`${base(studentId)}/courses/${courseId}/slots`, { type, groupNumber });

  return response.data;
}

// Requirement 77: change the assigned group of one component
export async function changeGroup(studentId, courseId, type, groupNumber) {
  const response = await api.patch(`${base(studentId)}/courses/${courseId}/slots/${type}`, { groupNumber });

  return response.data;
}

// Requirement 78: remove the assigned group of one component
export async function removeGroup(studentId, courseId, type) {
  const response = await api.delete(`${base(studentId)}/courses/${courseId}/slots/${type}`);

  return response.data;
}
