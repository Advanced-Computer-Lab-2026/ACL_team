import api from "./api";

/**
 * Get the current user's notifications.
 *
 * @param {Object} params
 * @param {number} params.page
 * @param {number} params.limit
 * @param {boolean} params.unreadOnly
 */
export async function getNotifications({
  page = 1,
  limit = 20,
  unreadOnly = false,
} = {}) {
  const response = await api.get("/notifications", {
    params: {
      page,
      limit,
      unreadOnly,
    },
  });

  return response.data;
}

/**
 * Get the current user's unread notification count.
 */
export async function getUnreadCount() {
  const response = await api.get("/notifications/unread-count");

  return response.data;
}

/**
 * Mark one notification as read.
 */
export async function markNotificationAsRead(id) {
  const response = await api.patch(`/notifications/${id}/read`);

  return response.data;
}

/**
 * Mark all of the current user's notifications as read.
 */
export async function markAllNotificationsAsRead() {
  const response = await api.patch("/notifications/read-all");

  return response.data;
}