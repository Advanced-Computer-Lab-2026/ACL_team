import {
  SlotChangeError,
  createSlotChangeRequest,
  getSlotChangeOptions,
  listMySlotChangeRequests,
  withdrawSlotChangeRequest,
} from "../services/slotChangeRequestService.js";
import {
  getSlotChangeRequestDetail,
  listSlotChangeRequests,
  slotChangeFilterOptions,
  resolveSlotChangeRequest,
} from "../services/staffSlotChangeService.js";

function sendError(res, error, label) {
  if (error instanceof SlotChangeError) {
    return res.status(error.status).json({ code: error.code, message: error.message });
  }

  console.error(`${label}:`, error);

  return res.status(500).json({ code: "SERVER_ERROR", message: "The slot-change request could not be processed." });
}

// GET /api/slot-change-requests/options
export async function showOptions(req, res) {
  try {
    return res.status(200).json(await getSlotChangeOptions(req.user));
  } catch (error) {
    return sendError(res, error, "showOptions");
  }
}

// POST /api/slot-change-requests   { slotId, note? }   (Requirement 40)
export async function submitRequest(req, res) {
  try {
    const request = await createSlotChangeRequest(req.user, req.body);

    return res.status(201).json({ message: "Your slot-change request was sent to your advisor.", request });
  } catch (error) {
    return sendError(res, error, "submitRequest");
  }
}

// GET /api/slot-change-requests/mine   (Requirement 41)
export async function showMyRequests(req, res) {
  try {
    return res.status(200).json({ requests: await listMySlotChangeRequests(req.user) });
  } catch (error) {
    return sendError(res, error, "showMyRequests");
  }
}

// POST /api/slot-change-requests/:id/withdraw   (Requirement 42)
export async function withdrawRequest(req, res) {
  try {
    const request = await withdrawSlotChangeRequest(req.user, req.params.id);

    return res.status(200).json({ message: "Your request was withdrawn.", request });
  } catch (error) {
    return sendError(res, error, "withdrawRequest");
  }
}

/* ----------------------------------------------------------- Advisor / Coordinator (Reqs 43-46) */

// GET /api/slot-change-requests/staff?q=&status=&advisorId=&courseId=&from=&to=
export async function staffList(req, res) {
  try {
    return res.status(200).json(await listSlotChangeRequests(req.user, req.query));
  } catch (error) {
    return sendError(res, error, "staffList");
  }
}

// GET /api/slot-change-requests/staff/filters
export async function staffFilters(req, res) {
  try {
    return res.status(200).json(await slotChangeFilterOptions(req.user));
  } catch (error) {
    return sendError(res, error, "staffFilters");
  }
}

// GET /api/slot-change-requests/staff/:id
export async function staffDetail(req, res) {
  try {
    return res.status(200).json({ request: await getSlotChangeRequestDetail(req.user, req.params.id) });
  } catch (error) {
    return sendError(res, error, "staffDetail");
  }
}

// POST /api/slot-change-requests/:id/resolve
export async function resolveRequest(req, res) {
  try {
    const result = await resolveSlotChangeRequest(req.user, req.params.id, req.body);
    return res.status(200).json({ message: "The slot-change request was resolved successfully.", ...result });
  } catch (error) {
    return sendError(res, error, "resolveRequest");
  }
}
