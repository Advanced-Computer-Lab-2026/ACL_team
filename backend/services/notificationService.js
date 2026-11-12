// services/notificationService.js
// Other features (advisor assignment, schedule processed, etc.) call these helpers.
import Notification from "../models/Notification.js";
import User from "../models/User.js";
// Create one notification. Never throws, so a notification failure can't break
// the main action (e.g. assigning an advisor must still succeed).
export async function notifyUser(recipientId, { title, message, type, link }) {
  try {
    return await Notification.create({
      recipient: recipientId,
      title,
      message,
      type,
      link,
    });
  } catch (err) {
    console.error("Failed to create notification:", err.message);
    return null;
  }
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

// Same notification to several users (e.g. all coordinators)
export async function notifyMany(recipientIds, { title, message, type, link }) {
  try {
    const docs = recipientIds.map((recipient) => ({
      recipient,
      title,
      message,
      type,
      link,
    }));
    return await Notification.insertMany(docs);
  } catch (err) {
    console.error("Failed to create notifications:", err.message);
    return [];
  }
}
export async function notifyRole(role, { title, message, type, link }) {
  try {
    const users = await User.find({ role, active: true }).select("_id");
    return await notifyMany(
      users.map((u) => u._id),
      { title, message, type, link }
    );
  } catch (err) {
    console.error("Failed to notify role:", err.message);
    return [];
  }
}