import api from "./api.js";

const base = (studentId) => `/advising-schedules/students/${studentId}`;

// The term the page was opened for (a Spring draft, say). Empty means the term in progress.
let activeTerm = "";

export function setScheduleTerm(termId) {
  activeTerm = termId || "";
}

const withTerm = (url) => (activeTerm ? `${url}${url.includes("?") ? "&" : "?"}termId=${activeTerm}` : url);

// The student's chosen courses and which lecture, tutorial and lab groups are assigned
export async function getDraft(studentId) {
  const response = await api.get(withTerm(base(studentId)));

  return response.data;
}

// Requirement 75: one chosen course's groups with capacity and remaining seats
export async function getCourseGroups(studentId, courseId) {
  const response = await api.get(withTerm(`${base(studentId)}/courses/${courseId}/slots`));

  return response.data;
}

// Requirement 76: assign a group
export async function assignGroup(studentId, courseId, type, groupNumber, lectureGroup) {
  const response = await api.post(withTerm(`${base(studentId)}/courses/${courseId}/slots`), { type, groupNumber, lectureGroup });

  return response.data;
}

// Requirement 77: change the assigned group of one component
export async function changeGroup(studentId, courseId, type, groupNumber, lectureGroup) {
  const response = await api.patch(withTerm(`${base(studentId)}/courses/${courseId}/slots/${type}`), { groupNumber, lectureGroup });

  return response.data;
}

// Requirement 78: remove the assigned group of one component
export async function removeGroup(studentId, courseId, type) {
  const response = await api.delete(withTerm(`${base(studentId)}/courses/${courseId}/slots/${type}`));

  return response.data;
}

// What the schedule's steps allow right now, the issues in the way, and the history
export async function getWorkflow(studentId) {
  const response = await api.get(withTerm(`${base(studentId)}/workflow`));

  return response.data;
}

// Requirement 80: mark a completed and valid schedule Ready for Student Review
export async function markReady(studentId) {
  const response = await api.post(withTerm(`${base(studentId)}/ready`));

  return response.data;
}

// Requirement 81: process a valid schedule
export async function processSchedule(studentId) {
  const response = await api.post(withTerm(`${base(studentId)}/process`));

  return response.data;
}

// Requirement 82: reopen a processed schedule, with a reason
export async function reopenSchedule(studentId, reason) {
  const response = await api.post(withTerm(`${base(studentId)}/reopen`), { reason });

  return response.data;
}
