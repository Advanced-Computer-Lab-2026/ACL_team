import { Router } from "express";

import devCurrentUser from "../middleware/devCurrentUser.js";
import { getMyWallet } from "../controllers/walletController.js";

const router = Router();

router.use((req, res, next) => {
  res.set("Cache-Control", "no-store");
  next();
});

function requireAdvisingStudent(req, res, next) {
  if (!req.user) {
    return res.status(401).json({
      code: "UNAUTHENTICATED",
      message: "You need to be signed in to view your wallet.",
    });
  }

  if (req.user.role !== "student" || req.user.studentType !== "advising") {
    return res.status(403).json({
      code: "FORBIDDEN",
      message: "Only advising students can view a wallet.",
    });
  }

  return next();
}

router.use(devCurrentUser);
router.get("/", requireAdvisingStudent, getMyWallet);

export default router;
