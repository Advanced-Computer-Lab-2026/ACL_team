import {
  SlotChangeError,
  createSlotChangeRequest,
  getSlotChangeOptions,
  listMySlotChangeRequests,
  withdrawSlotChangeRequest,
} from "../services/slotChangeRequestService.js";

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
