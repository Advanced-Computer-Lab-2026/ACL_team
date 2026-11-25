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
  getStudentAdvisingOverview,
  requestMandatoryRemoval,
  getAllMandatoryRemovalRequests,
  decideMandatoryRemoval,
  requestExtraHours,
  editExtraHours,
  getExtraHoursRequests,
  getAllExtraHoursRequests,
  getMyExtraHours,
  decideExtraHours,
  withdrawExtraHours,
  chooseMyExtraHoursSettlement,
  linkMyExtraHoursSchedule,
  getMyExtraHoursPaymentPreview,
  getMyExtraHoursInstallmentPreview,
  confirmMyExtraHoursInstallment,
  payMyExtraHoursRequest,
  getMyExtraHoursGatewayStatus,
} from "../controllers/advisingController.js";

import {
  getYearsForStudent,
  getAdvisorOptions,
  getMyHistory,
  getMyYears,
  getMyTranscript,
  requireStudent,
} from "../controllers/m7AdvisingController.js";

const router = express.Router();

/*
 * Temporary development authentication.
 *
 * This uses DEV_USER_EMAIL until your real authentication
 * middleware is connected.
 */
router.use(devCurrentUser);

/*
============================================================
Coordinator authorization
============================================================
*/
function requireCoordinator(req, res, next) {
  if (!req.user) {
    return res.status(401).json({
      error: {
        code: "UNAUTHENTICATED",
        message: "You need to be signed in.",
      },
    });
  }

  if (req.user.role !== "coordinator") {
    return res.status(403).json({
      error: {
        code: "COORDINATOR_ONLY",
        message: "Only a coordinator can perform this action.",
      },
    });
  }

  next();
}

/*
============================================================
Advising student authorization
============================================================
*/
function requireAdvisingStudent(req, res, next) {
  if (!req.user) {
    return res.status(401).json({
      error: {
        code: "UNAUTHENTICATED",
        message: "You need to be signed in.",
      },
    });
  }

  if (
    req.user.role !== "student" ||
    req.user.studentType !== "advising"
  ) {
    return res.status(403).json({
      error: {
        code: "ADVISING_STUDENT_ONLY",
        message: "Only an advising student can access this resource.",
      },
    });
  }

  next();
}

/*
============================================================
REQUIREMENT 11
Coordinator adds advisor using GUC email.

POST /api/advising/advisors

Body:
{
  "email": "advisor@guc.edu.eg"
}
============================================================
*/
router.post(
  "/advisors",
  requireCoordinator,
  addAdvisor
);

/*
============================================================
REQUIREMENT 12
Coordinator removes advisor using GUC email.

DELETE /api/advising/advisors

Body:
{
  "email": "advisor@guc.edu.eg"
}
============================================================
*/
router.delete(
  "/advisors",
  requireCoordinator,
  removeAdvisor
);

/*
============================================================
REQUIREMENT 14
Coordinator assigns/reassigns advisor.

POST /api/advising/students/:studentId/advisor

Body:
{
  "advisorEmail": "advisor@guc.edu.eg"
}
============================================================
*/
router.post(
  "/students/:studentId/advisor",
  requireCoordinator,
  assignAdvisor
);

/*
============================================================
Coordinator gets advisors currently in advising system.

GET /api/advising/advisors
============================================================
*/
router.get(
  "/advisors",
  requireCoordinator,
  getAdvisors
);

/*
============================================================
Coordinator gets advising students.

GET /api/advising/students
============================================================
*/
router.get(
  "/students",
  requireCoordinator,
  getAdvisingStudents
);

/*
============================================================
REQUIREMENT 15
Advising student gets their assigned advisor.

GET /api/advising/my-advisor
============================================================
*/
router.get(
  "/my-advisor",
  requireAdvisingStudent,
  getCurrentAdvisor
);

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

// Req 50-52: Advisor ONLY
router.get("/advisor/students", requireAdvisorOnly, getAdvisorStudents);

// Req 54-56: Advisor/Coordinator/Advising Student
router.get("/students/:studentId/history", requireAdvisorOrCoordinator, getAcademicHistory);
router.get("/students/:studentId/transcript/:year", requireAdvisorOrCoordinator, getTranscript);

// Req 55: attended academic years (Advisor / Coordinator)
router.get("/students/:studentId/years", requireAdvisorOrCoordinator, getYearsForStudent);

// Req 54-56: any student's (normal or advising) OWN history, years and transcript (from req.user)
router.get("/my/history", requireStudent, getMyHistory);
router.get("/my/years", requireStudent, getMyYears);
router.get("/my/transcript/:year", requireStudent, getMyTranscript);
router.get("/advisor/advisor-options", requireAdvisorOnly, getAdvisorOptions);




router.post(
  "/students/:studentId/mandatory-courses/:courseCode/removal-request",
 requireAdvisorOnly,
  requestMandatoryRemoval
);
router.get("/coordinator/mandatory-removals", requireCoordinator, getAllMandatoryRemovalRequests);
router.patch("/coordinator/mandatory-removals/:requestId/decision", requireCoordinator, decideMandatoryRemoval);

router.post("/students/:studentId/extra-hours-requests", requireAdvisorOnly, requestExtraHours);
router.get("/students/:studentId/extra-hours-requests", requireAdvisorOnly, getExtraHoursRequests);

router.get("/extra-hours-requests", requireCoordinator, getAllExtraHoursRequests);
router.patch("/extra-hours-requests/:requestId/decision",requireCoordinator,decideExtraHours);
router.get("/my/extra-hours-requests", requireStudent, getMyExtraHours);
router.patch("/extra-hours-requests/:requestId/withdraw", requireAdvisorOnly, withdrawExtraHours);
router.patch("/extra-hours-requests/:requestId", requireAdvisorOnly, editExtraHours);
router.patch(
  "/my/extra-hours-requests/:requestId/settlement",
  requireAdvisingStudent,
  chooseMyExtraHoursSettlement
);
router.post(
  "/my/extra-hours-requests/:requestId/schedule-link",
  requireAdvisingStudent,
  linkMyExtraHoursSchedule
);
router.get(
  "/my/extra-hours-requests/:requestId/payment-preview",
  requireAdvisingStudent,
  getMyExtraHoursPaymentPreview
);
router.get(
  "/my/extra-hours-requests/:requestId/installment-preview",
  requireAdvisingStudent,
  getMyExtraHoursInstallmentPreview
);
router.post(
  "/my/extra-hours-requests/:requestId/installment-confirmation",
  requireAdvisingStudent,
  confirmMyExtraHoursInstallment
);
router.get(
  "/my/extra-hours-requests/:requestId/payment-status",
  requireAdvisingStudent,
  getMyExtraHoursGatewayStatus
);
router.post(
  "/my/extra-hours-requests/:requestId/payments",
  requireAdvisingStudent,
  payMyExtraHoursRequest
);

function requireStaff(req, res, next) {
  if (!req.user) {
    return res.status(401).json({
      error: { code: "UNAUTHENTICATED", message: "You need to be signed in." },
    });
  }
  if (!["advisor", "coordinator", "administrator"].includes(req.user.role)) {
    return res.status(403).json({
      error: {
        code: "FORBIDDEN",
        message: "Only advisors, coordinators and administrators can access this resource.",
      },
    });
  }
  next();
}

// Req 59: advising reason, credit-hour allowance, schedule status and bachelor eligibility
router.get("/students/:studentId/overview", requireStaff, getStudentAdvisingOverview);

export default router;
