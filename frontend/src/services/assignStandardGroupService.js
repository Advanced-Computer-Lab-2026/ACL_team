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

export async function getStandardGroup(studentId) {
  try {
    const response = await api.get(`/schedules/students/${studentId}/standard-group`);
    return response.data;
  } catch (error) {
    throw toAssignError(error, "The standard schedule group could not be loaded.");
  }
}

export async function assignStandardGroup(studentId, templateId) {
  try {
    const response = await api.put(`/schedules/students/${studentId}/standard-group`, {
      templateId,
    });
    return response.data;
  } catch (error) {
    throw toAssignError(error, "The standard schedule group could not be assigned.");
  }
}
