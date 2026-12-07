import mongoose from "mongoose";

/*
| One student in one group. The partial unique index below is the database's own guarantee that a student is
| in at most one group per project, whatever the application code does.
*/
const groupMemberSchema = new mongoose.Schema(
  {
    group: { type: mongoose.Schema.Types.ObjectId, ref: "ProjectGroup", required: true },
    project: { type: mongoose.Schema.Types.ObjectId, ref: "CourseProject", required: true },
    student: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true },
    role: { type: String, enum: ["leader", "member"], default: "member" },
    membershipStatus: { type: String, enum: ["Active", "Left"], default: "Active" },
    joinedAt: { type: Date, default: Date.now },
    leftAt: { type: Date },
  },
  { timestamps: true }
);

groupMemberSchema.index({ project: 1, student: 1 }, { unique: true, partialFilterExpression: { membershipStatus: "Active" } });
groupMemberSchema.index({ group: 1, membershipStatus: 1 });

export default mongoose.model("GroupMember", groupMemberSchema);
