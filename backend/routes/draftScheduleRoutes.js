import express from "express";

import devCurrentUser from "../middleware/devCurrentUser.js";

import {
  getDraftTerms,
  getStudentDraft,
  createStudentDraft,
} from "../controllers/draftScheduleController.js";

const router = express.Router();

router.use(devCurrentUser);

function requireAdvisorOrCoordinator(req, res, next) {
  if (!req.user) {
    return res.status(401).json({
      error: { code: "UNAUTHENTICATED", message: "You need to be signed in." },
    });
  }
  if (req.user.role !== "advisor" && req.user.role !== "coordinator") {
    return res.status(403).json({
      error: {
        code: "FORBIDDEN",
        message: "Only advisors and coordinators can build advising schedules.",
      },
    });
  }
  next();
}

router.use(requireAdvisorOrCoordinator);

/*
============================================================
GET /api/drafts/terms
Terms whose advising deadline has not passed.
============================================================
*/
router.get("/terms", getDraftTerms);

/*
============================================================
GET /api/drafts/students/:studentId?termId=...
The student's draft for that term (null when none exists).
============================================================
*/
router.get("/students/:studentId", getStudentDraft);

/*
============================================================
REQUIREMENT 62
Create an open draft schedule.

POST /api/drafts/students/:studentId

Body:
{
  "termId": "..."
}
============================================================
*/
router.post("/students/:studentId", createStudentDraft);

export default router;
