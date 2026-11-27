import express from "express";

import {
  changeAccountStatus,
  getStudentDetails,
  listStudents,
} from "../controllers/studentDirectoryController.js";

import requireRole from "../middleware/requireRole.js";

const router = express.Router();


router.get(
  "/students",
  requireRole("coordinator", "administrator"),
  listStudents
);

// An advisor may open any advising student (Req 53); the service refuses normal students
router.get(
  "/students/:studentId",
  requireRole("coordinator", "administrator", "advisor"),
  getStudentDetails
);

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