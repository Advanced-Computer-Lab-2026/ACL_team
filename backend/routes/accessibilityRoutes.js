import { Router } from "express";

import requireRole from "../middleware/requireRole.js";
import { CampusError } from "../services/campusService.js";
import { scheduleCheck } from "../services/accessibilityService.js";

/* Walking-time checks for a student's schedule (accessibility feature, step 3). */
const router = Router();
const people = requireRole("student", "advisor", "coordinator", "administrator");

router.get("/schedule-check", people, async (req, res) => {
  try {
    return res.json(await scheduleCheck(req.user, req.query.student ? String(req.query.student) : "", req.query.mode ? String(req.query.mode) : ""));
  } catch (error) {
    if (error instanceof CampusError) return res.status(error.status).json({ error: { code: error.code, message: error.message } });
    console.error("Accessibility error:", error);
    return res.status(500).json({ error: { code: "INTERNAL_SERVER_ERROR", message: "An unexpected error occurred." } });
  }
});

export default router;
