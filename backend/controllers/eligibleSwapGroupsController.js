import {
  EligibleSwapGroupsError,
  getEligibleSwapGroups,
} from "../services/eligibleSwapGroupsService.js";

export async function getMyEligibleSwapGroups(req, res) {
  try {
    const result = await getEligibleSwapGroups(req.user._id);
    return res.json(result);
  } catch (error) {
    if (error instanceof EligibleSwapGroupsError) {
      return res.status(error.status).json({
        code: error.code,
        message: error.message,
      });
    }

    console.error("Failed to load eligible swap groups:", error);
    return res.status(500).json({
      code: "SERVER_ERROR",
      message: "Eligible swap groups could not be loaded.",
    });
  }
}
