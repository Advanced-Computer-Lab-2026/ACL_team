import express from "express";
 
import { protect, restrictTo } from "../middleware/auth.js";
 
import {
  createCourseOffering,
  getCourseOfferingsByTerm,
  getCourseOfferingById,
  getCourseOfferingsByAcademicTerm,
  listInstructors,
  updateCourseOffering,
  addCourseOfferingSlot,
  updateCourseOfferingSlot,
  deleteCourseOfferingSlot,
  deleteCourseOffering,
  updateCourseOfferingPublication,
  updateTermPublication,
  createOverflowGroupForOffering,
  listTermConflicts,
  duplicateCourseOfferings,
} from "../controllers/courseOfferingController.js";
 
const router = express.Router();
 
router.use(protect);
 
/* Instructor picker data (must stay above GET /:id) */
router.get("/instructors", restrictTo("administrator"), listInstructors);

/* Clashes already saved in a term's slots (must stay above GET /:id) */
router.get("/conflicts", restrictTo("administrator"), listTermConflicts);
 
/*
 * READ: any logged-in user (coordinators need published offerings).
 * The controller only returns published offerings to non-administrators.
 */
router.get("/", getCourseOfferingsByTerm);
router.get("/:id", getCourseOfferingById);
 
/* A coordinator may copy a full slot into a new group (template page) */
router.post(
  "/:id/overflow-group",
  restrictTo("administrator", "coordinator"),
  createOverflowGroupForOffering
);

/* WRITE: administrators only */
router.use(restrictTo("administrator"));
 
router.post("/by-term", getCourseOfferingsByAcademicTerm);
router.post("/", createCourseOffering);

/* Req 24: copy a previous term's offerings into a target term as unpublished drafts */
router.post("/duplicate", duplicateCourseOfferings);
 
router.patch("/term/:termId/publication", updateTermPublication);
 
router.patch("/:id", updateCourseOffering);
router.patch("/:id/publication", updateCourseOfferingPublication);
router.delete("/:id", deleteCourseOffering);
 
router.post("/:id/slots", addCourseOfferingSlot);
router.patch("/:offeringId/slots/:slotId", updateCourseOfferingSlot);
router.delete("/:offeringId/slots/:slotId", deleteCourseOfferingSlot);
 
export default router;
