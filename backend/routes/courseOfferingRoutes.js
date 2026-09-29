import express from "express";

import {
  createCourseOffering,
  getCourseOfferingsByTerm,
  getCourseOfferingById,
} from "../controllers/courseOfferingController.js";

const router = express.Router();

router.post("/", createCourseOffering);

router.get("/", getCourseOfferingsByTerm);

router.get("/:id", getCourseOfferingById);

export default router;
