import mongoose from "mongoose";
import ScheduleHistory, {
  SCHEDULE_HISTORY_ACTIONS,
} from "../models/ScheduleHistory.js";

const MAX_ROWS = 500;

// Makes user-typed search text safe to use inside a regular expression
const escapeRegex = (text) => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/*
| Builds the aggregation shared by the list (Req 123, 124, 125) and the export
| (Req 126), so the export always matches exactly what the page displays.
|
| Query parameters (all optional):
|   student  a student's User _id (their own history, for the advising details page)
|   action   Processed | Reopened                      (Req 124)
|   from     YYYY-MM-DD, start of date range           (Req 124)
|   to       YYYY-MM-DD, end of date range, inclusive  (Req 124)
|   q        student ID, or staff name or email        (Req 125)
*/
function buildPipeline(query) {
  const { student, action, from, to, q } = query;
  const match = {};

  if (student) {
    if (!mongoose.isValidObjectId(student)) {
      return { error: "Invalid student id." };
    }
    match.student = new mongoose.Types.ObjectId(student);
  }

  if (action) {
    if (!SCHEDULE_HISTORY_ACTIONS.includes(action)) {
      return { error: "Action must be Processed or Reopened." };
    }
    match.action = action;
  }

  if (from || to) {
    match.createdAt = {};

    if (from) {
      const start = new Date(from);
      if (Number.isNaN(start.getTime())) {
        return { error: "Invalid 'from' date." };
      }
      match.createdAt.$gte = start;
    }

    if (to) {
      const end = new Date(to);
      if (Number.isNaN(end.getTime())) {
        return { error: "Invalid 'to' date." };
      }
      end.setUTCHours(23, 59, 59, 999); // include the whole last day
      match.createdAt.$lte = end;
    }

    if (from && to && match.createdAt.$gte > match.createdAt.$lte) {
      return { error: "'from' must not be after 'to'." };
    }
  }

  const pipeline = [
    { $match: match },
    {
      $lookup: {
        from: "users",
        localField: "student",
        foreignField: "_id",
        as: "student",
      },
    },
    { $unwind: "$student" },
    // The history covers advising students only
    { $match: { "student.studentType": "advising" } },
    {
      $lookup: {
        from: "users",
        localField: "performedBy",
        foreignField: "_id",
        as: "staff",
      },
    },
    { $unwind: "$staff" },
  ];

  if (q && q.trim()) {
    const regex = new RegExp(escapeRegex(q.trim()), "i");
    pipeline.push({
      $match: {
        $or: [
          { "student.studentId": regex },
          { "staff.fullName": regex },
          { "staff.email": regex },
        ],
      },
    });
  }

  pipeline.push(
    { $sort: { createdAt: -1 } },
    {
      $project: {
        _id: 1,
        action: 1,
        scheduleVersion: 1,
        reason: 1,
        createdAt: 1,
        studentId: "$student.studentId",
        studentName: "$student.fullName",
        staffName: "$staff.fullName",
        staffEmail: "$staff.email",
        staffRole: "$staff.role",
      },
    }
  );

  return { pipeline };
}

// GET /api/schedule-history
// Req 123 (view), 124 (filter), 125 (search)
export async function listHistory(req, res) {
  try {
    const { pipeline, error } = buildPipeline(req.query);
    if (error) {
      return res.status(400).json({ message: error });
    }

    const entries = await ScheduleHistory.aggregate([
      ...pipeline,
      { $limit: MAX_ROWS },
    ]);

    return res.json({ entries });
  } catch (err) {
    console.error("List schedule history failed:", err);
    return res.status(500).json({ message: "Could not load the schedule history." });
  }
}

// Wraps a value for CSV. A leading = + - @ is prefixed with ' so that Excel
// does not run it as a formula.
function csvCell(value) {
  let text = value == null ? "" : String(value);
  if (/^[=+\-@]/.test(text)) text = `'${text}`;
  return `"${text.replace(/"/g, '""')}"`;
}

// GET /api/schedule-history/export
// Req 126: exports exactly what the current filters and search display
export async function exportHistory(req, res) {
  try {
    const { pipeline, error } = buildPipeline(req.query);
    if (error) {
      return res.status(400).json({ message: error });
    }

    const entries = await ScheduleHistory.aggregate(pipeline);

    const header = [
      "Student ID",
      "Student Name",
      "Action",
      "Schedule Version",
      "Staff Name",
      "Staff Email",
      "Staff Role",
      "Date and Time",
      "Reopening Reason",
    ];

    const rows = entries.map((entry) => [
      entry.studentId,
      entry.studentName,
      entry.action,
      entry.scheduleVersion,
      entry.staffName,
      entry.staffEmail,
      entry.staffRole,
      new Date(entry.createdAt).toISOString(),
      entry.reason,
    ]);

    const csv = [header, ...rows]
      .map((row) => row.map(csvCell).join(","))
      .join("\r\n");

    res.set({
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": 'attachment; filename="schedule-activity-history.csv"',
    });
    // The byte order mark makes Excel read Arabic and special characters correctly
    return res.send("\uFEFF" + csv);
  } catch (err) {
    console.error("Export schedule history failed:", err);
    return res.status(500).json({ message: "Could not export the schedule history." });
  }
}