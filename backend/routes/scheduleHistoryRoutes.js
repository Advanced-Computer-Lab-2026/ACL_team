import { Router } from "express";

import {
  listHistory,
  exportHistory,
} from "../controllers/scheduleHistoryController.js";

const router = Router();

// The history changes with every processed or reopened schedule
router.use((req, res, next) => {
  res.set("Cache-Control", "no-store");
  next();
});

// req.user is set by the global authenticate middleware in server.js
function requireCoordinatorOrAdmin(req, res, next) {
  if (!req.user) {
    return res.status(401).json({
      code: "UNAUTHENTICATED",
      message: "You need to be signed in.",
    });
  }

  if (!["coordinator", "administrator"].includes(req.user.role)) {
    return res.status(403).json({
      code: "FORBIDDEN",
      message: "Only the Coordinator or Administrator can view the schedule history.",
    });
  }

  return next();
}

router.use(requireCoordinatorOrAdmin);

router.get("/export", exportHistory); // before "/" is fine, they are different paths
router.get("/", listHistory);

export default router;