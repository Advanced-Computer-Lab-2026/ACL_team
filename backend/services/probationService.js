import AcademicTerm from "../models/AcademicTerm.js";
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
// Runs when a term has ended: records the standing every active advising student
// finished the term on. Each term is claimed atomically, so it is processed once
// even if the job runs again or on several servers.
export async function recordEndedTermStandings(now = new Date()) {
  const ended = await AcademicTerm.find({
    termEnd: { $lt: now },
    standingsRecordedAt: { $exists: false },
  }).sort({ termEnd: 1 });

  let processed = 0;
  for (const term of ended) {
    const claimed = await AcademicTerm.findOneAndUpdate(
      { _id: term._id, standingsRecordedAt: { $exists: false } },
      { $set: { standingsRecordedAt: now } }
    );
    if (!claimed) continue;

    const students = await User.find({
      role: "student",
      studentType: "advising",
      active: { $ne: false },
      academicStanding: { $exists: true },
    }).select("_id academicStanding");

    for (const student of students) {
      await recordSemesterStanding(student._id, student.academicStanding);
      processed += 1;
    }
  }
  return processed;
}
