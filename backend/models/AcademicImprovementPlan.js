import mongoose from "mongoose";
import { ACADEMIC_SIMULATION_POLICY } from "../config/academicSimulation.js";

const scenarioCourseSchema = new mongoose.Schema(
  {
    code: { type: String, required: true },
    name: { type: String, required: true },
    creditHours: { type: Number, required: true, min: 0.1 },
    targetGrade: { type: String, required: true, enum: Object.keys(ACADEMIC_SIMULATION_POLICY.gradePoints) },
    gradePoints: { type: Number, required: true, min: 0.7, max: 5 },
    failureRate: { type: Number, default: null },
    sampleSize: { type: Number, default: 0 },
  },
  { _id: false }
);

const scenarioSchema = new mongoose.Schema(
  {
    name: { type: String, required: true, trim: true, maxlength: 60 },
    termLabel: { type: String, required: true, trim: true, maxlength: 80 },
    courses: { type: [scenarioCourseSchema], required: true },
    plannedCreditHours: { type: Number, required: true, min: 0.1 },
    plannedGpa: { type: Number, required: true, min: 0.7, max: 5 },
    projectedCgpa: { type: Number, required: true, min: 0.7, max: 5 },
    bestCgpa: { type: Number, default: null },
    worstCgpa: { type: Number, default: null },
    workloadFlags: { type: [String], default: [] },
  },
  { _id: false }
);

const planContentSchema = new mongoose.Schema(
  {
    version: { type: Number, required: true, min: 1 },
    targetCgpa: { type: Number, required: true, min: 0.7, max: 5 },
    requestedTargetCgpa: { type: Number, default: null },
    mode: { type: String, enum: ["semester", "cumulative"], default: "semester" },
    advisorNote: { type: String, default: "", trim: true, maxlength: 1000 },
    baselineCgpa: { type: Number, required: true, min: 0.7, max: 5 },
    baselineGpaCredits: { type: Number, required: true, min: 0.1 },
    policyId: { type: String, required: true, default: ACADEMIC_SIMULATION_POLICY.id },
    scenarios: { type: [scenarioSchema], required: true, validate: [(scenarios) => scenarios.length >= 2, "At least two scenarios are required."] },
    selectedScenarioName: { type: String, required: true },
    attentionCourses: { type: [String], default: [] },
    supportActions: {
      type: [
        new mongoose.Schema(
          {
            description: { type: String, required: true, trim: true, maxlength: 300 },
            category: { type: String, enum: ACADEMIC_SIMULATION_POLICY.supportCategories, default: "Other" },
            dueDate: { type: Date, default: null },
          },
          { _id: false }
        ),
      ],
      required: true,
    },
    reviewDate: { type: Date, required: true },
  },
  { _id: false }
);

const planVersionSchema = new mongoose.Schema(
  {
    version: { type: Number, required: true },
    changedBy: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true },
    changeReason: { type: String, required: true, trim: true, maxlength: 1000 },
    savedAt: { type: Date, default: Date.now },
    content: { type: planContentSchema, required: true },
  },
  { _id: false }
);

const academicImprovementPlanSchema = new mongoose.Schema(
  {
    request: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "AcademicImprovementRequest",
      required: true,
      unique: true,
    },
    student: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true, index: true },
    advisor: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true, index: true },
    draft: { type: planContentSchema, default: null },
    published: {
      type: new mongoose.Schema(
        {
          content: { type: planContentSchema, required: true },
          publishedAt: { type: Date, required: true },
        },
        { _id: false }
      ),
      default: null,
    },
    versions: { type: [planVersionSchema], default: [] },
    // The student's own map: the advisor's actions plus steps the student adds, each can be ticked off
    steps: {
      type: [new mongoose.Schema({ text: { type: String, required: true, trim: true, maxlength: 120 }, own: { type: Boolean, default: false }, done: { type: Boolean, default: false } }, { _id: false })],
      default: [],
    },
    studentReview: {
      status: { type: String, enum: ["Pending", "Acknowledged", "Change requested"], default: "Pending" },
      note: { type: String, trim: true, maxlength: 1000, default: "" },
      reviewedAt: { type: Date, default: null },
    },
  },
  { timestamps: true }
);

academicImprovementPlanSchema.index({ advisor: 1, updatedAt: -1 });
academicImprovementPlanSchema.index({ student: 1, "published.publishedAt": -1 });

export default mongoose.model("AcademicImprovementPlan", academicImprovementPlanSchema);
