import mongoose from "mongoose";

export const SCHEDULE_HISTORY_ACTIONS = ["Processed", "Reopened"];

// One automatically recorded entry each time an advising schedule is
// processed or reopened (Req 123). Entries are never edited or deleted.
const scheduleHistorySchema = new mongoose.Schema(
  {
    student: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true },
    action: { type: String, enum: SCHEDULE_HISTORY_ACTIONS, required: true },
    scheduleVersion: { type: Number, required: true, min: 1 },
    // The advisor or coordinator who did the action
    performedBy: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true },
    // Required when action is "Reopened"
    reason: {
      type: String,
      trim: true,
      required: function () {
        return this.action === "Reopened";
      },
    },
  },
  { timestamps: { createdAt: true, updatedAt: false } }
);

// Global page, newest first
scheduleHistorySchema.index({ createdAt: -1 });
// One student's history, newest first
scheduleHistorySchema.index({ student: 1, createdAt: -1 });

const ScheduleHistory = mongoose.model("ScheduleHistory", scheduleHistorySchema);

export default ScheduleHistory;