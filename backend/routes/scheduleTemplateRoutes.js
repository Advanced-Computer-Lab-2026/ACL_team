import express from "express";

import {
  createScheduleTemplate,
  updateScheduleTemplate,
  getScheduleTemplates,
} from "../controllers/scheduleTemplateController.js";

const router = express.Router();

// Req 28 - Create standard schedule template
router.post("/", createScheduleTemplate);

// Req 29 - View existing templates
router.get("/", getScheduleTemplates);

// Req 29 - Update standard schedule template
router.patch("/", updateScheduleTemplate);

export default router;