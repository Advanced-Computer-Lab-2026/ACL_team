import express from "express";

import { login } from "../controllers/authController.js";

const router = express.Router();

// Requirement 1: there is no sign-up; accounts already exist in the database
router.post("/login", login);

// Requirement 3: logging out only discards the token on the frontend, so
// there is no logout route

export default router;
