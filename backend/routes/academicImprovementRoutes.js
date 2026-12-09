import { Router } from "express";
import requireRole from "../middleware/requireRole.js";
import * as service from "../services/academicImprovementService.js";

const router = Router();

const handle = (work) => async (req, res) => {
  try {
    return res.json(await work(req));
  } catch (error) {
    if (error?.status && error?.code) {
      return res.status(error.status).json({
        error: { code: error.code, message: error.message },
      });
    }
    console.error("Academic improvement request error:", error);
    return res.status(500).json({
      error: {
        code: "INTERNAL_SERVER_ERROR",
        message: "An unexpected error occurred.",
      },
    });
  }
};

router.get("/mine", requireRole("student"), handle(async (req) => service.getMine(req.user)));
router.post("/", requireRole("student"), handle(async (req) => ({
  request: await service.submitRequest(req.user, req.body),
})));
router.get("/inbox", requireRole("advisor"), handle(async (req) => ({
  requests: await service.listForAdvisor(req.user),
})));
router.get("/coordinator/requests", requireRole("coordinator"), handle(async () => ({
  requests: await service.listForCoordinator(),
})));
router.get("/coordinator/requests/:requestId", requireRole("coordinator"), handle(async (req) => (
  service.getCoordinatorRequestDetail(req.params.requestId)
)));
router.get("/advisor/requests/:requestId", requireRole("advisor"), handle(async (req) => (
  service.getAdvisorRequestDetail(req.user, req.params.requestId)
)));
router.post("/advisor/requests/:requestId/simulate", requireRole("advisor"), handle(async (req) => (
  service.simulateForAdvisor(req.user, req.params.requestId, req.body)
)));
router.post("/my/simulate", requireRole("student"), handle(async (req) => (
  service.simulateForStudent(req.user, req.body)
)));
router.put("/advisor/requests/:requestId/plan", requireRole("advisor"), handle(async (req) => (
  service.savePlanDraft(req.user, req.params.requestId, req.body)
)));
router.post("/advisor/requests/:requestId/plan/publish", requireRole("advisor"), handle(async (req) => (
  service.publishImprovementPlan(req.user, req.params.requestId)
)));
router.get("/my/plans", requireRole("student"), handle(async (req) => ({
  plans: await service.listMyImprovementPlans(req.user),
})));
router.get("/my/planner", requireRole("student"), handle(async (req) => service.getMyPlanner(req.user)));
router.put("/my/planner", requireRole("student"), handle(async (req) => service.saveMyPlanner(req.user, req.body)));
router.put("/my/plans/:planId/steps", requireRole("student"), handle(async (req) => (
  service.saveMySteps(req.user, req.params.planId, req.body)
)));
router.patch("/my/plans/:planId/review", requireRole("student"), handle(async (req) => (
  service.reviewImprovementPlan(req.user, req.params.planId, req.body)
)));

export default router;
