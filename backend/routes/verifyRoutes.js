import { Router } from "express";

import { verifyDocument } from "../services/documentIssueService.js";

/*
| The public check behind the QR code on every official document. No login: anyone holding a printout can use it.
| It answers only with what the document's type allows, and it is rate limited so it cannot be used to guess codes.
*/
const router = Router();
const hits = new Map();
const LIMIT = 40;

router.get("/:code", async (req, res) => {
  const now = Date.now();
  const recent = (hits.get(req.ip) ?? []).filter((t) => now - t < 60_000);
  recent.push(now);
  hits.set(req.ip, recent);
  if (recent.length > LIMIT) return res.status(429).json({ error: { code: "TOO_MANY_CHECKS", message: "Too many checks. Wait a minute and try again." } });
  try {
    res.set("Cache-Control", "no-store");
    return res.json(await verifyDocument(req.params.code));
  } catch (error) {
    console.error("Verify error:", error);
    return res.status(500).json({ error: { code: "INTERNAL_SERVER_ERROR", message: "The check could not be done. Try again." } });
  }
});

export default router;
