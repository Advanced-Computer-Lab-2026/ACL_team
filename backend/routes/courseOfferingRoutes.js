import express from "express";
import { createCourseOffering } from "../controllers/courseOfferingController.js";

const router = express.Router();

router.post("/", createCourseOffering);

export default router;