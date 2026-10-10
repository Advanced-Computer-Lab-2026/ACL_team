import AcademicTerm from "../models/AcademicTerm.js";
import StudentSchedule from "../models/StudentSchedule.js";
import {
  findCurrentTerm,
  findStudentByStudentId,
  findStudentSchedule,
  termLabel,
  toScheduleResponse,
} from "../services/weeklyScheduleService.js";
import {
  canAccessStudent,
  isScheduleVisibleTo,
} from "../utils/scheduleVisibility.js";

// GUC student IDs, e.g. 64-12345
const STUDENT_ID_PATTERN = /^\d{2}-\d{4,5}$/;

function sendError(res, status, code, message) {
  return res.status(status).json({ code, message });
}

async function sendWeeklySchedule(req, res, studentId) {
  const viewer = req.user;

  // Students are rejected before the lookup so other IDs cannot be probed
  if (viewer.role === "student" && viewer.studentId !== studentId) {
    return sendError(
      res,
      403,
      "FORBIDDEN",
      "You can only view your own schedule."
    );
  }

  const student = await findStudentByStudentId(studentId);

  if (!student) {
    return sendError(
      res,
      404,
      "STUDENT_NOT_FOUND",
      `No student with ID ${studentId} was found.`
    );
  }

  if (!canAccessStudent(viewer, student)) {
    return sendError(
      res,
      403,
      "FORBIDDEN",
      "You do not have permission to view this student's schedule."
    );
  }

  const term = await findCurrentTerm();

  if (!term) {
    // The student may already be assigned to a term that has not started yet
    const upcoming = await StudentSchedule.find({ student: student._id }).select("term").lean();
    const startsLater = await AcademicTerm.findOne({
      _id: { $in: upcoming.map((row) => row.term) },
      termStart: { $gt: new Date() },
    })
      .sort({ termStart: 1 })
      .select("academicYear season termStart")
      .lean();

    if (startsLater) {
      const own = viewer.role === "student";
      return sendError(
        res,
        404,
        "TERM_NOT_STARTED",
        `${own ? "Your" : `${student.fullName}'s`} schedule for ${termLabel(startsLater)} is assigned. It appears when the term starts on ${new Date(startsLater.termStart).toLocaleString("en-GB", {
          timeZone: "Africa/Cairo",
          dateStyle: "medium",
          timeStyle: "short",
        })} (Cairo time).`
      );
    }

    return sendError(
      res,
      404,
      "NO_CURRENT_TERM",
      "There is no academic term in progress right now."
    );
  }

  const schedule = await findStudentSchedule(student._id, term._id);
  const isOwnSchedule = viewer.role === "student";

  if (!schedule) {
    return sendError(
      res,
      404,
      "NO_SCHEDULE",
      isOwnSchedule
        ? `You do not have a schedule for ${termLabel(term)} yet.`
        : `${student.fullName} does not have a schedule for ${termLabel(term)}.`
    );
  }

  if (!isScheduleVisibleTo(viewer, schedule)) {
    return sendError(
      res,
      404,
      "SCHEDULE_NOT_READY",
      isOwnSchedule
        ? `Your ${termLabel(term)} schedule is still being prepared. You will be able to view it once it is ready for your review.`
        : `${student.fullName}'s ${termLabel(term)} schedule has not been started yet.`
    );
  }

  return res.json(toScheduleResponse({ student, term, schedule }));
}

export async function getMySchedule(req, res) {
  try {
    if (req.user.role !== "student") {
      return sendError(
        res,
        403,
        "NOT_A_STUDENT",
        "Only students have their own schedule. Enter a student ID to view a student's schedule."
      );
    }

    return await sendWeeklySchedule(req, res, req.user.studentId);
  } catch (error) {
    console.error("Failed to load weekly schedule:", error);
    return sendError(res, 500, "SERVER_ERROR", "The schedule could not be loaded.");
  }
}

export async function getStudentSchedule(req, res) {
  try {
    const { studentId } = req.params;

    if (!STUDENT_ID_PATTERN.test(studentId)) {
      return sendError(
        res,
        400,
        "INVALID_STUDENT_ID",
        "Student IDs look like 64-12345."
      );
    }

    return await sendWeeklySchedule(req, res, studentId);
  } catch (error) {
    console.error("Failed to load weekly schedule:", error);
    return sendError(res, 500, "SERVER_ERROR", "The schedule could not be loaded.");
  }
}
