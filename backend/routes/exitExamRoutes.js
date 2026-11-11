import { Router } from "express";

import {
  decideRequest,
  showAllRequests,
  showMyRequests,
  showStudentContext,
  submitRequest,
} from "../controllers/exitExamController.js";
import devCurrentUser from "../middleware/devCurrentUser.js";

// Member 7 - Exit exams (Requirements 108, 109, 115)
const router = Router();

router.use((req, res, next) => {
  res.set("Cache-Control", "no-store");
  next();
});

router.use(devCurrentUser);

function allow(check, message) {
  return (req, res, next) => {
    if (!req.user) {
      return res.status(401).json({ code: "UNAUTHENTICATED", message: "You need to be signed in." });
    }

    if (!check(req.user)) {
      return res.status(403).json({ code: "FORBIDDEN", message });
    }

    return next();
  };
}

const advisorOnly = allow((u) => u.role === "advisor", "Only advisors can request exit exams.");
const coordinatorOnly = allow((u) => u.role === "coordinator", "Only the coordinator can decide exit-exam requests.");
const advisingStudentOnly = allow(
  (u) => u.role === "student" && u.studentType === "advising",
  "Only advising students have exit-exam requests."
);

// Requirement 108
router.get("/advisor/students/:studentId", advisorOnly, showStudentContext);
router.post("/advisor", advisorOnly, submitRequest);

// Requirement 109
router.get("/coordinator", coordinatorOnly, showAllRequests);
router.post("/coordinator/:id/decision", coordinatorOnly, decideRequest);

// Requirement 115
router.get("/my", advisingStudentOnly, showMyRequests);

export default router;
