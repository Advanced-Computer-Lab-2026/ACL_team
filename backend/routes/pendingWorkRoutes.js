import { Router } from "express";

import { showPendingWork } from "../controllers/pendingWorkController.js";
import devCurrentUser from "../middleware/devCurrentUser.js";
import requireRole from "../middleware/requireRole.js";

const router = Router();

// The numbers change with every action, so never cache them
router.use((req, res, next) => {
  res.set("Cache-Control", "no-store");
  next();
});

router.use(devCurrentUser);

// Requirement 122: coordinators only. There is deliberately no write route:
// workflow statuses are derived from completed actions and cannot be overwritten.
router.get("/", requireRole("coordinator"), showPendingWork);

export default router;
