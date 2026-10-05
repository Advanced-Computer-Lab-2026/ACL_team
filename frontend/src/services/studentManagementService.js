import api from "./api.js";

export async function getStudents(filters = {}) {
  const params = {};

  Object.entries(filters).forEach(([key, value]) => {
    if (
      value !== undefined &&
      value !== null &&
      value !== ""
    ) {
      params[key] = value;
    }
  });

  const response = await api.get(
    "/student-management/students",
    { params }
  );

  return response.data;
}

export async function getStudentDetails(studentId) {
  const response = await api.get(
    `/student-management/students/${encodeURIComponent(studentId)}`
  );

  return response.data;
}

export async function updateAccountStatus(userId, active) {
  const response = await api.patch(
    `/student-management/users/${encodeURIComponent(userId)}/account-status`,
    {
      active,
    }
  );

  return response.data;
}