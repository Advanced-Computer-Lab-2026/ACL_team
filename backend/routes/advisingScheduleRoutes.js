import { Router } from "express";

import { assign, change, processNow, ready, remove, reopen, showCourseGroups, showDraft, showWorkflow } from "../controllers/advisingSlotController.js";
import devCurrentUser from "../middleware/devCurrentUser.js";

const router = Router();

// Seats change with every action, so never cache these
router.use((req, res, next) => {
  res.set("Cache-Control", "no-store");
  next();
});

router.use(devCurrentUser);

// Advisors work on their own advising students; Coordinators on any
router.use((req, res, next) => {
  if (!req.user) {
    return res.status(401).json({ code: "UNAUTHENTICATED", message: "You need to be signed in." });
  }

  if (!["advisor", "coordinator"].includes(req.user.role)) {
    return res.status(403).json({ code: "FORBIDDEN", message: "Only advisors and coordinators can build an advising schedule." });
  }

  return next();
});

const base = "/students/:studentId";

// The chosen courses and which groups are assigned
router.get(base, showDraft);

// Requirement 75: the groups one chosen course offers, with remaining seats
router.get(`${base}/courses/:courseId/slots`, showCourseGroups);

// Requirement 76: assign a group
router.post(`${base}/courses/:courseId/slots`, assign);

// Requirement 77: change the assigned group of one component
router.patch(`${base}/courses/:courseId/slots/:type`, change);

// Requirement 78: remove the assigned group of one component
router.delete(`${base}/courses/:courseId/slots/:type`, remove);

// What the schedule's steps allow right now, the issues in the way, and the history
router.get(`${base}/workflow`, showWorkflow);

// Requirement 80: mark a completed and valid schedule Ready for Student Review
router.post(`${base}/ready`, ready);

// Requirement 81: process a valid schedule
router.post(`${base}/process`, processNow);

// Requirement 82: reopen a processed schedule, with a reason
router.post(`${base}/reopen`, reopen);

export default router;
