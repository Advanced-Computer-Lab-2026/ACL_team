import { Router } from "express";

import { getFinancialRecords } from "../controllers/extraHoursFinancialRecordController.js";
import requireRole from "../middleware/requireRole.js";

const router = Router();

router.use((req, res, next) => {
  res.set("Cache-Control", "no-store");
  next();
});

// Req 98: coordinators and administrators see every extra-hours financial record.
router.get(
  "/",
  requireRole("coordinator", "administrator"),
  getFinancialRecords
);

export default router;
