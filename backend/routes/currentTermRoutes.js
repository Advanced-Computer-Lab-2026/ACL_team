// backend/routes/currentTermRoutes.js
import { Router } from "express";
import { getCurrentTerm } from "../controllers/currentTermController.js";

const router = Router();

// req.user is set by the global authenticate middleware (see server.js)
router.get(
  "/",
  (req, res, next) => {
    if (!req.user) {
      return res.status(401).json({
        error: { code: "UNAUTHENTICATED", message: "You need to be signed in." },
      });
    }
    next();
  },
  getCurrentTerm
);

export default router;