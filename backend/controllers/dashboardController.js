import { getDashboard } from "../services/dashboardService.js";

// GET /api/dashboard: the signed-in user's dashboard numbers, shaped for their role
export async function getMyDashboard(req, res) {
  try {
    return res.json(await getDashboard(req.user));
  } catch (error) {
    console.error("Dashboard error:", error);

    return res.status(500).json({
      code: "DASHBOARD_FAILED",
      message: "The dashboard could not be loaded.",
    });
  }
}
