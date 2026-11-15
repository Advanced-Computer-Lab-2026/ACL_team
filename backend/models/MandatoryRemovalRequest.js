import mongoose from "mongoose";

export const REMOVAL_REASON_TYPES = [
  "incorrect_first_makeup",
  "incorrect_second_makeup",
  "deferral_over_157_hours",
  "deferral_restricted_pair",
];

const schema = new mongoose.Schema(
  {
    student: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true, index: true },
    advisor: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true, index: true },
    courseCode: { type: String, required: true },
    courseName: String,
    reasonType: { type: String, enum: REMOVAL_REASON_TYPES, required: true },
    relatedCourseCode: String,
    reason: { type: String, required: true, trim: true, maxlength: 1000 },
    status: { type: String, enum: ["pending", "approved", "rejected"], default: "pending", index: true },
    decidedBy: { type: mongoose.Schema.Types.ObjectId, ref: "User" },
    decidedAt: Date,
    decisionNote: String,
  },
  { timestamps: true }
);

export default mongoose.model("MandatoryRemovalRequest", schema);