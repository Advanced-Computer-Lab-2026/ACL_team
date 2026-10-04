import express from "express";
import {
  createScheduleTemplate,
} from "../controllers/scheduleTemplateController.js";

const router = express.Router();

router.post("/", createScheduleTemplate);

export default router;