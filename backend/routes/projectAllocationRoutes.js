import { Router } from "express";

import {
  closeRound,
  createRound,
  listAudit,
  listRounds,
  listSupervisors,
  listTopics,
  myRecommendations,
  openRound,
  setTopicStatus,
  showCurrentRound,
  updateRound,
  updateTopic,
} from "../controllers/projectAllocationController.js";
import requireRole from "../middleware/requireRole.js";

/*
| Bachelor-project allocation (Milestone 3, feature 1), steps 1 and 2.
| The Coordinator sets up rounds and opens topics; the Administrator can look at everything read only.
*/
const router = Router();

const readers = requireRole("coordinator", "administrator");
const coordinator = requireRole("coordinator");

// The projects change with every edit
router.use((req, res, next) => {
  res.set("Cache-Control", "no-store");
  next();
});

router.get("/rounds/current", readers, showCurrentRound);
router.get("/rounds", readers, listRounds);
router.post("/rounds", coordinator, createRound);
router.patch("/rounds/:id", coordinator, updateRound);
router.post("/rounds/:id/open", coordinator, openRound);
router.post("/rounds/:id/close", coordinator, closeRound);

router.get("/topics", readers, listTopics);
router.patch("/topics/:id", coordinator, updateTopic);
router.post("/topics/:id/status", coordinator, setTopicStatus);

router.get("/my/recommendations", requireRole("student"), myRecommendations);

router.get("/supervisors", readers, listSupervisors);
router.get("/audit", readers, listAudit);

export default router;
