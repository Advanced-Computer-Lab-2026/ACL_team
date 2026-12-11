import api from "./api.js";

// Sprint 3 - Peer tutoring

/* Step 1: applying to tutor */

// Eligibility, the courses this student may tutor and their application so far
export async function getMyTutorContext() {
  const response = await api.get("/tutoring/me/tutor");
  return response.data;
}

export async function applyToTutor({ courseCodes, intro, weeklyHours }) {
  const response = await api.post("/tutoring/me/tutor", { courseCodes, intro, weeklyHours });
  return response.data;
}

/* Step 2: the Coordinator's review */

// filters = { status, q }
export async function getTutorApplications(filters = {}) {
  const params = Object.fromEntries(Object.entries(filters).filter(([, value]) => value));
  const response = await api.get("/tutoring/coordinator/applications", { params });
  return response.data.applications;
}

// decision = "approve" | "reject"
export async function decideTutorCourse(profileId, courseCode, { decision, note, maxHours }) {
  const response = await api.post(
    `/tutoring/coordinator/applications/${profileId}/courses/${encodeURIComponent(courseCode)}/decision`,
    { decision, note, maxHours }
  );
  return response.data;
}

export async function setTutorHours(profileId, maxHours) {
  const response = await api.patch(`/tutoring/coordinator/applications/${profileId}/hours`, { maxHours });
  return response.data;
}

/* Step 3: suggestions and browsing tutors */

export async function getMySuggestions() {
  const response = await api.get("/tutoring/me/suggestions");
  return response.data.suggestions;
}

// filters = { course, q }
export async function getTutors(filters = {}) {
  const params = Object.fromEntries(Object.entries(filters).filter(([, value]) => value));
  const response = await api.get("/tutoring/tutors", { params });
  return response.data;
}

/* Step 5: availability, booking and answering requests */

export async function getTutorAvailability(tutorId, course) {
  const response = await api.get(`/tutoring/tutors/${tutorId}/availability`, { params: { course } });
  return response.data;
}

export async function bookSession({ tutorId, courseCode, date, period, topic }) {
  const response = await api.post("/tutoring/sessions", { tutorId, courseCode, date, period, topic });
  return response.data;
}

export async function getMySessions() {
  const response = await api.get("/tutoring/me/sessions");
  return response.data.sessions;
}

// decision = "accept" | "decline"
export async function respondToSession(sessionId, decision, note) {
  const response = await api.post(`/tutoring/sessions/${sessionId}/respond`, { decision, note });
  return response.data;
}

export async function cancelSession(sessionId, note) {
  const response = await api.post(`/tutoring/sessions/${sessionId}/cancel`, { note });
  return response.data;
}

// Messages between the tutor and the learner of one session
export async function getSessionMessages(sessionId) {
  const response = await api.get(`/tutoring/sessions/${sessionId}/messages`);
  return response.data;
}

export async function sendSessionMessage(sessionId, body) {
  const response = await api.post(`/tutoring/sessions/${sessionId}/messages`, { body });
  return response.data.message;
}

// The Coordinator reads the messages (read-only)
export async function getMessageThreads(q) {
  const response = await api.get("/tutoring/coordinator/messages", { params: q ? { q } : {} });
  return response.data.threads;
}

export async function getMessageThread(sessionId) {
  const response = await api.get(`/tutoring/coordinator/messages/${sessionId}`);
  return response.data;
}

/* Steps 6-7: did the session happen, the rating, and the Coordinator's follow-up */

// held = true (it took place) | false (the other student did not come)
export async function confirmSession(sessionId, held) {
  const response = await api.post(`/tutoring/sessions/${sessionId}/confirm`, { held });
  return response.data;
}

export async function rateSession(sessionId, rating, comment) {
  const response = await api.post(`/tutoring/sessions/${sessionId}/rate`, { rating, comment });
  return response.data;
}

export async function getTutoringAttention() {
  const response = await api.get("/tutoring/coordinator/attention");
  return response.data;
}

export async function clearTutorFlag(profileId, note) {
  const response = await api.post(`/tutoring/coordinator/applications/${profileId}/clear-flag`, { note });
  return response.data;
}

/* Step 4: the Advisor assigns tutoring */

export async function getStudentTutoring(studentId) {
  const response = await api.get(`/tutoring/students/${studentId}/assignments`);
  return response.data;
}

export async function assignTutoring(studentId, { courseCode, targetSessions, dueDate, note }) {
  const response = await api.post(`/tutoring/students/${studentId}/assignments`, { courseCode, targetSessions, dueDate, note });
  return response.data;
}

export async function closeAssignment(assignmentId, note) {
  const response = await api.post(`/tutoring/assignments/${assignmentId}/close`, { note });
  return response.data;
}

export async function getMyAssignments() {
  const response = await api.get("/tutoring/me/assignments");
  return response.data.assignments;
}

/* Step 8: the Coordinator's overview and recruiting */

export async function getTutoringOverview() {
  const response = await api.get("/tutoring/coordinator/overview");
  return response.data;
}

export async function getTutorCandidates(course) {
  const response = await api.get("/tutoring/coordinator/candidates", { params: { course } });
  return response.data;
}

export async function inviteTutor(studentId, courseCode, note) {
  const response = await api.post("/tutoring/coordinator/invitations", { studentId, courseCode, note });
  return response.data;
}

// The Advisor's own students for the "Assign tutors" page, those who need tutoring first
export async function getAdvisorTutoringStudents() {
  const response = await api.get("/tutoring/advisor/students");
  return response.data.students;
}
