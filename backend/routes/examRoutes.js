import { Router } from "express";

import requireRole from "../middleware/requireRole.js";
import * as service from "../services/examService.js";

/* Exams, entry gates and hall placement (accessibility feature, step 4). */
const router = Router();
const student = requireRole("student");
const coordinator = requireRole("coordinator");

const handle = (work) => async (req, res) => {
  try {
    return res.json(await work(req));
  } catch (error) {
    if (error instanceof service.ExamError) return res.status(error.status).json({ error: { code: error.code, message: error.message } });
    console.error("Exam error:", error);
    return res.status(500).json({ error: { code: "INTERNAL_SERVER_ERROR", message: "An unexpected error occurred." } });
  }
};

// Student
router.get("/mine", student, handle(async (req) => ({ exams: await service.myExams(req.user) })));
router.get("/mine/:id", student, handle(async (req) => service.myExam(req.user, req.params.id)));
router.post("/mine/:id/gate", student, handle(async (req) => service.chooseGate(req.user, req.params.id, req.body?.gate)));

// Coordinator
router.get("/courses", coordinator, handle(async () => ({ courses: await service.enrolledCourses() })));
router.get("/", coordinator, handle(async () => ({ exams: await service.listExams() })));
router.post("/", coordinator, handle(async (req) => service.createExam(req.user, req.body ?? {})));
router.get("/:id/placement", coordinator, handle(async (req) => service.placementView(req.params.id)));
router.post("/:id/suggest", coordinator, handle(async (req) => service.suggest(req.params.id)));
router.post("/:id/apply", coordinator, handle(async (req) => service.applyPlacement(req.user, req.params.id, req.body?.assignments)));
router.post("/:id/clear", coordinator, handle(async (req) => service.clearHall(req.params.id, req.body?.student)));
router.get("/:id/route/:studentId", coordinator, handle(async (req) => service.routeFor(req.params.id, req.params.studentId)));

export default router;
