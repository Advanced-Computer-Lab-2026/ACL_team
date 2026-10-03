import express from "express";

import { login, me } from "../controllers/authController.js";
import authenticate from "../middleware/authenticate.js";
import requireRole from "../middleware/requireRole.js";

const router = express.Router();

// Requirement 1: there is no sign-up; accounts already exist in the database
router.post("/login", login);

// Requirement 3: logging out only discards the token on the frontend, so
// there is no logout route

// Requirement 4: the logged-in user's own profile. /api/auth is mounted before
// the global authenticate in server.js, so it is applied here explicitly.
router.get("/me", authenticate, requireRole(), me);

export default router;
