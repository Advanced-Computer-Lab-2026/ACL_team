import { Router } from "express";
import courseSlotDevUser from "../middleware/courseSlotDevUser.js";
import { getCourseSlots } from "../controllers/courseSlotController.js";

const router = Router();

function requireStudent(req, res, next) {
  if (!req.user) {
    return res.status(401).json({
      code: "UNAUTHENTICATED",
      message: "You need to be signed in to view course details.",
    });
  }

  const isStudent =
    req.user.role === "student" &&
    (req.user.studentType === "normal" || req.user.studentType === "advising");

  if (!isStudent) {
    return res.status(403).json({
      code: "FORBIDDEN",
      message: "Only students can view assigned course slots.",
    });
  }

  return next();
}

router.use(courseSlotDevUser);
router.get("/:courseId/slots", requireStudent, getCourseSlots);

export default router;
