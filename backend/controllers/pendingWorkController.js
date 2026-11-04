import { getPendingWork } from "../services/pendingWorkService.js";

// GET /api/pending-work - read only; statuses are never written from here
export async function showPendingWork(req, res) {
  try {
    return res.status(200).json(await getPendingWork());
  } catch (error) {
    console.error("showPendingWork:", error);

    return res.status(500).json({
      error: { code: "PENDING_WORK_FAILED", message: "The pending-work dashboard could not be loaded." },
    });
  }
}
