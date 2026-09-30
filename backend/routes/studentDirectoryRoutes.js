import express from "express";

import {
  changeAccountStatus,
  getStudentDetails,
  listStudents,
} from "../controllers/studentDirectoryController.js";

import { devCurrentUser } from "../middleware/devCurrentUser.js";

const router = express.Router();

// All student-directory routes require a logged-in development user.
router.use(devCurrentUser);

// Coordinator and administrator can view the student directory.
router.get("/students", listStudents);

// Coordinator and administrator can view one student's details.
router.get("/students/:studentId", getStudentDetails);

// Only administrator should be allowed to activate/deactivate accounts.
// The role check is done from req.user, never from the frontend request.
router.patch(
  "/users/:userId/account-status",
  (req, res, next) => {
    if (req.user?.role !== "administrator") {
      return res.status(403).json({
        error: {
          code: "ADMINISTRATOR_ONLY",
          message: "Only an administrator can change account status.",
        },
      });
    }

    next();
  },
  changeAccountStatus
);

export default router;