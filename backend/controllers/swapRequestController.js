import { EligibleSwapGroupsError } from "../services/eligibleSwapGroupsService.js";
import {
  SwapRequestError,
  completeSwapRequest,
  createSwapRequest,
  getSwapOverview,
  listCompletableSwapRequests,
  listMySwapRequests,
  withdrawSwapRequest,
} from "../services/swapRequestService.js";

// Member 7 - Requirements 35-39 (whole-schedule swaps)

function sendError(res, error, label) {
  if (error instanceof SwapRequestError || error instanceof EligibleSwapGroupsError) {
    return res.status(error.status).json({ code: error.code, message: error.message });
  }

  console.error(`${label}:`, error);

  return res.status(500).json({ code: "SERVER_ERROR", message: "The swap request could not be processed." });
}

// GET /api/swap-requests/overview   current group, schedule, eligible groups, open request
export async function showOverview(req, res) {
  try {
    return res.status(200).json(await getSwapOverview(req.user));
  } catch (error) {
    return sendError(res, error, "showOverview");
  }
}

// POST /api/swap-requests   { desiredTemplateIds: [...] }   (Requirement 35)
export async function submitSwapRequest(req, res) {
  try {
    const request = await createSwapRequest(req.user, req.body);

    return res.status(201).json({ message: "Your swap request is now open.", request });
  } catch (error) {
    return sendError(res, error, "submitSwapRequest");
  }
}

// GET /api/swap-requests/open   (Requirement 36)
export async function showCompletableRequests(req, res) {
  try {
    return res.status(200).json(await listCompletableSwapRequests(req.user));
  } catch (error) {
    return sendError(res, error, "showCompletableRequests");
  }
}

// POST /api/swap-requests/:id/complete   (Requirement 37)
export async function completeRequest(req, res) {
  try {
    const result = await completeSwapRequest(req.user, req.params.id);

    return res.status(200).json({
      message: result.newGroup
        ? `Swap completed. You are now in ${result.newGroup.label}.`
        : "Swap completed.",
      result,
    });
  } catch (error) {
    return sendError(res, error, "completeRequest");
  }
}

// GET /api/swap-requests/mine   (Requirement 38)
export async function showMyRequests(req, res) {
  try {
    return res.status(200).json({ requests: await listMySwapRequests(req.user) });
  } catch (error) {
    return sendError(res, error, "showMyRequests");
  }
}

// POST /api/swap-requests/:id/withdraw   (Requirement 39)
export async function withdrawRequest(req, res) {
  try {
    const request = await withdrawSwapRequest(req.user, req.params.id);

    return res.status(200).json({ message: "Your swap request was withdrawn.", request });
  } catch (error) {
    return sendError(res, error, "withdrawRequest");
  }
}
