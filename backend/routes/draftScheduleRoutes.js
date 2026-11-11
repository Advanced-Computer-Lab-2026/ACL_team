import express from "express";

import devCurrentUser from "../middleware/devCurrentUser.js";

import {
  getDraftTerms,
  getStudentDraft,
  createStudentDraft,
  selectStudentMandatoryCourses,
  addStudentDraftCourse,
  removeStudentDraftCourse,
  saveStudentDraft,
  getStudentDraftValidation,
  addStudentBachelorProject,
  removeStudentBachelorProject,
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

/*
============================================================
REQUIREMENT 63
Select the mandatory courses to include (replaces the previous selection).

PUT /api/drafts/students/:studentId/mandatory

Body:
{
  "termId": "...",
  "courseIds": ["...", "..."]
}
============================================================
*/
router.put("/students/:studentId/mandatory", selectStudentMandatoryCourses);

/*
============================================================
REQUIREMENT 71
Add an eligible non-mandatory course to the draft.

POST /api/drafts/students/:studentId/courses

Body:
{
  "termId": "...",
  "courseId": "..."
}
============================================================
*/
router.post("/students/:studentId/courses", addStudentDraftCourse);

/*
============================================================
REQUIREMENT 72
Remove a non-mandatory course from the draft.

DELETE /api/drafts/students/:studentId/courses/:courseId?termId=...
============================================================
*/
router.delete("/students/:studentId/courses/:courseId", removeStudentDraftCourse);

/*
============================================================
REQUIREMENT 74
Save an incomplete draft (with optional notes) to continue later.

PUT /api/drafts/students/:studentId/save

Body:
{
  "termId": "...",
  "notes": "..."
}
============================================================
*/
router.put("/students/:studentId/save", saveStudentDraft);

/*
============================================================
REQUIREMENT 79
All validation issues of the draft before it is processed
(also returned as "validation" with the draft itself).

GET /api/drafts/students/:studentId/validation?termId=...
============================================================
*/
router.get("/students/:studentId/validation", getStudentDraftValidation);

/*
============================================================
REQUIREMENT 60
Add the bachelor project to an eligible student's draft.

PUT /api/drafts/students/:studentId/bachelor

Body:
{
  "termId": "...",
  "season": "Winter" | "Spring"
}

DELETE /api/drafts/students/:studentId/bachelor?termId=...
removes it again.
============================================================
*/
router.put("/students/:studentId/bachelor", addStudentBachelorProject);
router.delete("/students/:studentId/bachelor", removeStudentBachelorProject);

export default router;
