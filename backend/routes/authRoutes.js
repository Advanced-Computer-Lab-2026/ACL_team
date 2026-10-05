import express from "express";

import {
  forgotPassword,
  login,
  me,
  resetPasswordWithCode,
} from "../controllers/authController.js";
import authenticate from "../middleware/authenticate.js";
import requireRole from "../middleware/requireRole.js";

const router = express.Router();

// Requirement 1: there is no sign-up; accounts already exist in the database
router.post("/login", login);

// Requirement 2: reset a forgotten password with a one-time password sent by
// email. Both steps work without being logged in.
router.post("/forgot-password", forgotPassword);
router.post("/reset-password", resetPasswordWithCode);

// Requirement 3: logging out only discards the token on the frontend, so
// there is no logout route

// Requirement 4: the logged-in user's own profile. /api/auth is mounted before
// the global authenticate in server.js, so it is applied here explicitly.
router.get("/me", authenticate, requireRole(), me);

export default router;
