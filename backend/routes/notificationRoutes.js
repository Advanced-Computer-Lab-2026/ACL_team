// backend/routes/notificationRoutes.js
import { Router } from "express";

import devCurrentUser from "../middleware/devCurrentUser.js";
import {
  getMyNotifications,
  getUnreadCount,
  markAsRead,
  markAllAsRead,
} from "../controllers/notificationController.js";

const router = Router();

// Notifications change often, so never let the browser cache them
router.use((req, res, next) => {
  res.set("Cache-Control", "no-store");
  next();
});

// Same temporary auth the wallet route uses. When real login (Req 1) is
// merged, swap this one line for the real auth middleware.
router.use(devCurrentUser);

// Every logged-in role (student, advisor, coordinator, admin) may use these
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
router.patch("/read-all", requireSignedIn, markAllAsRead); // before "/:id/read"
router.patch("/:id/read", requireSignedIn, markAsRead);

export default router;