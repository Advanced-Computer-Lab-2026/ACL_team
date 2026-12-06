import { Router } from "express";

import requireRole from "../middleware/requireRole.js";
import * as service from "../services/documentConfigService.js";
import * as requests from "../services/documentRequestService.js";
import { catalogueEntryFor, catalogueFor } from "../services/documentEligibilityService.js";

/*
| Verifiable Official Documents (Milestone 3, feature 4), step 1.
| The Administrator configures document types and templates. Everyone else can only see the types that are active.
*/
const router = Router();
const admin = requireRole("administrator");
const anyone = requireRole("student", "advisor", "coordinator", "administrator");

function handleError(res, error) {
  if (error instanceof service.DocumentError) {
    return res.status(error.status).json({ error: { code: error.code, message: error.message, ...(error.reasons ? { reasons: error.reasons } : {}) } });
  }
  console.error("Documents error:", error);
  return res.status(500).json({ error: { code: "INTERNAL_SERVER_ERROR", message: "An unexpected error occurred." } });
}

const handle = (work, status = 200) => async (req, res) => {
  try {
    return res.status(status).json(await work(req));
  } catch (error) {
    return handleError(res, error);
  }
};

router.use((req, res, next) => {
  res.set("Cache-Control", "no-store");
  next();
});

router.get("/meta", admin, handle(async () => service.configMeta()));
router.get("/events", admin, handle(async (req) => ({ events: await service.listEvents(req.query) })));

// What a student can ask for, and whether they qualify (step 2)
router.get("/catalogue", requireRole("student"), handle(async (req) => ({ documents: await catalogueFor(req.user) })));

router.get("/catalogue/:key", requireRole("student"), handle(async (req) => {
  const document = await catalogueEntryFor(req.user, req.params.key);
  if (!document) throw new service.DocumentError(404, "TYPE_NOT_FOUND", "That document is not available.");
  return { document };
}));

// Asking for a document and following the request (step 3)
router.post("/requests", requireRole("student"), handle(async (req) => requests.submitRequest(req.user, req.body), 201));
router.get("/requests/:id", requireRole("student"), handle(async (req) => ({ request: await requests.getMyRequest(req.user, req.params.id) })));
router.post("/requests/:id/cancel", requireRole("student"), handle(async (req) => ({ request: await requests.cancelUnpaid(req.user, req.params.id) })));
router.get("/requests", requireRole("student"), handle(async (req) => ({ requests: await requests.listMyRequests(req.user) })));

router.get("/types", anyone, handle(async (req) => ({ types: await service.listTypes(req.user) })));
router.post("/types", admin, handle(async (req) => ({ type: await service.createType(req.user, req.body) }), 201));
router.patch("/types/:id", admin, handle(async (req) => ({ type: await service.updateType(req.user, req.params.id, req.body) })));
router.post("/types/:id/activate", admin, handle(async (req) => ({ type: await service.setTypeActive(req.user, req.params.id, true) })));
router.post("/types/:id/deactivate", admin, handle(async (req) => ({ type: await service.setTypeActive(req.user, req.params.id, false) })));

router.get("/templates", admin, handle(async () => ({ templates: await service.listTemplates() })));
router.get("/templates/:key/versions", admin, handle(async (req) => ({ versions: await service.listTemplateVersions(req.params.key) })));
router.post("/templates/:key", admin, handle(async (req) => service.saveTemplate(req.user, req.params.key, req.body), 201));

export default router;
