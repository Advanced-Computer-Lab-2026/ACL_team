import User from "../models/User.js";
import { createNotifications } from "./notificationService.js";
export {
  createNotification,
  notifyUser,
  notifyMany,
  createNotifications,
} from "./notificationService.js";

export async function notifyActiveCoordinators({ title, message, type, link } = {}) {
  const coordinators = await User.find({ role: "coordinator", active: true })
    .select("_id")
    .lean();

  if (!coordinators.length) return [];

  return createNotifications({
    recipients: coordinators.map((user) => user._id),
    title,
    message,
    type,
    link,
  });
}

export async function safelyNotify(action) {
  try {
    return await action();
  } catch (error) {
    console.error("Notification failed:", error);
    return null;
  }
}
