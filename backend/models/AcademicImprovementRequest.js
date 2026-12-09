import mongoose from "mongoose";

const courseSchema = new mongoose.Schema(
  {
    code: { type: String, required: true },
    name: { type: String, default: "Unknown course" },
    creditHours: { type: Number, default: 0 },
    grade: { type: String, default: null },
    gradePoints: { type: Number, default: null },
    status: { type: String, default: null },
    season: { type: String, default: null },
    academicYear: { type: String, default: null },
  },
  { _id: false }
);

const snapshotSchema = new mongoose.Schema(
  {
    capturedAt: { type: Date, required: true },
    student: {
      fullName: { type: String, required: true },
      studentId: { type: String, default: null },
      major: { type: String, default: null },
      currentSemester: { type: Number, default: null },
      currentCgpa: { type: Number, default: null },
      academicStanding: { type: String, default: null },
    },
    completedHours: { type: Number, default: 0 },
    remainingCreditHours: {
      requiredCourses: { type: Number, default: 0 },
      electiveSlots: { type: Number, default: 0 },
      minimum: { type: Number, default: null },
      maximum: { type: Number, default: null },
    },
    completedCourses: { type: [courseSchema], default: [] },
    currentCourses: { type: [courseSchema], default: [] },
    remainingCourses: { type: [courseSchema], default: [] },
    attempts: { type: [courseSchema], default: [] },
    failedCourses: { type: [courseSchema], default: [] },
    repeatedCourses: {
      type: [
        new mongoose.Schema(
          {
            code: { type: String, required: true },
            name: { type: String, default: "Unknown course" },
            attemptCount: { type: Number, required: true },
          },
          { _id: false }
        ),
      ],
      default: [],
    },
    courseOptions: { type: [courseSchema], default: [] },
  },
  { _id: false }
);

const academicImprovementRequestSchema = new mongoose.Schema(
  {
    student: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      required: true,
      index: true,
    },
    advisor: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      required: true,
    },
    targetCgpa: { type: Number, required: true, min: 0.7, max: 5 },
    strugglingCourses: {
      type: [
        new mongoose.Schema(
          {
            code: { type: String, required: true },
            name: { type: String, required: true },
          },
          { _id: false }
        ),
      ],
      required: true,
    },
    concerns: { type: String, required: true, trim: true, maxlength: 1500 },
    academicSnapshot: { type: snapshotSchema, required: true },
    mode: { type: String, enum: ["semester", "cumulative"], default: "semester" },
    status: { type: String, enum: ["Pending"], default: "Pending" },
    submittedAt: { type: Date, default: Date.now },
  },
  { timestamps: true }
);

academicImprovementRequestSchema.index({ advisor: 1, submittedAt: -1 });

export default mongoose.model(
  "AcademicImprovementRequest",
  academicImprovementRequestSchema
);
