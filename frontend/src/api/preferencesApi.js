// ONLY file that talks to the backend for preferences.
// The 3 things marked ASSUMED are the only places to change if your routes differ.
const BASE = "/api/scheduling-preferences";

function headers() {
  return { "Content-Type": "application/json" }; // add your dev-user header here (copy from Wallet.jsx)
}

async function request(url, options = {}) {
  const res = await fetch(url, { ...options, headers: headers() });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error?.message || data.message || `Request failed (${res.status}) ${url}`);
  return data;
}

// Current term (any signed-in user): { _id, academicYear, season, advisingDeadline, advisingDeadlinePassed }
export async function getCurrentTerm() {
  const data = await request("/api/current-term");
  return data.term;
}
export async function getCurrentTermId() {
  return (await getCurrentTerm())._id;
}

// ASSUMED: tolerate either { preferences, deadline, locked } or the preference document itself
function normalize(data) {
  const preferences = data.preferences !== undefined ? data.preferences : data;
  const empty = !preferences || !preferences._id;
  return {
    preferences: empty ? null : preferences,
    deadline: data.deadline || null,
    locked: Boolean(data.locked),
    student: data.student || null,
  };
}

// Real route paths (from schedulingPreferenceRoutes.js)
export const getMyPreferences = async (termId) =>
  normalize(await request(`${BASE}/me/${termId}`));

export const saveMyPreferences = async (termId, body) =>
  request(`${BASE}/me/${termId}`, { method: "PUT", body: JSON.stringify(body) });

export const getStudentPreferences = async (termId, studentId) =>
  normalize(await request(`${BASE}/students/${studentId}/${termId}`));