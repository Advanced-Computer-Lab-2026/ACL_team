import { Router } from "express";

import devCurrentUser from "../middleware/devCurrentUser.js";
import requireUser from "../middleware/requireUser.js";
import {
  getMySchedule,
  getStudentSchedule,
} from "../controllers/scheduleController.js";

const router = Router();

// Responses depend on who is asking, so browsers must not reuse them
router.use((req, res, next) => {
  res.set("Cache-Control", "no-store");
  next();
});
router.use(devCurrentUser);
router.use(requireUser);

router.get("/me", getMySchedule);
router.get("/students/:studentId", getStudentSchedule);

export default router;
