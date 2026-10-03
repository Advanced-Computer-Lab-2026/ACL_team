import express from "express";

import { protect, restrictTo } from "../middleware/auth.js";

import {
  createTerm,
  updateTerm,
  getTerms,
  getTermById,
} from "../controllers/academicTermController.js";

const router = express.Router();
router.use(protect, restrictTo('administrator'));

// Every route below first checks that the user is logged in (protect),
// then checks that their role is Administrator (restrictTo).
// router.use(protect, restrictTo("administrator"));

router.get("/", getTerms);

router.get("/:id", getTermById);

router.post("/", createTerm); // Requirement 16

router.put("/:id", updateTerm); // Requirement 17

export default router;