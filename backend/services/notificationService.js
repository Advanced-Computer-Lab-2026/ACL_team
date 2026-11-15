import Notification from "../models/Notification.js";
import User from "../models/User.js";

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

export async function notifyOnce(recipientId, dedupeKey, { title, message, type, link }) {
  try {
    return await Notification.create({
      recipient: recipientId,
      dedupeKey,
      title,
      message,
      type,
      link,
    });
  } catch (err) {
    if (err?.code === 11000) return null;
    console.error("Failed to create one-time notification:", err.message);
    return null;
  }
}

// Restrict student workflow notifications to the intended student population.
export async function notifyStudent(recipientId, studentType, notification) {
  try {
    const student = await User.findOne({
      _id: recipientId,
      role: "student",
      studentType,
      active: true,
    }).select("_id");

    if (!student) return null;

    return await notifyUser(student._id, notification);
  } catch (err) {
    console.error("Failed to notify student:", err.message);
    return null;
  }
}

export async function notifyUser(recipient, notification) {
  return createNotification({ ...notification, recipient });
}

/**
 * Backward-compatible helper used by older controllers.
 * Accepts a recipient list plus the shared notification payload.
 */
export async function notifyMany(recipients, { title, message, type, link } = {}) {
  return createNotifications({
    recipients,
    title,
    message,
    type,
    link,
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

// Same notification to every active user in a role.
export async function notifyRole(role, { title, message, type, link }) {
  try {
    const users = await User.find({ role, active: true }).select("_id");
    return await notifyMany(
      users.map((user) => user._id),
      { title, message, type, link }
    );
  } catch (err) {
    console.error("Failed to notify role:", err.message);
    return [];
  }
}
