import mongoose from "mongoose";

export const GRADUATION_PLAN_STATUSES = ["Draft", "Submitted", "Accepted"];

// Member 7 - Requirements 103-107, 110-114
// An Advisor's plan that places every remaining course of an advising student in
// one of the next Winter, Spring or Summer terms. A Draft is private to the
// Advisor who created it. Submitting makes it read-only until the Coordinator
// decides: acceptance makes it visible to the student, rejection returns it to
// its Advisor as a Draft again (the rejection stays in the history).
const graduationPlanSchema = new mongoose.Schema(
  {
    student: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true },
    // The creating Advisor: the only one who may see, update, delete or submit the draft
    advisor: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true },

    // One row per placed course. Unplaced remaining courses are simply absent.
    assignments: [
      {
        _id: false,
        course: { type: mongoose.Schema.Types.ObjectId, ref: "Course", required: true },
        courseCode: { type: String, required: true },
        term: { type: mongoose.Schema.Types.ObjectId, ref: "AcademicTerm", required: true },
      },
    ],

    status: { type: String, enum: GRADUATION_PLAN_STATUSES, default: "Draft", required: true },

    submittedAt: { type: Date },
    // The latest Coordinator decision, kept on the plan for quick display
    decidedAt: { type: Date },
    decidedBy: { type: mongoose.Schema.Types.ObjectId, ref: "User" },
    decision: { type: String, enum: ["Accepted", "Rejected"] },
    responseNote: { type: String, trim: true, maxlength: 1000 },

    // Every action on the plan, oldest first
    history: [
      {
        _id: false,
        action: {
          type: String,
          enum: ["Created", "Updated", "Submitted", "Accepted", "Rejected"],
          required: true,
        },
        by: { type: mongoose.Schema.Types.ObjectId, ref: "User" },
        at: { type: Date, default: Date.now },
        note: { type: String, trim: true, maxlength: 1000 },
      },
    ],
  },
  { timestamps: true }
);

// One active plan per student
graduationPlanSchema.index({ student: 1 }, { unique: true });
graduationPlanSchema.index({ advisor: 1, status: 1 });
graduationPlanSchema.index({ status: 1, submittedAt: -1 });

const GraduationPlan = mongoose.model("GraduationPlan", graduationPlanSchema);

export default GraduationPlan;
