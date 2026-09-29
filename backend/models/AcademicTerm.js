import mongoose from "mongoose";

// One academic term (e.g. Winter 2026/2027) and its deadlines
const academicTermSchema = new mongoose.Schema(
  {
    // e.g. "2026/2027"
    academicYear: {
      type: String,
      required: true,
      match: /^\d{4}\/\d{4}$/,
    },
    season: {
      type: String,
      required: true,
      enum: ["Winter", "Spring", "Summer"],
    },
    termStart: { type: Date, required: true },
    termEnd: { type: Date, required: true },
    teachingStart: { type: Date, required: true },
    teachingEnd: { type: Date, required: true },
    // Advising actions are blocked after this date
    advisingDeadline: { type: Date, required: true },
    // Normal-student whole-schedule swaps are blocked after this date
    swapDeadline: { type: Date, required: true },
  },
  { timestamps: true }
);

academicTermSchema.index({ academicYear: 1, season: 1 }, { unique: true });

const AcademicTerm = mongoose.model("AcademicTerm", academicTermSchema);

export default AcademicTerm;
