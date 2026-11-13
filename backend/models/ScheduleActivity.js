import mongoose from "mongoose";

export const SCHEDULE_ACTIONS = ["Processed", "Reopened"];

// One line of the schedule history: an advising schedule was processed or reopened, by whom, and why.
// It is written automatically by the actions themselves and is never edited, so the history
// (Requirements 123-126) is always what really happened.
const scheduleActivitySchema = new mongoose.Schema(
  {
    student: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true },
    term: { type: mongoose.Schema.Types.ObjectId, ref: "AcademicTerm", required: true },
    schedule: { type: mongoose.Schema.Types.ObjectId, ref: "StudentSchedule", required: true },
    action: { type: String, enum: SCHEDULE_ACTIONS, required: true },
    actor: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true },
    actorRole: { type: String },
    // Required for a reopening
    reason: { type: String, trim: true, maxlength: 500 },
    // The schedule's version after the action (it goes up with every reopening)
    version: { type: Number },
  },
  { timestamps: { createdAt: true, updatedAt: false } }
);

scheduleActivitySchema.index({ student: 1, createdAt: -1 });
scheduleActivitySchema.index({ action: 1, createdAt: -1 });

const ScheduleActivity = mongoose.model("ScheduleActivity", scheduleActivitySchema);

export default ScheduleActivity;
