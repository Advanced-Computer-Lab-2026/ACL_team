import express from "express";

import {
  changeAccountStatus,
  getStudentDetails,
  listStudents,
} from "../controllers/studentDirectoryController.js";

import devCurrentUser from "../middleware/devCurrentUser.js";
import requireRole from "../middleware/requireRole.js";

const router = express.Router();

router.use(devCurrentUser);

router.get(
  "/students",
  requireRole("coordinator", "administrator"),
  listStudents
);

router.get(
  "/students/:studentId",
  requireRole("coordinator", "administrator"),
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