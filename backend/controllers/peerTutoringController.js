import {
  TutoringError,
  applyToTutor,
  assignTutoring,
  bookSession,
  cancelSession,
  clearLowRatingFlag,
  closeAssignment,
  confirmSession,
  decideTutorCourse,
  getMySuggestions,
  getMyTutorContext,
  getStudentTutoring,
  getTutoringOverview,
  inviteTutor,
  listTutorCandidates,
  getTutorAvailability,
  listMyAssignments,
  listAdvisorTutoringStudents,
  listMySessions,
  listSessionMessages,
  listMessageThreads,
  getMessageThread,
  sendSessionMessage,
  listTutorApplications,
  listTutoringAttention,
  listTutors,
  rateSession,
  respondToSession,
  setTutorHours,
} from "../services/peerTutoringService.js";

// Sprint 3 - Peer tutoring

function handle(label, work, successStatus = 200) {
  return async (req, res) => {
    try {
      return res.status(successStatus).json(await work(req));
    } catch (error) {
      if (error instanceof TutoringError) {
        return res.status(error.status).json({ code: error.code, message: error.message });
      }

      console.error(`${label}:`, error);
      return res.status(500).json({ code: "SERVER_ERROR", message: "The tutoring request could not be processed." });
    }
  };
}

/* Step 1: applying to tutor */

// GET /api/tutoring/me/tutor
export const showMyTutorContext = handle("showMyTutorContext", (req) => getMyTutorContext(req.user));

// POST /api/tutoring/me/tutor   { courseCodes, intro, weeklyHours }
export const submitTutorApplication = handle(
  "submitTutorApplication",
  async (req) => ({ message: "Your application was sent to the coordinator.", profile: await applyToTutor(req.user, req.body) }),
  201
);

/* Step 2: the Coordinator's review */

// GET /api/tutoring/coordinator/applications?status=&q=
export const showTutorApplications = handle("showTutorApplications", async (req) => ({
  applications: await listTutorApplications(req.user, req.query),
}));

// POST /api/tutoring/coordinator/applications/:profileId/courses/:courseCode/decision
export const decideTutorApplication = handle("decideTutorApplication", async (req) => {
  const profile = await decideTutorCourse(req.user, req.params.profileId, req.params.courseCode, req.body);
  const approved = req.body?.decision === "approve";
  return { message: `${req.params.courseCode} was ${approved ? "approved" : "rejected"}.`, profile };
});

// PATCH /api/tutoring/coordinator/applications/:profileId/hours   { maxHours }
export const updateTutorHours = handle("updateTutorHours", async (req) => ({
  message: "The weekly limit was updated.",
  profile: await setTutorHours(req.user, req.params.profileId, req.body),
}));

/* Step 3: suggestions and browsing tutors */

// GET /api/tutoring/me/suggestions
export const showMySuggestions = handle("showMySuggestions", (req) => getMySuggestions(req.user));

// GET /api/tutoring/tutors?course=&q=
export const showTutors = handle("showTutors", (req) => listTutors(req.user, req.query));

/* Step 5: availability, booking and answering requests */

// GET /api/tutoring/tutors/:tutorId/availability?course=
export const showTutorAvailability = handle("showTutorAvailability", (req) =>
  getTutorAvailability(req.user, req.params.tutorId, req.query.course)
);

// POST /api/tutoring/sessions   { tutorId, courseCode, date, period, topic }
export const createSession = handle(
  "createSession",
  async (req) => ({ message: "Your request was sent to the tutor.", session: await bookSession(req.user, req.body) }),
  201
);

// GET /api/tutoring/me/sessions
export const showMySessions = handle("showMySessions", (req) => listMySessions(req.user));

// POST /api/tutoring/sessions/:id/respond   { decision: "accept" | "decline", note }
export const answerSession = handle("answerSession", async (req) => {
  const session = await respondToSession(req.user, req.params.id, req.body);
  return { message: session.status === "Accepted" ? "The session is confirmed." : "The request was declined.", session };
});

