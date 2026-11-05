import { AdvisingError } from "../services/advisingService.js";
import {
  GraduationPlanError,
  createGraduationPlan,
  decideGraduationPlan,
  deleteGraduationPlan,
  getGraduationPlanForStaff,
  getMyAcceptedPlan,
  getPlanEditorContext,
  listMyGraduationPlans,
  listSubmittedPlans,
  submitGraduationPlan,
  submittedPlanFilterOptions,
  updateGraduationPlan,
} from "../services/graduationPlanService.js";

// Member 7 - Graduation plans (Requirements 103-107, 110-114)

function sendError(res, error, label) {
  if (error instanceof GraduationPlanError || error instanceof AdvisingError) {
    return res.status(error.status).json({
      code: error.code,
      message: error.message,
      ...(error.details ? { details: error.details } : {}),
    });
  }

  console.error(`${label}:`, error);

  return res.status(500).json({ code: "SERVER_ERROR", message: "The graduation plan could not be processed." });
}

function handle(label, work, successStatus = 200) {
  return async (req, res) => {
    try {
      return res.status(successStatus).json(await work(req));
    } catch (error) {
      return sendError(res, error, label);
    }
  };
}

/* ----------------------------------------------------------- Advisor */

// GET /api/graduation-plans/advisor/mine   (Req 110: my plans, including private drafts)
export const showMyPlans = handle("showMyPlans", async (req) => ({ plans: await listMyGraduationPlans(req.user) }));

// GET /api/graduation-plans/advisor/students/:studentId   (plan editor context)
export const showEditorContext = handle("showEditorContext", (req) => getPlanEditorContext(req.user, req.params.studentId));

// POST /api/graduation-plans/advisor   { studentId, assignments: [{ courseCode, termId }] }   (Reqs 103, 106)
export const createPlan = handle(
  "createPlan",
  async (req) => ({ message: "The graduation plan was saved as a private draft.", plan: await createGraduationPlan(req.user, req.body) }),
  201
);

// PUT /api/graduation-plans/advisor/:id   { assignments }   (Reqs 104, 106)
export const updatePlan = handle("updatePlan", async (req) => ({
  message: "Draft saved.",
  plan: await updateGraduationPlan(req.user, req.params.id, req.body),
}));

// DELETE /api/graduation-plans/advisor/:id   (Req 105)
export const deletePlan = handle("deletePlan", async (req) => ({
  message: "The draft plan was deleted.",
  ...(await deleteGraduationPlan(req.user, req.params.id)),
}));

// POST /api/graduation-plans/advisor/:id/submit   (Req 107)
export const submitPlan = handle("submitPlan", async (req) => ({
  message: "The plan was submitted to the coordinator. It is now read-only.",
  plan: await submitGraduationPlan(req.user, req.params.id),
}));

/* ----------------------------------------------------------- Coordinator */

// GET /api/graduation-plans/coordinator?status=&advisorId=&from=&to=&q=   (Reqs 110-112)
export const showSubmittedPlans = handle("showSubmittedPlans", async (req) => ({ plans: await listSubmittedPlans(req.query) }));

// GET /api/graduation-plans/coordinator/filters
export const showFilterOptions = handle("showFilterOptions", () => submittedPlanFilterOptions());

// POST /api/graduation-plans/coordinator/:id/decision   { decision: "accept" | "reject", note }   (Req 113)
export const decidePlan = handle("decidePlan", async (req) => {
  const plan = await decideGraduationPlan(req.user, req.params.id, req.body);

  return {
    message: plan.status === "Accepted" ? "The plan was accepted." : "The plan was rejected and returned to its advisor as a draft.",
    plan,
  };
});

/* ----------------------------------------------------------- Shared */

// GET /api/graduation-plans/staff/:id   (creating Advisor, or Coordinator once submitted)
export const showPlanForStaff = handle("showPlanForStaff", async (req) => ({
  plan: await getGraduationPlanForStaff(req.user, req.params.id),
}));

// GET /api/graduation-plans/my   (Req 114: advising student's accepted plan)
export const showMyAcceptedPlan = handle("showMyAcceptedPlan", async (req) => ({ plan: await getMyAcceptedPlan(req.user) }));
