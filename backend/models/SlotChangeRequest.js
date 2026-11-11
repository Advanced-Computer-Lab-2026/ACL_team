import mongoose from "mongoose";

export const SLOT_CHANGE_STATUSES = ["Pending", "Approved", "Rejected", "Withdrawn"];

// An advising student's request to change ONE assigned lecture, tutorial or lab slot of a
// schedule that is Ready for Student Review. The student never changes the slot directly:
// an Advisor or Coordinator approves (choosing the replacement slot) or rejects it.
const slotChangeRequestSchema = new mongoose.Schema(
  {
    student: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true },
    // The student's advisor when the request was made, so an advisor's list stays stable
    advisor: { type: mongoose.Schema.Types.ObjectId, ref: "User" },
    term: { type: mongoose.Schema.Types.ObjectId, ref: "AcademicTerm", required: true },
    schedule: { type: mongoose.Schema.Types.ObjectId, ref: "StudentSchedule", required: true },

    // What the student wants changed
    course: { type: mongoose.Schema.Types.ObjectId, ref: "Course", required: true },
    slotType: { type: String, required: true, enum: ["Lecture", "Tutorial", "Lab"] },
    currentSlot: { type: mongoose.Schema.Types.ObjectId, ref: "Slot", required: true },
    // e.g. "I would prefer group 2 or a Sunday slot"
    note: { type: String, trim: true, maxlength: 500, default: "" },

    status: { type: String, enum: SLOT_CHANGE_STATUSES, default: "Pending", required: true },
    submittedAt: { type: Date, default: Date.now },

    // Filled in when an Advisor or Coordinator answers, or the student withdraws
    resolvedAt: { type: Date },
    resolvedBy: { type: mongoose.Schema.Types.ObjectId, ref: "User" },
    responseNote: { type: String, trim: true, maxlength: 500 },
    replacementSlot: { type: mongoose.Schema.Types.ObjectId, ref: "Slot" },
  },
  { timestamps: true }
);

// A slot can only have one open request at a time; answered requests do not block a new one
slotChangeRequestSchema.index(
  { schedule: 1, currentSlot: 1 },
  { unique: true, partialFilterExpression: { status: "Pending" } }
);
slotChangeRequestSchema.index({ student: 1, submittedAt: -1 });
slotChangeRequestSchema.index({ advisor: 1, status: 1 });

const SlotChangeRequest = mongoose.model("SlotChangeRequest", slotChangeRequestSchema);

export default SlotChangeRequest;
