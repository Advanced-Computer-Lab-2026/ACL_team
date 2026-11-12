
import Notification from "../models/Notification.js";

/**
 * Creates an in-app notification.
 *
 * recipient can be either a user ID or a User document.
 */
export async function createNotification({
  recipient,
  title,
  message,
  type,
  link,
}) {
  const recipientId = recipient?._id || recipient;

  if (!recipientId || !title || !message || !type) {
    throw new Error("Missing required notification information.");
  }

  return Notification.create({
    recipient: recipientId,
    title,
    message,
    type,
    ...(link ? { link } : {}),
  });
}

/**
 * Sends the same notification to multiple users.
 */
export async function createNotifications({
  recipients,
  title,
  message,
  type,
  link,
}) {
  const uniqueRecipients = [
    ...new Set(
      (recipients || [])
        .map((user) => String(user?._id || user))
        .filter(Boolean)
    ),
  ];

  if (!uniqueRecipients.length) return [];

  return Notification.insertMany(
    uniqueRecipients.map((recipient) => ({
      recipient,
      title,
      message,
      type,
      ...(link ? { link } : {}),
    }))
  );
}
