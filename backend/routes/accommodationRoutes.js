import { Router } from "express";
import multer from "multer";

import requireRole from "../middleware/requireRole.js";
import * as service from "../services/accommodationService.js";

/* Special arrangements for medical reasons (accessibility feature, step 2). */
const router = Router();
const student = requireRole("student");
const reviewer = requireRole("advisor", "coordinator");
const anyone = requireRole("student", "advisor", "coordinator");
const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 4 * 1024 * 1024 } });

const handle = (work) => async (req, res) => {
  try {
    return res.json(await work(req));
  } catch (error) {
    if (error instanceof service.AccommodationError) return res.status(error.status).json({ error: { code: error.code, message: error.message } });
    if (error?.code === "LIMIT_FILE_SIZE") return res.status(400).json({ error: { code: "FILE_TOO_BIG", message: "The file must be 3 MB or smaller." } });
    console.error("Accommodation error:", error);
    return res.status(500).json({ error: { code: "INTERNAL_SERVER_ERROR", message: "An unexpected error occurred." } });
  }
};

router.get("/options", anyone, handle(async () => service.options()));
router.post("/", student, upload.single("evidence"), handle(async (req) => service.submit(req.user, req.body, req.file)));
router.get("/mine", student, handle(async (req) => ({ requests: await service.listMine(req.user) })));
router.post("/:id/cancel", student, handle(async (req) => service.cancel(req.user, req.params.id)));
router.get("/review", reviewer, handle(async (req) => ({ requests: await service.listForReview(req.user, String(req.query.scope ?? "pending")) })));
router.post("/:id/analyze", reviewer, handle(async (req) => service.analyze(req.user, req.params.id, { force: req.body?.force === true })));
router.post("/:id/decision", reviewer, handle(async (req) => service.decide(req.user, req.params.id, req.body ?? {})));
router.get("/:id/evidence", anyone, async (req, res) => {
  try {
    const f = await service.evidenceFor(req.user, req.params.id);
    res.setHeader("Content-Type", f.mime);
    res.setHeader("Content-Disposition", `inline; filename="${encodeURIComponent(f.name)}"`);
    res.setHeader("Cache-Control", "private, no-store");
    return res.send(f.data);
  } catch (error) {
    if (error instanceof service.AccommodationError) return res.status(error.status).json({ error: { code: error.code, message: error.message } });
    return res.status(500).json({ error: { code: "INTERNAL_SERVER_ERROR", message: "An unexpected error occurred." } });
  }
});
router.get("/:id", anyone, handle(async (req) => service.getOne(req.user, req.params.id)));

export default router;
