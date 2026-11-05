import { Router } from "express";

import {
  completeRequest,
  showCompletableRequests,
  showMyRequests,
  showOverview,
  submitSwapRequest,
  withdrawRequest,
} from "../controllers/swapRequestController.js";
import devCurrentUser from "../middleware/devCurrentUser.js";

// Member 7 - Requirements 35-39: whole-schedule swaps (normal students only)
const router = Router();

router.use((req, res, next) => {
  res.set("Cache-Control", "no-store");
  next();
});

router.use(devCurrentUser);

function requireNormalStudent(req, res, next) {
  if (!req.user) {
    return res.status(401).json({ code: "UNAUTHENTICATED", message: "You need to be signed in." });
  }

  if (req.user.role !== "student" || req.user.studentType !== "normal") {
    return res.status(403).json({ code: "FORBIDDEN", message: "Only normal students can use whole-schedule swaps." });
  }

  return next();
}

router.use(requireNormalStudent);

// Current group and schedule, eligible destination groups and my open request
router.get("/overview", showOverview);

// Requirement 35: submit a swap request with one or more desired groups
router.post("/", submitSwapRequest);

// Requirement 36: open requests I am eligible to complete
router.get("/open", showCompletableRequests);

// Requirement 38: my submitted or completed requests
router.get("/mine", showMyRequests);

// Requirement 37: complete an eligible open request
router.post("/:id/complete", completeRequest);

// Requirement 39: withdraw my own open request
router.post("/:id/withdraw", withdrawRequest);

export default router;
