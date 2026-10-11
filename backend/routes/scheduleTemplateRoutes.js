import express from "express";

import {
  createScheduleTemplate,
  updateScheduleTemplate,
  getScheduleTemplates,
  deleteScheduleTemplate,
  getTemplateReadiness,
} from "../controllers/scheduleTemplateController.js";
import requireRole from "../middleware/requireRole.js";

const router = express.Router();

// Requirements 28 and 29 belong to the Coordinator
router.use(requireRole("coordinator"));

// Req 28 - Create standard schedule template
router.post("/", createScheduleTemplate);

// Req 29 - View existing templates
router.get("/", getScheduleTemplates);

// Which courses of a major and semester still need an offering or slots
router.get("/readiness", getTemplateReadiness);

// Req 29 - Update standard schedule template
router.patch("/", updateScheduleTemplate);

// Delete a standard schedule template (blocked while students are assigned to it)
router.delete("/:id", deleteScheduleTemplate);

export default router;