import { Router } from "express";

import {
  getMySchedulingPreferences,
  saveMySchedulingPreferences,
  getStudentSchedulingPreferences,
  getPreferencesOverview,
} from "../controllers/schedulingPreferenceController.js";

const router = Router();

router.use((req, res, next) => {
  res.set("Cache-Control", "no-store");
  next();
});

// req.user is set by the global authenticate middleware (see server.js)
function requireSignedIn(req, res, next) {
  if (!req.user) {
    return res.status(401).json({
      error: {
        code: "UNAUTHENTICATED",
        message: "You need to be signed in.",
      },
    });
  }

  next();
}

function requireAdvisingStudent(req, res, next) {
  if (
    req.user.role !== "student" ||
    req.user.studentType !== "advising"
  ) {
    return res.status(403).json({
      error: {
        code: "ADVISING_STUDENT_ONLY",
        message: "Only an advising student can manage preferences.",
      },
    });
  }

  next();
}

function requireAdvisorOrCoordinator(req, res, next) {
  if (!["advisor", "coordinator"].includes(req.user.role)) {
    return res.status(403).json({
      error: {
        code: "ADVISOR_OR_COORDINATOR_ONLY",
        message: "Only an advisor or coordinator can view preferences.",
      },
    });
  }

  next();
}

router.get(
  "/me/:termId",
  requireSignedIn,
  requireAdvisingStudent,
  getMySchedulingPreferences
);

router.put(
  "/me/:termId",
  requireSignedIn,
  requireAdvisingStudent,
  saveMySchedulingPreferences
);

router.get(
  "/overview/:termId",
  requireSignedIn,
  requireAdvisorOrCoordinator,
  getPreferencesOverview
);

router.get(
  "/students/:studentId/:termId",
  requireSignedIn,
  requireAdvisorOrCoordinator,
  getStudentSchedulingPreferences
);

export default router;