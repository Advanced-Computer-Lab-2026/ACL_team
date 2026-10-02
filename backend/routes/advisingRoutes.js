import express from "express";

import devCurrentUser from "../middleware/devCurrentUser.js";

import {
  addAdvisor,
  removeAdvisor,
  assignAdvisor,
  getCurrentAdvisor,
  getAdvisors,
  getAdvisingStudents,
  getAdvisorStudents,
  getAcademicHistory,
  getTranscript,
} from "../controllers/advisingController.js";

const router = express.Router();

router.use(devCurrentUser);

function requireCoordinator(req, res, next) {
  if (!req.user) {
    return res.status(401).json({
      error: { code: "UNAUTHENTICATED", message: "You need to be signed in." },
    });
  }
  if (req.user.role !== "coordinator") {
    return res.status(403).json({
      error: { code: "COORDINATOR_ONLY", message: "Only a coordinator can perform this action." },
    });
  }
  next();
}

function requireAdvisingStudent(req, res, next) {
  if (!req.user) {
    return res.status(401).json({
      error: { code: "UNAUTHENTICATED", message: "You need to be signed in." },
    });
  }
  if (req.user.role !== "student" || req.user.studentType !== "advising") {
    return res.status(403).json({
      error: { code: "ADVISING_STUDENT_ONLY", message: "Only an advising student can access this resource." },
    });
  }
  next();
}

function requireAdvisorOnly(req, res, next) {
  if (!req.user) {
    return res.status(401).json({
      error: { code: "UNAUTHENTICATED", message: "You need to be signed in." },
    });
  }
  if (req.user.role !== "advisor") {
    return res.status(403).json({
      error: { code: "ADVISOR_ONLY", message: "Only an advisor can perform this action." },
    });
  }
  next();
}

function requireAdvisorOrCoordinator(req, res, next) {
  if (!req.user) {
    return res.status(401).json({
      error: { code: "UNAUTHENTICATED", message: "You need to be signed in." },
    });
  }
  if (req.user.role !== "advisor" && req.user.role !== "coordinator") {
    return res.status(403).json({
      error: { code: "FORBIDDEN", message: "Only advisors and coordinators can access this resource." },
    });
  }
  next();
}

router.post("/advisors", requireCoordinator, addAdvisor);
router.delete("/advisors", requireCoordinator, removeAdvisor);
router.post("/students/:studentId/advisor", requireCoordinator, assignAdvisor);
router.get("/advisors", requireCoordinator, getAdvisors);
router.get("/students", requireCoordinator, getAdvisingStudents);
router.get("/my-advisor", requireAdvisingStudent, getCurrentAdvisor);

// Req 50-53: Advisor ONLY
router.get("/advisor/students", requireAdvisorOnly, getAdvisorStudents);

// Req 54-56: Advisor/Coordinator/Advising Student
router.get("/students/:studentId/history", requireAdvisorOrCoordinator, getAcademicHistory);
router.get("/students/:studentId/transcript/:year", requireAdvisorOrCoordinator, getTranscript);

export default router;
