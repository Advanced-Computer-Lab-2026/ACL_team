import AcademicTerm from "../models/AcademicTerm.js";
import User from "../models/User.js";
import { sendEmail } from "./emailService.js";

// Req 118. Call once per student when a semester ends, with the standing they
// finished it on. Only updates the consecutive-probation counter; the warning
// email is sent when the next term starts (see sendProbationWarningsForNewTerm).
export async function recordSemesterStanding(studentId, standing) {
  const student = await User.findById(studentId);
  if (!student || student.role !== "student" || student.studentType !== "advising") {
    return null;
  }
  student.academicStanding = standing;
  student.consecutiveProbationSemesters =
    standing === "Probation" ? student.consecutiveProbationSemesters + 1 : 0;
  await student.save();
  return student;
}

// When a new term starts, warn every advising student who is on probation after
// two consecutive probation semesters (exactly 2, so no repeat at 3, 4, ...).
// The latest started term is claimed atomically, so it runs once per term.
export async function sendProbationWarningsForNewTerm(now = new Date()) {
  const term = await AcademicTerm.findOne({ termStart: { $lte: now } }).sort({ termStart: -1 });
  if (!term) return 0;

  const claimed = await AcademicTerm.findOneAndUpdate(
    { _id: term._id, probationWarningsSentAt: { $exists: false } },
    { $set: { probationWarningsSentAt: now } }
  );
  if (!claimed) return 0;

  const students = await User.find({
    role: "student",
    studentType: "advising",
    active: { $ne: false },
    academicStanding: "Probation",
    consecutiveProbationSemesters: 2,
  });

  let sentCount = 0;
  for (const student of students) {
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
    if (sent) {
      student.probationWarningSentAt = new Date();
      await student.save();
      sentCount += 1;
    }
  }
  return sentCount;
}
