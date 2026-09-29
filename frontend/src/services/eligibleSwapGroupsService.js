import api from "./api.js";

function toSwapGroupsError(error) {
  const data = error.response?.data;

  if (data?.code) {
    return { code: data.code, message: data.message };
  }

  if (error.response) {
    return {
      code: "SERVER_ERROR",
      message: "Eligible swap groups could not be loaded.",
    };
  }

  return {
    code: "NETWORK_ERROR",
    message: "The server could not be reached. Check your connection and try again.",
  };
}

export async function getEligibleSwapGroups() {
  try {
    const response = await api.get("/me/eligible-swap-groups");
    return response.data;
  } catch (error) {
    throw toSwapGroupsError(error);
  }
}
