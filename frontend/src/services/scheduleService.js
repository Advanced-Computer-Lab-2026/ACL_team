import api from "./api.js";

// Normalises axios errors into { code, message } from the schedule API
function toScheduleError(error) {
  const data = error.response?.data;

  if (data?.code) {
    return { code: data.code, message: data.message };
  }

  if (error.response) {
    return {
      code: "SERVER_ERROR",
      message: "The server could not load the schedule.",
    };
  }

  return {
    code: "NETWORK_ERROR",
    message: "The server could not be reached. Check your connection and try again.",
  };
}

async function request(path) {
  try {
    const response = await api.get(path);
    return response.data;
  } catch (error) {
    throw toScheduleError(error);
  }
}

export function getMySchedule() {
  return request("/schedules/me");
}

export function getStudentSchedule(studentId) {
  return request(`/schedules/students/${encodeURIComponent(studentId)}`);
}
