// backend/routes/calendarRoutes.js
import { Router } from "express";

import devCurrentUser from "../middleware/devCurrentUser.js";
import requireUser from "../middleware/requireUser.js";
import * as ctrl from "../controllers/calendarController.js";

const router = Router();

// Same sign-in middleware as scheduleRoutes.js
const signedIn = [devCurrentUser, requireUser];

// Only students use calendar sync (req 116)
const studentsOnly = (req, res, next) =>
  ctrl.isStudent(req) ? next() : res.status(403).json({ message: "Students only" });

router.get("/status", ...signedIn, studentsOnly, ctrl.status);
router.get("/connect", ...signedIn, studentsOnly, ctrl.connect);
router.post("/sync", ...signedIn, studentsOnly, ctrl.sync);
router.delete("/disconnect", ...signedIn, studentsOnly, ctrl.disconnect);

// Google redirects the browser here, so there is no sign-in header: no middleware on this one.
router.get("/callback", ctrl.callback);

export default router;