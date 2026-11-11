import { Router } from "express";

import {
  getMyFinancialRecords,
  getMyPaymentDocument,
} from "../controllers/extraHoursFinancialRecordController.js";
import devCurrentUser from "../middleware/devCurrentUser.js";

const router = Router();

router.use((req, res, next) => {
  res.set("Cache-Control", "no-store");
  next();
});

// Same stand-in for login that the wallet uses. Once a token is present,
// authenticate() has already set req.user and this middleware does nothing.
router.use(devCurrentUser);

function requireAdvisingStudent(req, res, next) {
  if (!req.user) {
    return res.status(401).json({
      error: {
        code: "UNAUTHENTICATED",
        message: "You need to be signed in to view your extra-hours history.",
      },
    });
  }

  if (req.user.role !== "student" || req.user.studentType !== "advising") {
    return res.status(403).json({
      error: {
        code: "FORBIDDEN",
        message: "Only advising students can view their extra-hours history.",
      },
    });
  }

  return next();
}

// Req 97: the signed-in advising student sees only their own history.
router.get("/", requireAdvisingStudent, getMyFinancialRecords);

// Req 94: one receipt or deferred confirmation for the signed-in student.
router.get("/:id", requireAdvisingStudent, getMyPaymentDocument);

export default router;
