import { Router } from "express";

import {
  createPlan,
  decidePlan,
  deletePlan,
  showEditorContext,
  showFilterOptions,
  showMyAcceptedPlan,
  showMyPlans,
  showPlanForStaff,
  showSubmittedPlans,
  submitPlan,
  updatePlan,
} from "../controllers/graduationPlanController.js";
import devCurrentUser from "../middleware/devCurrentUser.js";

// Member 7 - Graduation plans (Requirements 103-107, 110-114)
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

const advisorOnly = allow((u) => u.role === "advisor", "Only advisors can manage graduation plans.");
const coordinatorOnly = allow((u) => u.role === "coordinator", "Only the coordinator can review graduation plans.");
const advisorOrCoordinator = allow(
  (u) => u.role === "advisor" || u.role === "coordinator",
  "Only advisors and coordinators can view graduation plans."
);
const advisingStudentOnly = allow(
  (u) => u.role === "student" && u.studentType === "advising",
  "Only advising students have graduation plans."
);

// Advisor: Requirements 103-107 and 110
router.get("/advisor/mine", advisorOnly, showMyPlans);
router.get("/advisor/students/:studentId", advisorOnly, showEditorContext);
router.post("/advisor", advisorOnly, createPlan);
router.put("/advisor/:id", advisorOnly, updatePlan);
router.delete("/advisor/:id", advisorOnly, deletePlan);
router.post("/advisor/:id/submit", advisorOnly, submitPlan);

// Coordinator: Requirements 110-113
router.get("/coordinator", coordinatorOnly, showSubmittedPlans);
router.get("/coordinator/filters", coordinatorOnly, showFilterOptions);
router.post("/coordinator/:id/decision", coordinatorOnly, decidePlan);

// One plan's details (the creating Advisor, or the Coordinator once it is submitted)
router.get("/staff/:id", advisorOrCoordinator, showPlanForStaff);

// Requirement 114: the advising student's accepted plan
router.get("/my", advisingStudentOnly, showMyAcceptedPlan);

export default router;
