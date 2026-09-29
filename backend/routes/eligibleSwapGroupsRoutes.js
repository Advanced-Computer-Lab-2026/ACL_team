import { Router } from "express";

import devCurrentUser from "../middleware/devCurrentUser.js";
import { getMyEligibleSwapGroups } from "../controllers/eligibleSwapGroupsController.js";

const router = Router();

router.use((req, res, next) => {
  res.set("Cache-Control", "no-store");
  next();
});

function requireNormalStudent(req, res, next) {
  if (!req.user) {
    return res.status(401).json({
      code: "UNAUTHENTICATED",
      message: "You need to be signed in to view eligible swap groups.",
    });
  }

  if (req.user.role !== "student" || req.user.studentType !== "normal") {
    return res.status(403).json({
      code: "FORBIDDEN",
      message: "Only normal students can view eligible swap groups.",
    });
  }

  return next();
}

router.use(devCurrentUser);
router.get("/", requireNormalStudent, getMyEligibleSwapGroups);

export default router;
