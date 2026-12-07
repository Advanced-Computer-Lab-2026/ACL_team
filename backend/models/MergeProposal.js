import mongoose from "mongoose";

export const MERGE_STATUSES = ["Pending", "Accepted", "Declined", "Withdrawn", "Cancelled"];

/*
| A group leader proposing that their group joins another group, because together they still fit within the
| maximum size. If the other leader accepts, the members of the proposing group move into the other group.
*/
const mergeProposalSchema = new mongoose.Schema(
  {
    project: { type: mongoose.Schema.Types.ObjectId, ref: "CourseProject", required: true },
    fromGroup: { type: mongoose.Schema.Types.ObjectId, ref: "ProjectGroup", required: true },
    toGroup: { type: mongoose.Schema.Types.ObjectId, ref: "ProjectGroup", required: true },
    proposedBy: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true },
    status: { type: String, enum: MERGE_STATUSES, default: "Pending" },
    decidedAt: { type: Date },
  },
  { timestamps: true }
);

mergeProposalSchema.index({ project: 1, status: 1 });
mergeProposalSchema.index({ fromGroup: 1, toGroup: 1 }, { unique: true, partialFilterExpression: { status: "Pending" } });

export default mongoose.model("MergeProposal", mergeProposalSchema);
