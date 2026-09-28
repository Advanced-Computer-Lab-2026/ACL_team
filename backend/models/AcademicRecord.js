import mongoose from "mongoose";

// One row per course attempt on a student's transcript
const academicRecordSchema = new mongoose.Schema(
  {
    student: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      required: true,
    },
    course: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Course",
      required: true,
    },
    courseCode: { type: String, required: true },
    // e.g. "2025/2026"
    academicYear: { type: String, required: true },
    season: {
      type: String,
      required: true,
      enum: ["Winter", "Spring", "Summer", "First Makeup", "Second Makeup"],
    },
    semester: { type: Number, min: 1, max: 10 },
    status: {
      type: String,
      required: true,
      enum: ["passed", "failed", "unattended", "inProgress"],
    },
    // GUC scale: A+ = 0.7 ... D = 4.0, F = 5.0. Empty while in progress or unattended.
    grade: {
      type: String,
      enum: ["A+", "A", "A-", "B+", "B", "B-", "C+", "C", "C-", "D+", "D", "F"],
    },
    gradePoints: { type: Number, min: 0.7, max: 5 },
    creditHours: { type: Number, required: true },
  },
  { timestamps: true }
);

academicRecordSchema.index({ student: 1, academicYear: 1, season: 1 });

const AcademicRecord = mongoose.model("AcademicRecord", academicRecordSchema);

export default AcademicRecord;
