import { Router } from "express";

import {
  answerSession,
  cancelMySession,
  clearTutorFlag,
  closeTutoringAssignment,
  createAssignment,
  createTutorInvitation,
  confirmMySession,
  createSession,
  decideTutorApplication,
  rateMySession,
  showMyAssignments,
  showAdvisorTutoringStudents,
  showMySessions,
  showSessionMessages,
  postSessionMessage,
  showMessageThread,
  showMessageThreads,
  showStudentTutoring,
  showMySuggestions,
  showMyTutorContext,
  showTutorApplications,
  showTutorCandidates,
  showTutoringOverview,
  showTutorAvailability,
  showTutoringAttention,
  showTutors,
  submitTutorApplication,
  updateTutorHours,
} from "../controllers/peerTutoringController.js";

// Sprint 3 - Peer tutoring
const router = Router();

router.use((req, res, next) => {
  res.set("Cache-Control", "no-store");
  next();
});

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

const studentOnly = allow((u) => u.role === "student", "Only students can tutor or book tutoring.");
const advisorOnly = allow((u) => u.role === "advisor", "Only the student's advisor can assign tutoring.");
const staffView = allow((u) => ["advisor", "coordinator"].includes(u.role), "Only advisors and the coordinator can see tutoring assignments.");
const coordinatorOnly = allow((u) => u.role === "coordinator", "Only the coordinator can review tutor applications.");

// Step 1: applying to tutor
router.get("/me/tutor", studentOnly, showMyTutorContext);
router.post("/me/tutor", studentOnly, submitTutorApplication);

// Step 2: the Coordinator's review
router.get("/coordinator/applications", coordinatorOnly, showTutorApplications);
router.post("/coordinator/applications/:profileId/courses/:courseCode/decision", coordinatorOnly, decideTutorApplication);
router.patch("/coordinator/applications/:profileId/hours", coordinatorOnly, updateTutorHours);

// Step 3: suggestions and browsing tutors
router.get("/me/suggestions", studentOnly, showMySuggestions);
router.get("/tutors", studentOnly, showTutors);

// Step 5: availability, booking and answering requests
router.get("/tutors/:tutorId/availability", studentOnly, showTutorAvailability);
router.get("/me/sessions", studentOnly, showMySessions);
router.post("/sessions", studentOnly, createSession);
router.post("/sessions/:id/respond", studentOnly, answerSession);
router.post("/sessions/:id/cancel", studentOnly, cancelMySession);
router.get("/sessions/:id/messages", studentOnly, showSessionMessages);
router.post("/sessions/:id/messages", studentOnly, postSessionMessage);
// The Coordinator can read every session's messages but not write
router.get("/coordinator/messages", coordinatorOnly, showMessageThreads);
router.get("/coordinator/messages/:sessionId", coordinatorOnly, showMessageThread);

// Steps 6-7: did the session happen, the rating, and what needs the Coordinator's attention
router.post("/sessions/:id/confirm", studentOnly, confirmMySession);
router.post("/sessions/:id/rate", studentOnly, rateMySession);
router.get("/coordinator/attention", coordinatorOnly, showTutoringAttention);
router.post("/coordinator/applications/:profileId/clear-flag", coordinatorOnly, clearTutorFlag);

// Step 4: the Advisor assigns tutoring; the student sees it
router.get("/students/:studentId/assignments", staffView, showStudentTutoring);
router.post("/students/:studentId/assignments", advisorOnly, createAssignment);
router.post("/assignments/:id/close", advisorOnly, closeTutoringAssignment);
router.get("/me/assignments", studentOnly, showMyAssignments);
// The Advisor's own students, those who need tutoring first ("Assign tutors" in the sidebar)
router.get("/advisor/students", advisorOnly, showAdvisorTutoringStudents);

// Step 8: the Coordinator's overview and recruiting
router.get("/coordinator/overview", coordinatorOnly, showTutoringOverview);
router.get("/coordinator/candidates", coordinatorOnly, showTutorCandidates);
router.post("/coordinator/invitations", coordinatorOnly, createTutorInvitation);

export default router;
