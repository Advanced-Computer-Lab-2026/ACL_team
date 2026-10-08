import {
  SchedulingPreferenceError,
  getMyPreferences,
  saveMyPreferences,
  getStudentPreferences,
} from "../services/schedulingPreferenceService.js";
import User from "../models/User.js";
import SchedulingPreference from "../models/SchedulingPreference.js";
import { notifyMany } from "../services/notificationService.js";

function handleError(res, error) {
  if (error instanceof SchedulingPreferenceError) {
    return res.status(error.status).json({
      error: {
        code: error.code,
        message: error.message,
      },
    });
  }

  if (error.name === "ValidationError" || error.name === "CastError") {
    return res.status(400).json({
      error: {
        code: "INVALID_PREFERENCES",
        message: error.message,
      },
    });
  }

  console.error("Scheduling preference error:", error);

  return res.status(500).json({
    error: {
      code: "INTERNAL_SERVER_ERROR",
      message: "An unexpected error occurred.",
    },
  });
}

// Tell the student's advisor and all coordinators that preferences were
// submitted. Never throws: a notification problem must not fail the save.
async function notifyPreferencesSubmitted(student, preferences) {
  try {
    const [studentDoc, coordinators] = await Promise.all([
      User.findById(student._id).select("assignedAdvisor").lean(),
      User.find({ role: "coordinator", active: true }).select("_id").lean(),
    ]);

    const advisor = studentDoc?.assignedAdvisor;
    const advisorId = advisor?._id || advisor;

    // De-duplicate recipients (as strings) in case roles overlap
    const recipients = [
      ...new Set(
        [advisorId, ...coordinators.map((c) => c._id)]
          .filter(Boolean)
          .map(String)
      ),
    ];

    if (recipients.length === 0) return;

    // createdAt === updatedAt only on the very first submission
    const isFirst =
      preferences?.createdAt &&
      preferences?.updatedAt &&
      new Date(preferences.createdAt).getTime() ===
        new Date(preferences.updatedAt).getTime();

    const name = student.fullName || "A student";
    const idText = student.studentId ? ` (${student.studentId})` : "";

    await notifyMany(recipients, {
      title: isFirst ? "Scheduling preferences submitted" : "Scheduling preferences updated",
      message: `${name}${idText} ${isFirst ? "submitted" : "updated"} their scheduling preferences.`,
      type: "schedulingPreferencesSubmitted",
      link: `/students/${student._id}/preferences`,
    });
  } catch (error) {
    console.error("Failed to send preference notifications:", error.message);
  }
}

export async function getMySchedulingPreferences(req, res) {
  try {
    const result = await getMyPreferences(
      req.user._id,
      req.params.termId
    );

    return res.json(result);
  } catch (error) {
    return handleError(res, error);
  }
}

export async function saveMySchedulingPreferences(req, res) {
  try {
    const preferences = await saveMyPreferences({
      studentId: req.user._id,
      termId: req.params.termId,
      body: req.body,
    });

    // Fire and forget: the student gets their response without waiting
    notifyPreferencesSubmitted(req.user, preferences);

    return res.json({
      message: "Scheduling preferences saved successfully.",
      preferences,
    });
  } catch (error) {
    return handleError(res, error);
  }
}

export async function getStudentSchedulingPreferences(req, res) {
  try {
    const result = await getStudentPreferences({
      viewer: req.user,
      studentId: req.params.studentId,
      termId: req.params.termId,
    });

    return res.json(result);
  } catch (error) {
    return handleError(res, error);
  }
}

// Advisor: their assigned advising students. Coordinator: all advising students.
// Each row says whether the student has submitted preferences for the term.
export async function getPreferencesOverview(req, res) {
  try {
    const filter = { role: "student", studentType: "advising", active: true };
    if (req.user.role === "advisor") {
      filter.assignedAdvisor = req.user._id;
    }

    const students = await User.find(filter)
      .select("fullName email studentId")
      .sort({ fullName: 1 })
      .lean();

    const preferences = await SchedulingPreference.find({
      term: req.params.termId,
      student: { $in: students.map((s) => s._id) },
    })
      .select("student updatedAt")
      .lean();

    const byStudent = new Map(preferences.map((p) => [String(p.student), p]));

    return res.json({
      students: students.map((s) => {
        const pref = byStudent.get(String(s._id));
        return {
          id: s._id,
          fullName: s.fullName,
          email: s.email,
          studentId: s.studentId,
          submitted: Boolean(pref),
          updatedAt: pref ? pref.updatedAt : null,
        };
      }),
    });
  } catch (error) {
    return handleError(res, error);
  }
}