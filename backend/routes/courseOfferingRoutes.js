import express from "express";

import {
  createCourseOffering,
  getCourseOfferingsByTerm,
  getCourseOfferingById,
  getCourseOfferingsByAcademicTerm,
  updateCourseOffering,
  updateCourseOfferingSlot,
  deleteCourseOffering,
  updateCourseOfferingPublication
} from "../controllers/courseOfferingController.js";
const router = express.Router();

router.post("/", createCourseOffering);

// Search by season + academic year
router.post("/by-term", getCourseOfferingsByAcademicTerm);

router.get("/", getCourseOfferingsByTerm);

router.get("/:id", getCourseOfferingById);

// Req 26: update course offering
router.patch("/:id", updateCourseOffering);

// Req 26: update lecture/tutorial/lab slot
router.patch(
  "/:offeringId/slots/:slotId",
  updateCourseOfferingSlot
);

router.patch(
  "/:id/publication",
  updateCourseOfferingPublication
);

// Req 27: delete course offering and its slots
router.delete("/:id", deleteCourseOffering);
// Req 27: publish / unpublish course offering

export default router;
