import User from "../models/User.js";
import { sendEmail } from "./emailService.js";

// Call this once per student when a semester ends, with the standing they
// finished it on ("Probation" or "Good Academic Standing").
export async function recordSemesterStanding(studentId, standing) {
  const student = await User.findById(studentId);
  if (!student || student.role !== "student" || student.studentType !== "advising") {
    return null;
  }

  student.academicStanding = standing;

  if (standing === "Probation") {
    student.consecutiveProbationSemesters += 1;

    // Exactly 2, so the warning is sent once and not again at 3, 4, ...
    if (student.consecutiveProbationSemesters === 2) {
      const sent = await sendEmail(
        student.email,
        "Academic probation warning",
        `Dear ${student.fullName},\n\n` +
          "You have remained on academic probation for two consecutive semesters. " +
          "If you do not leave probation in the following semester, you may be " +
          "exposed to termination from the university.\n\n" +
          "Please contact your academic advisor as soon as possible.\n\n" +
          "GUC Advising Office"
      );
      if (sent) student.probationWarningSentAt = new Date();
    }
  } else {
    student.consecutiveProbationSemesters = 0; // left probation, streak resets
  }

  await student.save();
  return student;
}