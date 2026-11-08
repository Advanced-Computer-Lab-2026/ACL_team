// backend/routes/notificationRoutes.js
import { Router } from "express";
import {
  getMyNotifications,
  getUnreadCount,
  markAsRead,
  markAllAsRead,
} from "../controllers/notificationController.js";

const router = Router();

router.use((req, res, next) => {
  res.set("Cache-Control", "no-store");
  next();
});

// req.user is already set by the global authenticate middleware in server.js
function requireSignedIn(req, res, next) {
  if (!req.user) {
    return res.status(401).json({
      code: "UNAUTHENTICATED",
      message: "You need to be signed in to view your notifications.",
    });
  }
  return next();
}

router.get("/", requireSignedIn, getMyNotifications);
router.get("/unread-count", requireSignedIn, getUnreadCount);
router.patch("/read-all", requireSignedIn, markAllAsRead);
router.patch("/:id/read", requireSignedIn, markAsRead);

export default router;