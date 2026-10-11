import { Router } from "express";

import {
  getStandardGroup,
  postAutoAssign,
  putStandardGroup,
} from "../controllers/assignStandardGroupController.js";
import devCurrentUser from "../middleware/devCurrentUser.js";

const router = Router();

router.use((req, res, next) => {
  res.set("Cache-Control", "no-store");
  next();
});

function requireCoordinator(req, res, next) {
  if (!req.user) {
    return res.status(401).json({
      code: "UNAUTHENTICATED",
      message: "You need to be signed in to assign a standard schedule group.",
    });
  }

  if (req.user.role !== "coordinator") {
    return res.status(403).json({
      code: "FORBIDDEN",
      message: "Only coordinators can assign standard schedule groups.",
    });
  }

  return next();
}

router.use(devCurrentUser);
router.use(requireCoordinator);

router.get("/students/:studentId/standard-group", getStandardGroup);
router.put("/students/:studentId/standard-group", putStandardGroup);
router.post("/auto-assign", postAutoAssign);

export default router;
