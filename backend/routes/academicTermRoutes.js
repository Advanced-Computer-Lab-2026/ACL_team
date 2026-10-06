import express from "express";

import { protect, restrictTo } from "../middleware/auth.js";

import {
  createTerm,
  updateTerm,
  getTerms,
  getTermById,
} from "../controllers/academicTermController.js";

const router = express.Router();
router.use(protect);

// READ: Administrators manage terms; Coordinators need to pick a term when
// building schedule templates (Requirements 28, 29).
router.get("/", restrictTo('administrator', 'coordinator'), getTerms);

router.get("/:id", restrictTo('administrator', 'coordinator'), getTermById);

// WRITE: Administrators only
router.use(restrictTo('administrator'));

router.post("/", createTerm); // Requirement 16

router.put("/:id", updateTerm); // Requirement 17

export default router;