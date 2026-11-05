import mongoose from "mongoose";

export const EXIT_EXAM_STATUSES = ["Pending", "Approved", "Rejected"];

// Member 7 - Requirements 108, 109, 115
// An Advisor's request that an advising student's single remaining failed course,
// which cannot be repeated before graduation, be covered by an exit exam. The
// Coordinator approves or rejects it with a note. An approved exit exam lets that
// course stay unplaced in the student's graduation plan.
const exitExamRequestSchema = new mongoose.Schema(
  {
    student: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true },
    // The requesting Advisor (the student's assigned Advisor at the time)
    advisor: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true },

    course: { type: mongoose.Schema.Types.ObjectId, ref: "Course", required: true },
    courseCode: { type: String, required: true },
    // Why the course cannot be placed in the next Winter, Spring or Summer term
    reason: { type: String, required: true, trim: true, maxlength: 1000 },

    status: { type: String, enum: EXIT_EXAM_STATUSES, default: "Pending", required: true },
    // True while Pending or Approved: a student has at most one such request
    active: { type: Boolean, default: true },
    submittedAt: { type: Date, default: Date.now },

    decidedAt: { type: Date },
    decidedBy: { type: mongoose.Schema.Types.ObjectId, ref: "User" },
    responseNote: { type: String, trim: true, maxlength: 1000 },
  },
  { timestamps: true }
);

// One Pending or Approved request per student; after a rejection a new one may be made
exitExamRequestSchema.index({ student: 1 }, { unique: true, partialFilterExpression: { active: true } });
exitExamRequestSchema.index({ status: 1, submittedAt: -1 });

const ExitExamRequest = mongoose.model("ExitExamRequest", exitExamRequestSchema);

export default ExitExamRequest;
