import mongoose from "mongoose";

// Sprint 3 - Peer tutoring
// The Coordinator invites a strong student to apply to tutor a course that is short
// of tutors. One invitation per student and course.
const tutorInvitationSchema = new mongoose.Schema(
  {
    student: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true },
    courseCode: { type: String, required: true },
    invitedBy: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true },
    note: { type: String, trim: true, maxlength: 300 },
  },
  { timestamps: true }
);

tutorInvitationSchema.index({ student: 1, courseCode: 1 }, { unique: true });

const TutorInvitation = mongoose.model("TutorInvitation", tutorInvitationSchema);

export default TutorInvitation;
