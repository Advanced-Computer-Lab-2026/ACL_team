// backend/controllers/currentTermController.js
import AcademicTerm from "../models/AcademicTerm.js";

// GET /api/current-term  (any signed-in user)
// "Current" = the term whose dates include today. If none does (between terms),
// fall back to the next upcoming term, then the most recent one.
export async function getCurrentTerm(req, res) {
  try {
    const now = new Date();

    const term =
      (await AcademicTerm.findOne({ termStart: { $lte: now }, termEnd: { $gte: now } }).sort({ termStart: -1 })) ||
      (await AcademicTerm.findOne({ termStart: { $gt: now } }).sort({ termStart: 1 })) ||
      (await AcademicTerm.findOne().sort({ termEnd: -1 }));

    if (!term) {
      return res.status(404).json({
        error: { code: "NO_TERM", message: "No academic term has been set up yet." },
      });
    }

    return res.json({
      term: {
        _id: term._id,
        academicYear: term.academicYear,
        season: term.season,
        advisingDeadline: term.advisingDeadline,
        advisingDeadlinePassed: term.isPastDeadline("advising"),
      },
    });
  } catch (error) {
    console.error("Current term error:", error);
    return res.status(500).json({
      error: { code: "INTERNAL_SERVER_ERROR", message: "An unexpected error occurred." },
    });
  }
}