import { Router } from "express";

import {
  closeProject,
  createProject,
  listAudit,
  listCourses,
  listMyProjects,
  listProjects,
  openProject,
  updateProject,
} from "../controllers/courseProjectController.js";
import requireRole from "../middleware/requireRole.js";

/*
| Course projects and team formation (Milestone 3, feature 3), step 1.
| The Coordinator sets projects up; the Administrator can look at them read only.
*/
const router = Router();

const readers = requireRole("coordinator", "administrator");
const coordinator = requireRole("coordinator");

router.use((req, res, next) => {
  res.set("Cache-Control", "no-store");
  next();
});

router.get("/", readers, listProjects);
router.get("/my", requireRole("student"), listMyProjects);
router.get("/courses", readers, listCourses);
router.get("/audit", readers, listAudit);
router.post("/", coordinator, createProject);
router.patch("/:id", coordinator, updateProject);
router.post("/:id/open", coordinator, openProject);
router.post("/:id/close", coordinator, closeProject);

export default router;
