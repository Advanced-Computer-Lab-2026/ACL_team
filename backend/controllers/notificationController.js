// backend/controllers/notificationController.js
import mongoose from "mongoose";
import Notification from "../models/Notification.js";

// Works whichever way your auth middleware attaches the logged-in user
function getUserId(req) {
  return req.user?._id || req.user?.id || req.userId;
}

// GET /api/me/notifications?page=1&limit=20&unreadOnly=true
export async function getMyNotifications(req, res) {
  try {
    const userId = getUserId(req);
    if (!userId) return res.status(401).json({ message: "Not authenticated" });

    const page = Math.max(parseInt(req.query.page) || 1, 1);
    const limit = Math.min(Math.max(parseInt(req.query.limit) || 20, 1), 50);
    const filter = { recipient: userId }; // only MY notifications
    if (req.query.unreadOnly === "true") filter.read = false;

    const [notifications, total, unreadCount] = await Promise.all([
      Notification.find(filter)
        .sort({ createdAt: -1 })
        .skip((page - 1) * limit)
        .limit(limit),
      Notification.countDocuments(filter),
      Notification.countDocuments({ recipient: userId, read: false }),
    ]);

    res.json({
      notifications,
      unreadCount,
      page,
      totalPages: Math.ceil(total / limit),
      total,
    });
  } catch (err) {
    res.status(500).json({ message: "Could not load notifications" });
  }
}

// GET /api/me/notifications/unread-count
export async function getUnreadCount(req, res) {
  try {
    const userId = getUserId(req);
    if (!userId) return res.status(401).json({ message: "Not authenticated" });

    const unreadCount = await Notification.countDocuments({
      recipient: userId,
      read: false,
    });
    res.json({ unreadCount });
  } catch (err) {
    res.status(500).json({ message: "Could not load unread count" });
  }
}

// PATCH /api/me/notifications/:id/read
export async function markAsRead(req, res) {
  try {
    const userId = getUserId(req);
    if (!userId) return res.status(401).json({ message: "Not authenticated" });

    const { id } = req.params;
    if (!mongoose.isValidObjectId(id)) {
      return res.status(400).json({ message: "Invalid notification id" });
    }

    // Filtering by recipient stops a user touching someone else's notification
    const notification = await Notification.findOne({
      _id: id,
      recipient: userId,
    });
    if (!notification) {
      return res.status(404).json({ message: "Notification not found" });
    }

    if (!notification.read) {
      notification.read = true;
      notification.readAt = new Date();
      await notification.save();
    }
    res.json(notification);
  } catch (err) {
    res.status(500).json({ message: "Could not mark notification as read" });
  }
}

// PATCH /api/me/notifications/read-all
export async function markAllAsRead(req, res) {
  try {
    const userId = getUserId(req);
    if (!userId) return res.status(401).json({ message: "Not authenticated" });

    const result = await Notification.updateMany(
      { recipient: userId, read: false },
      { $set: { read: true, readAt: new Date() } }
    );
    res.json({ updated: result.modifiedCount });
  } catch (err) {
    res.status(500).json({ message: "Could not mark notifications as read" });
  }
}