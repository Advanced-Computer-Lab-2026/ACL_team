import api from "./api.js";

function toAssignError(error, fallback) {
  const data = error.response?.data;

  if (data?.code) {
    return { code: data.code, message: data.message };
  }

  if (error.response) {
    return { code: "SERVER_ERROR", message: fallback };
  }

  return {
    code: "NETWORK_ERROR",
    message: "The server could not be reached. Check your connection and try again.",
  };
}

// `termId` (optional) picks the term; without it the next upcoming term is used
export async function getStandardGroup(studentId, termId) {
  try {
    const response = await api.get(`/schedules/students/${studentId}/standard-group`, {
      params: termId ? { term: termId } : {},
    });
    return response.data;
  } catch (error) {
    throw toAssignError(error, "The standard schedule group could not be loaded.");
  }
}

// After the term starts: randomly place every student who still has no schedule
export async function autoAssignUnscheduled(termId) {
  try {
    const response = await api.post("/schedules/auto-assign", termId ? { termId } : {});
    return response.data;
  } catch (error) {
    throw toAssignError(error, "Students could not be assigned automatically.");
  }
}

export async function assignStandardGroup(studentId, templateId, termId) {
  try {
    const response = await api.put(`/schedules/students/${studentId}/standard-group`, {
      templateId,
      ...(termId ? { termId } : {}),
    });
    return response.data;
  } catch (error) {
    throw toAssignError(error, "The standard schedule group could not be assigned.");
  }
}
