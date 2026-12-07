import mongoose from "mongoose";

export const INVITATION_STATUSES = ["Pending", "Accepted", "Declined", "Cancelled", "Expired"];

// A group leader asking a classmate to join. It runs out when team formation closes.
const groupInvitationSchema = new mongoose.Schema(
  {
    group: { type: mongoose.Schema.Types.ObjectId, ref: "ProjectGroup", required: true },
    project: { type: mongoose.Schema.Types.ObjectId, ref: "CourseProject", required: true },
    invitedStudent: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true },
    invitedBy: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true },
    status: { type: String, enum: INVITATION_STATUSES, default: "Pending" },
    expiresAt: { type: Date, required: true },
    respondedAt: { type: Date },
  },
  { timestamps: true }
);

groupInvitationSchema.index({ invitedStudent: 1, status: 1 });
groupInvitationSchema.index({ group: 1, invitedStudent: 1 }, { unique: true, partialFilterExpression: { status: "Pending" } });

export default mongoose.model("GroupInvitation", groupInvitationSchema);