// POST /api/tutoring/sessions/:id/cancel   { note }
export const cancelMySession = handle("cancelMySession", async (req) => ({
  message: "The session was cancelled.",
  session: await cancelSession(req.user, req.params.id, req.body),
}));

/* Steps 6-7: did the session happen, and the rating */

// POST /api/tutoring/sessions/:id/confirm   { held: true | false }
export const confirmMySession = handle("confirmMySession", async (req) => {
  const session = await confirmSession(req.user, req.params.id, req.body);
  const message =
    session.status === "Completed"
      ? "Both of you confirmed it. The session is complete."
      : session.status === "No-show"
        ? "The session was recorded as missed."
        : "Thanks. We are waiting for the other student to confirm.";
  return { message, session };
});

// POST /api/tutoring/sessions/:id/rate   { rating, comment }
export const rateMySession = handle("rateMySession", async (req) => ({
  message: "Thanks for rating the session.",
  session: await rateSession(req.user, req.params.id, req.body),
}));

// GET /api/tutoring/sessions/:id/messages
export const showSessionMessages = handle("showSessionMessages", (req) => listSessionMessages(req.user, req.params.id));

// GET /api/tutoring/coordinator/messages?q=   (read-only)
export const showMessageThreads = handle("showMessageThreads", (req) => listMessageThreads(req.user, req.query));

// GET /api/tutoring/coordinator/messages/:sessionId   (read-only)
export const showMessageThread = handle("showMessageThread", (req) => getMessageThread(req.user, req.params.sessionId));

// POST /api/tutoring/sessions/:id/messages   { body }
export const postSessionMessage = handle(
  "postSessionMessage",
  async (req) => ({ message: await sendSessionMessage(req.user, req.params.id, req.body) }),
  201
);

// GET /api/tutoring/coordinator/attention
export const showTutoringAttention = handle("showTutoringAttention", (req) => listTutoringAttention(req.user));

// POST /api/tutoring/coordinator/applications/:profileId/clear-flag   { note }
export const clearTutorFlag = handle("clearTutorFlag", async (req) => ({
  message: "The tutor was told and the flag was cleared.",
  ...(await clearLowRatingFlag(req.user, req.params.profileId, req.body)),
}));

/* Step 4: the Advisor assigns tutoring */

// GET /api/tutoring/students/:studentId/assignments
export const showStudentTutoring = handle("showStudentTutoring", (req) => getStudentTutoring(req.user, req.params.studentId));

// POST /api/tutoring/students/:studentId/assignments   { courseCode, targetSessions, dueDate, note }
export const createAssignment = handle(
  "createAssignment",
  async (req) => ({
    message: "Tutoring was assigned and the student was told.",
    assignment: await assignTutoring(req.user, req.params.studentId, req.body),
  }),
  201
);

// POST /api/tutoring/assignments/:id/close   { note }
export const closeTutoringAssignment = handle("closeTutoringAssignment", async (req) => ({
  message: "The assignment was closed and the student was told.",
  assignment: await closeAssignment(req.user, req.params.id, req.body),
}));

// GET /api/tutoring/me/assignments
export const showMyAssignments = handle("showMyAssignments", (req) => listMyAssignments(req.user));

/* Step 8: the Coordinator's overview */

// GET /api/tutoring/coordinator/overview
export const showTutoringOverview = handle("showTutoringOverview", (req) => getTutoringOverview(req.user));

// GET /api/tutoring/coordinator/candidates?course=
export const showTutorCandidates = handle("showTutorCandidates", (req) => listTutorCandidates(req.user, req.query.course));

// POST /api/tutoring/coordinator/invitations   { studentId, courseCode, note }
export const createTutorInvitation = handle(
  "createTutorInvitation",
  async (req) => ({ message: "The invitation was sent.", ...(await inviteTutor(req.user, req.body)) }),
  201
);

// GET /api/tutoring/advisor/students (the Advisor's "Assign tutors" page)
export const showAdvisorTutoringStudents = handle("showAdvisorTutoringStudents", (req) => listAdvisorTutoringStudents(req.user));
