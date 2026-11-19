import AcademicTerm from "../models/AcademicTerm.js";
import StudentSchedule from "../models/StudentSchedule.js";

/*
| Requirement 121: reminders before the advising deadline for assigned schedules that remain open.
|
| A reminder is not stored as a notification. It is worked out each time the dashboard loads and shown
| under "Needs your attention", so it is always correct: it appears from REMINDER_LEAD_DAYS before the
| deadline, counts only the schedules that are still open, grows or shrinks as schedules are processed,
| and disappears by itself once nothing is open or the deadline has passed.
|   Advisor      their own assigned advising students' open schedules
|   Coordinator  every advising student's open schedule
*/

const DAY_MS = 24 * 60 * 60 * 1000;
export const REMINDER_LEAD_DAYS = 7;

const dateLabel = (date) =>
  new Date(date).toLocaleDateString("en-GB", { dateStyle: "medium", timeZone: "Africa/Cairo" });

// "Open" = the schedule is not processed yet (draft, ready for review, pending approval, awaiting payment, reopened...)
const OPEN = { $ne: "Processed" };

export async function getAdvisingDeadlineReminders(user, now = new Date()) {
  if (!["advisor", "coordinator"].includes(user?.role)) return [];

  const terms = await AcademicTerm.find({
    advisingDeadline: { $gte: now, $lte: new Date(now.getTime() + REMINDER_LEAD_DAYS * DAY_MS) },
  })
    .select("academicYear season advisingDeadline")
    .sort({ advisingDeadline: 1 })
    .lean();

  const reminders = [];

  for (const term of terms) {
    const schedules = await StudentSchedule.find({ term: term._id, studentType: "advising", status: OPEN })
      .populate({ path: "student", select: "role studentType active assignedAdvisor" })
      .lean();

    const open = schedules.filter(
      (schedule) =>
        schedule.student?.role === "student" &&
        schedule.student.studentType === "advising" &&
        schedule.student.active !== false &&
        (user.role === "coordinator" || String(schedule.student.assignedAdvisor ?? "") === String(user._id))
    );

    if (open.length === 0) continue;

    const daysLeft = Math.ceil((new Date(term.advisingDeadline) - now) / DAY_MS);
    const when = daysLeft <= 0 ? "today" : `in ${daysLeft} day${daysLeft === 1 ? "" : "s"}`;
    const who = user.role === "coordinator" ? "advising" : "assigned advising";

    reminders.push({
      key: `advising-deadline-${term._id}`,
      count: open.length,
      label: `${open.length} ${who} schedule${open.length === 1 ? "" : "s"} for ${term.season} ${term.academicYear} still open. The advising deadline is ${when} (${dateLabel(term.advisingDeadline)}).`,
      to: user.role === "coordinator" ? "/pending-work" : "/advisor/students",
      tone: daysLeft <= 2 ? "danger" : "warn",
    });
  }

  return reminders;
}
