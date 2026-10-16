import { Router } from "express";

import { getFinancialRecords } from "../controllers/extraHoursFinancialRecordController.js";
import requireRole from "../middleware/requireRole.js";

const router = Router();

router.use((req, res, next) => {
  res.set("Cache-Control", "no-store");
  next();
});

// Req 98, 99 and 100: coordinators and administrators list, search and filter records.
router.get(
  "/",
  requireRole("coordinator", "administrator"),
  getFinancialRecords
);

export default router;
