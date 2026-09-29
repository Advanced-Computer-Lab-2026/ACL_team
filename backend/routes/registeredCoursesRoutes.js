import { Router } from "express";
import resolveDevUser from "../middleware/resolveDevUser.js";
import { getMyRegisteredCourses } from "../controllers/registeredCoursesController.js";

const router = Router();

function requireStudent(req, res, next) {
  if (!req.user) {
    return res.status(401).json({
      code: "UNAUTHENTICATED",
      message: "You need to be signed in to view your registered courses.",
    });
  }

  const isStudent =
    req.user.role === "student" &&
    (req.user.studentType === "normal" || req.user.studentType === "advising");

  if (!isStudent) {
    return res.status(403).json({
      code: "FORBIDDEN",
      message: "Only students can view registered courses.",
    });
  }

  return next();
}

router.use(resolveDevUser);
router.get("/", requireStudent, getMyRegisteredCourses);

export default router;
