const API_BASE_URL = "http://localhost:5000/api/student-management";

async function handleResponse(response) {
  const data = await response.json().catch(() => ({}));

  if (!response.ok) {
    const message =
      data?.error?.message ||
      data?.message ||
      "Something went wrong.";

    throw new Error(message);
  }

  return data;
}

export async function getStudents(filters = {}) {
  const params = new URLSearchParams();

  Object.entries(filters).forEach(([key, value]) => {
    if (value !== undefined && value !== null && value !== "") {
      params.append(key, value);
    }
  });

  const queryString = params.toString();

  const response = await fetch(
    `${API_BASE_URL}/students${queryString ? `?${queryString}` : ""}`
  );

  return handleResponse(response);
}

export async function getStudentDetails(studentId) {
  const response = await fetch(
    `${API_BASE_URL}/students/${encodeURIComponent(studentId)}`
  );

  return handleResponse(response);
}

export async function updateAccountStatus(userId, active) {
  const response = await fetch(
    `${API_BASE_URL}/users/${encodeURIComponent(userId)}/account-status`,
    {
      method: "PATCH",
      headers: {
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        active,
      }),
    }
  );

  return handleResponse(response);
}