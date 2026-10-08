import User from "../models/User.js";
import StudentSchedule from "../models/StudentSchedule.js";
import { toSessionUser } from "./authService.js";
import { findCurrentTerm, termLabel } from "./weeklyScheduleService.js";

// Shown when a student has no schedule document for the current term yet
const NO_SCHEDULE_STATUS = {
  advising: "Not Started",
  normal: "No schedule assigned",
};

async function findScheduleStatus(student, term) {
  if (!term) {
    return null;
  }

  const schedule = await StudentSchedule.findOne({
    student: student._id,
    term: term._id,
  })
    .select("status")
    .lean();

  return schedule?.status ?? NO_SCHEDULE_STATUS[student.studentType] ?? null;
}

// Requirement 4: every user sees their own full name, GUC email and role;
// students also see their academic details, assigned Advisor and schedule status.
export async function getOwnProfile(userId) {
  const user = await User.findById(userId)
    .select(
      "fullName email role studentType studentId major currentSemester academicStanding assignedAdvisor"
    )
    .populate({ path: "assignedAdvisor", select: "fullName email" })
    .lean();

  if (!user) {
    return null;
  }

  const term = await findCurrentTerm();

  const profile = {
    fullName: user.fullName,
    email: user.email,
    role: user.role,
  };

  if (user.role === "student") {
    profile.student = {
      studentId: user.studentId,
      studentType: user.studentType,
      major: user.major,
      currentSemester: user.currentSemester,
      academicStanding: user.academicStanding,
      // Only advising students have an Advisor
      assignedAdvisor:
        user.studentType === "advising" && user.assignedAdvisor
          ? {
              fullName: user.assignedAdvisor.fullName,
              email: user.assignedAdvisor.email,
            }
          : null,
      scheduleStatus: await findScheduleStatus(user, term),
    };
  }

  return {
    // Same shape as the login response, so the frontend can refresh its session
    user: toSessionUser(user),
    profile,
    currentTerm: term
      ? {
          academicYear: term.academicYear,
          season: term.season,
          label: termLabel(term),
        }
      : null,
  };
}
