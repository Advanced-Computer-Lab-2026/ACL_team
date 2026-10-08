import express from "express";

import { protect, restrictTo } from "../middleware/auth.js";

import {
  createTerm,
  updateTerm,
  getTerms,
  getTermById,
} from "../controllers/academicTermController.js";

const router = express.Router();

// Login is required for every term route. Coordinators may read terms so
// they can build schedule templates. Creating and editing a term stays
// with the administrator.
router.use(protect);

router.get("/", restrictTo("coordinator", "administrator"), getTerms);

router.get("/:id", restrictTo("coordinator", "administrator"), getTermById);

router.post("/", restrictTo("administrator"), createTerm); // Requirement 16

router.put("/:id", restrictTo("administrator"), updateTerm); // Requirement 17

export default router;