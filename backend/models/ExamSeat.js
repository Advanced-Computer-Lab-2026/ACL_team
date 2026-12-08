import mongoose from "mongoose";

// One student's place in one exam: the gate they chose to enter by and the hall the Coordinator placed them in
const examSeatSchema = new mongoose.Schema(
  {
    exam: { type: mongoose.Schema.Types.ObjectId, ref: "Exam", required: true, index: true },
    student: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true },
    gate: { type: String, default: null },
    hall: { type: String, default: null },
    // Whether the student needed step-free access when the hall was chosen, kept so the reason can always be shown
    stepFree: { type: Boolean, default: false },
    placedBy: { type: mongoose.Schema.Types.ObjectId, ref: "User" },
    placedAt: { type: Date },
    // Why this hall: the assistant's reason, or "Chosen by the Coordinator"
    reason: { type: String, default: "" },
  },
  { timestamps: true },
);
examSeatSchema.index({ exam: 1, student: 1 }, { unique: true });
examSeatSchema.index({ student: 1 });

export default mongoose.model("ExamSeat", examSeatSchema);
