import { AdvisingError } from "../services/advisingService.js";
import {
  ExitExamError,
  decideExitExamRequest,
  getExitExamContext,
  listExitExamRequests,
  listMyExitExamRequests,
  requestExitExam,
} from "../services/exitExamService.js";

// Member 7 - Exit exams (Requirements 108, 109, 115)

function handle(label, work, successStatus = 200) {
  return async (req, res) => {
    try {
      return res.status(successStatus).json(await work(req));
    } catch (error) {
      if (error instanceof ExitExamError || error instanceof AdvisingError) {
        return res.status(error.status).json({ code: error.code, message: error.message });
      }

      console.error(`${label}:`, error);
      return res.status(500).json({ code: "SERVER_ERROR", message: "The exit-exam request could not be processed." });
    }
  };
}

// GET /api/exit-exams/advisor/students/:studentId   (eligibility and the student's requests)
export const showStudentContext = handle("showStudentContext", (req) => getExitExamContext(req.user, req.params.studentId));

// POST /api/exit-exams/advisor   { studentId, courseCode, reason }   (Req 108)
export const submitRequest = handle(
  "submitRequest",
  async (req) => ({ message: "The exit-exam request was sent to the coordinator.", request: await requestExitExam(req.user, req.body) }),
  201
);

// GET /api/exit-exams/coordinator?status=&q=   (Req 109)
export const showAllRequests = handle("showAllRequests", async (req) => ({ requests: await listExitExamRequests(req.query) }));

// POST /api/exit-exams/coordinator/:id/decision   { decision: "approve" | "reject", note }   (Req 109)
export const decideRequest = handle("decideRequest", async (req) => {
  const request = await decideExitExamRequest(req.user, req.params.id, req.body);
  return { message: `The exit-exam request was ${request.status.toLowerCase()}.`, request };
});

// GET /api/exit-exams/my   (Req 115)
export const showMyRequests = handle("showMyRequests", async (req) => ({ requests: await listMyExitExamRequests(req.user) }));
