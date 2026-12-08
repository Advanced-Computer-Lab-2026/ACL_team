import { Router } from "express";

import requireRole from "../middleware/requireRole.js";
import { CampusError } from "../services/campusService.js";
import { agentCard, choosePlan } from "../services/agents.js";
import { AiUnavailableError } from "../services/aiService.js";
import { buildPlans, cancelCross, crossPlan, scheduleCheck, startCross } from "../services/accessibilityService.js";

/* Walking-time checks for a student's schedule (accessibility feature, step 3). */
const router = Router();
const people = requireRole("student", "advisor", "coordinator", "administrator");

const handle = (work) => async (req, res) => {
  try {
    return res.json(await work(req));
  } catch (error) {
    if (error instanceof CampusError) return res.status(error.status).json({ error: { code: error.code, message: error.message } });
    console.error("Accessibility error:", error);
    return res.status(500).json({ error: { code: "INTERNAL_SERVER_ERROR", message: "An unexpected error occurred." } });
  }
};
const who = (req) => (req.query.student ? String(req.query.student) : "");

router.get("/schedule-check", people, handle((req) => scheduleCheck(req.user, who(req), req.query.mode ? String(req.query.mode) : "")));

// Step 6: attend another group of the same course with the same instructor while the arrangement lasts
router.get("/cross", people, handle((req) => crossPlan(req.user, who(req))));
router.post("/cross", requireRole("student"), handle((req) => startCross(req.user, req.body ?? {})));
router.post("/cross/:id/cancel", people, handle((req) => cancelCross(req.user, req.params.id)));

// Kairos: the most convenient schedule of a student, for advisors and the Coordinator. The plans are worked out by the server; Kairos chooses and explains.
router.get("/plan", requireRole("advisor", "coordinator", "administrator"), handle(async (req) => {
  const built = await buildPlans(req.user, who(req));
  const agent = agentCard("kairos", req.user);
  if (!built.plans.length) return { agent, ...built, usedAgent: false, best: null, reason: "" };
  let verdict = { best: 0, reason: "", headlines: built.plans.map((p) => p.label) };
  let usedAgent = true;
  try {
    verdict = await choosePlan({ needsStepFree: built.needsStepFree, current: built.before, plans: built.plans.map((p, i) => ({ index: i, label: p.label, changes: p.changes.length, after: p.after })) });
  } catch (error) {
    if (!(error instanceof AiUnavailableError)) throw error;
    usedAgent = false;
    built.plans.sort((a, b) => a.after.problems - b.after.problems || a.after.idleMinutes - b.after.idleMinutes);
  }
  built.plans.forEach((p, i) => { p.headline = verdict.headlines[i] || p.label; delete p.sig; });
  return { agent, ...built, usedAgent, best: verdict.best, reason: verdict.reason };
}));

export default router;
