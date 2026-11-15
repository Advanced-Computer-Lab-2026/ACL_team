import AcademicTerm from "../models/AcademicTerm.js";
import StudentSchedule from "../models/StudentSchedule.js";
import User from "../models/User.js";
import { notifyOnce } from "./notificationService.js";

const DAY_MS = 24 * 60 * 60 * 1000;
const REMINDER_LEAD_DAYS = 7;

function deadlineLabel(date) {
  return new Date(date).toLocaleDateString("en-GB", {
    dateStyle: "medium",
    timeZone: "Africa/Cairo",
  });
}

export async function sendAdvisingDeadlineReminders(now = new Date()) {
  const deadlineAfterSixDays = new Date(now.getTime() + 6 * DAY_MS);
  const deadlineWithinSevenDays = new Date(now.getTime() + REMINDER_LEAD_DAYS * DAY_MS);
  const terms = await AcademicTerm.find({
    advisingDeadline: {
      $gt: deadlineAfterSixDays,
      $lte: deadlineWithinSevenDays,
    },
  })
    .select("academicYear season advisingDeadline")
    .lean();

  const coordinators = await User.find({ role: "coordinator", active: true })
    .select("_id")
    .lean();

  for (const term of terms) {
    const schedules = await StudentSchedule.find({
      term: term._id,
      studentType: "advising",
      status: { $ne: "Processed" },
    })
      .populate({
        path: "student",
        select: "fullName studentId role studentType active assignedAdvisor",
        populate: {
          path: "assignedAdvisor",
          select: "active inAdvisingSystem role",
        },
      })
      .lean();

    const openSchedules = schedules.filter(
      (schedule) =>
        schedule.student?.role === "student" &&
        schedule.student.studentType === "advising" &&
        schedule.student.active !== false
    );

    if (openSchedules.length === 0) continue;

    const byAdvisor = new Map();
    for (const schedule of openSchedules) {
      const advisor = schedule.student.assignedAdvisor;
      if (
        !advisor ||
        advisor.role !== "advisor" ||
        advisor.active === false ||
        advisor.inAdvisingSystem === false
      ) {
        continue;
      }

      const key = String(advisor._id);
      byAdvisor.set(key, (byAdvisor.get(key) ?? 0) + 1);
    }

    const termLabel = `${term.season} ${term.academicYear}`;
    const deadline = deadlineLabel(term.advisingDeadline);
    await Promise.all([
      ...[...byAdvisor.entries()].map(([advisorId, count]) =>
        notifyOnce(
          advisorId,
          `advising-deadline:${term._id}:advisor:${advisorId}`,
          {
            title: "Advising deadline in 7 days",
            message: `${count} assigned advising schedule${count === 1 ? "" : "s"} for ${termLabel} remain open. The advising deadline is ${deadline}.`,
            type: "advisingDeadlineReminder",
            link: "/advising",
          }
        )
      ),
      ...coordinators.map((coordinator) =>
        notifyOnce(
          coordinator._id,
          `advising-deadline:${term._id}:coordinator:${coordinator._id}`,
          {
            title: "Advising deadline in 7 days",
            message: `${openSchedules.length} advising schedule${openSchedules.length === 1 ? "" : "s"} for ${termLabel} remain open. The advising deadline is ${deadline}.`,
            type: "advisingDeadlineReminder",
            link: "/pending-work",
          }
        )
      ),
    ]);
  }
}
