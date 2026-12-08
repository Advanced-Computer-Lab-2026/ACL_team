import mongoose from "mongoose";

export const EXAM_KINDS = ["Midterm", "Final", "Quiz"];

// One exam of one course in one term (accessibility feature, step 4). Its seats say who sits it and where.
const examSchema = new mongoose.Schema(
  {
    course: { type: mongoose.Schema.Types.ObjectId, ref: "Course", required: true },
    term: { type: mongoose.Schema.Types.ObjectId, ref: "AcademicTerm", required: true },
    kind: { type: String, enum: EXAM_KINDS, required: true },
    date: { type: Date, required: true },
    startTime: { type: String, required: true, match: /^([01]\d|2[0-3]):[0-5]\d$/ },
    endTime: { type: String, required: true, match: /^([01]\d|2[0-3]):[0-5]\d$/ },
    createdBy: { type: mongoose.Schema.Types.ObjectId, ref: "User" },
  },
  { timestamps: true },
);
examSchema.index({ course: 1, term: 1, kind: 1 }, { unique: true });

export default mongoose.model("Exam", examSchema);
