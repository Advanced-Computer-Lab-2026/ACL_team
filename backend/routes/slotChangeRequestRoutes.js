import { Router } from "express";

import {
  showMyRequests,
  showOptions,
  staffDetail,
  staffFilters,
  staffList,
  submitRequest,
  withdrawRequest,
  resolveRequest,
} from "../controllers/slotChangeRequestController.js";
import devCurrentUser from "../middleware/devCurrentUser.js";

const router = Router();

router.use((req, res, next) => {
  res.set("Cache-Control", "no-store");
  next();
});

router.use(devCurrentUser);

function requireAdvisingStudent(req, res, next) {
  if (!req.user) {
    return res.status(401).json({ code: "UNAUTHENTICATED", message: "You need to be signed in." });
  }

  if (req.user.role !== "student" || req.user.studentType !== "advising") {
    return res.status(403).json({ code: "FORBIDDEN", message: "Only advising students can request a slot change." });
  }

  return next();
}

function requireAdvisorOrCoordinator(req, res, next) {
  if (!req.user) {
    return res.status(401).json({ code: "UNAUTHENTICATED", message: "You need to be signed in." });
  }

  if (!["advisor", "coordinator"].includes(req.user.role)) {
    return res.status(403).json({ code: "FORBIDDEN", message: "Only advisors and coordinators can review slot-change requests." });
  }

  return next();
}

// Requirements 43-46: an Advisor sees their own students' requests, a Coordinator sees all.
// These must stay above "/:id/withdraw" so "staff" is never read as a request id.
router.get("/staff", requireAdvisorOrCoordinator, staffList);
router.get("/staff/filters", requireAdvisorOrCoordinator, staffFilters);
router.get("/staff/:id", requireAdvisorOrCoordinator, staffDetail);

// The student's own page: is it open, and which slots can be changed
router.get("/options", requireAdvisingStudent, showOptions);

// Requirement 40: request a change to one assigned slot
router.post("/", requireAdvisingStudent, submitRequest);

// Requirement 41: my requests, their statuses and the responses
router.get("/mine", requireAdvisingStudent, showMyRequests);

// Requirement 42: withdraw one of my pending requests
router.post("/:id/withdraw", requireAdvisingStudent, withdrawRequest);

// Requirement: resolve a slot-change request (Approve or Reject)
router.post("/:id/resolve", requireAdvisorOrCoordinator, resolveRequest);

export default router;
