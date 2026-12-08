import mongoose from "mongoose";

export const REQUEST_STATUSES = ["Pending", "Accepted", "Rejected", "Withdrawn", "Cancelled"];

/*
| A student without a group asking to join one. The partial unique index allows a student ONE waiting request per
| project, so they cannot flood several groups at once; they can withdraw it and ask another group.
*/
const joinRequestSchema = new mongoose.Schema(
  {
    group: { type: mongoose.Schema.Types.ObjectId, ref: "ProjectGroup", required: true },
    project: { type: mongoose.Schema.Types.ObjectId, ref: "CourseProject", required: true },
    student: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true },
    message: { type: String, trim: true, maxlength: 200, default: "" },
    status: { type: String, enum: REQUEST_STATUSES, default: "Pending" },
    decidedBy: { type: mongoose.Schema.Types.ObjectId, ref: "User" },
    decisionReason: { type: String, trim: true, maxlength: 200 },
    decidedAt: { type: Date },
  },
  { timestamps: { createdAt: "requestedAt", updatedAt: true } }
);

joinRequestSchema.index({ group: 1, status: 1 });
joinRequestSchema.index({ project: 1, student: 1 }, { unique: true, partialFilterExpression: { status: "Pending" } });

export default mongoose.model("JoinRequest", joinRequestSchema);
