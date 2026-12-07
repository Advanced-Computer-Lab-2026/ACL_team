import mongoose from "mongoose";

/*
| Who changed a course project or a group, and when. A null actor means the system did it, for example the
| form closing by itself at the deadline.
*/
const groupAuditLogSchema = new mongoose.Schema(
  {
    actor: { type: mongoose.Schema.Types.ObjectId, ref: "User" },
    action: { type: String, required: true, maxlength: 60 },
    project: { type: mongoose.Schema.Types.ObjectId, ref: "CourseProject", required: true },
    summary: { type: String, required: true, maxlength: 300 },
    reason: { type: String, maxlength: 300 },
    before: { type: mongoose.Schema.Types.Mixed },
    after: { type: mongoose.Schema.Types.Mixed },
  },
  { timestamps: { createdAt: true, updatedAt: false } }
);

groupAuditLogSchema.index({ project: 1, createdAt: -1 });

export default mongoose.model("GroupAuditLog", groupAuditLogSchema);
