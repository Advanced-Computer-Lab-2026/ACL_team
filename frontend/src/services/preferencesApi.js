// Talks to the backend for scheduling preferences (Req 57 / 58).
// Uses the shared axios client, which sends the login token automatically.
import api from "./api.js";

async function call(config) {
  try {
    const res = await api(config);
    return res.data;
  } catch (err) {
    const data = err.response?.data;
    throw new Error(
      data?.error?.message || data?.message || err.message || "Something went wrong. Try again."
    );
  }
}

// Current term: { _id, academicYear, season, advisingDeadline, advisingDeadlinePassed }
export async function getCurrentTerm() {
  const data = await call({ url: "/current-term", method: "get" });
  return data.term;
}
export async function getCurrentTermId() {
  return (await getCurrentTerm())._id;
}

// Accepts either { preferences, deadline, locked } or the preference document itself
export function normalize(data) {
  const preferences = data.preferences !== undefined ? data.preferences : data;
  const empty = !preferences || !preferences._id;
  return {
    preferences: empty ? null : preferences,
    deadline: data.deadline || null,
    locked: Boolean(data.locked),
    student: data.student || null,
  };
}

export const getMyPreferences = async (termId) =>
  normalize(await call({ url: `/scheduling-preferences/me/${termId}`, method: "get" }));

export const saveMyPreferences = (termId, body) =>
  call({ url: `/scheduling-preferences/me/${termId}`, method: "put", data: body });

export const getStudentPreferences = async (termId, studentId) =>
  normalize(await call({ url: `/scheduling-preferences/students/${studentId}/${termId}`, method: "get" }));

// Advisor / coordinator: list of students with a "submitted" flag for the term
export async function getPreferencesOverview(termId) {
  const data = await call({ url: `/scheduling-preferences/overview/${termId}`, method: "get" });
  return data.students;
}