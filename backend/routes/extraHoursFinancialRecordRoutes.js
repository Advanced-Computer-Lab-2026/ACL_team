import { Router } from "express";

import {
  exportFinancialRecords,
  getFinancialRecord,
  getFinancialRecords,
} from "../controllers/extraHoursFinancialRecordController.js";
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

// Req 127. Registered before /:id so "export" is not read as a record id.
router.get(
  "/export",
  requireRole("coordinator", "administrator"),
  exportFinancialRecords
);

// Req 101: one record by id. List search and filters are not applied here.
router.get(
  "/:id",
  requireRole("coordinator", "administrator"),
  getFinancialRecord
);

export default router;
