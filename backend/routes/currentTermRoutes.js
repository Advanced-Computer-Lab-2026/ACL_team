// backend/routes/currentTermRoutes.js
import { Router } from "express";
import devCurrentUser from "../middleware/devCurrentUser.js";
import { getCurrentTerm } from "../controllers/currentTermController.js";

const router = Router();

router.use(devCurrentUser); // swap for the real `protect` once login is merged

router.get("/", (req, res, next) => {
  if (!req.user) {
    return res.status(401).json({
      error: { code: "UNAUTHENTICATED", message: "You need to be signed in." },
    });
  }
  next();
}, getCurrentTerm);

export default router;