import mongoose from "mongoose";

/*
| Who changed what in the bachelor-project allocation, and when. Written by the service on every change to a
| round or a topic, and shown to the Coordinator and the Administrator (read only).
*/
const projectAuditLogSchema = new mongoose.Schema(
  {
    actor: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true },
    action: { type: String, required: true, maxlength: 60 },
    entityType: { type: String, enum: ["Round", "Topic"], required: true },
    entityId: { type: mongoose.Schema.Types.ObjectId, required: true },
    round: { type: mongoose.Schema.Types.ObjectId, ref: "AllocationRound" },
    summary: { type: String, required: true, maxlength: 300 },
    before: { type: mongoose.Schema.Types.Mixed },
    after: { type: mongoose.Schema.Types.Mixed },
  },
  { timestamps: { createdAt: true, updatedAt: false } }
);

projectAuditLogSchema.index({ round: 1, createdAt: -1 });

export default mongoose.model("ProjectAuditLog", projectAuditLogSchema);
