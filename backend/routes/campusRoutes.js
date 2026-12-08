import { Router } from "express";

import { CampusError, compareRoutes, getCampus } from "../services/campusService.js";

/* The campus map and walking routes (accessibility feature). Any logged-in user may look at the map. */
const router = Router();

const handle = (work) => async (req, res) => {
  try {
    return res.json(await work(req));
  } catch (error) {
    if (error instanceof CampusError) return res.status(error.status).json({ error: { code: error.code, message: error.message } });
    console.error("Campus error:", error);
    return res.status(500).json({ error: { code: "INTERNAL_SERVER_ERROR", message: "An unexpected error occurred." } });
  }
};

router.get("/map", handle(async () => getCampus()));
router.get("/route", handle(async (req) => compareRoutes(String(req.query.from ?? ""), String(req.query.to ?? ""))));

export default router;
