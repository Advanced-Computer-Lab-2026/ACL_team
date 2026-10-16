import { Router } from "express";

import { getMyDashboard } from "../controllers/dashboardController.js";
import devCurrentUser from "../middleware/devCurrentUser.js";

const router = Router();

// The numbers change with every action, so never cache them
router.use((req, res, next) => {
  res.set("Cache-Control", "no-store");
  next();
});

router.use(devCurrentUser);

// Every signed-in role has a dashboard; it only ever shows that user's own view
router.get("/", (req, res, next) => {
  if (!req.user) {
    return res.status(401).json({
      code: "UNAUTHENTICATED",
      message: "You need to be signed in to see your dashboard.",
    });
  }

  return next();
}, getMyDashboard);

export default router;
