import mongoose from "mongoose";

export const SWAP_REQUEST_STATUSES = ["Open", "Completed", "Withdrawn", "Expired"];

// Member 7 - Requirements 35-39
// A normal student's whole-schedule swap request. The requester's current group
// (standard schedule template) is copied from their processed schedule when the
// request is made; the student cannot edit it. Another normal student whose
// current group is one of the desired groups may complete it, which exchanges
// the two students' groups and every lecture, tutorial and lab slot.
const swapRequestSchema = new mongoose.Schema(
  {
    requester: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true },
    term: { type: mongoose.Schema.Types.ObjectId, ref: "AcademicTerm", required: true },

    // Taken from the requester's processed schedule when the request is made
    currentTemplate: { type: mongoose.Schema.Types.ObjectId, ref: "ScheduleTemplate", required: true },
    // The registered course codes at that moment, sorted (used for display only;
    // eligibility is always re-checked against the live schedules)
    courseCodes: [{ type: String }],

    // One or more eligible destination groups chosen by the requester
    desiredTemplates: {
      type: [{ type: mongoose.Schema.Types.ObjectId, ref: "ScheduleTemplate" }],
      validate: {
        validator: (value) => Array.isArray(value) && value.length > 0,
        message: "Choose at least one desired group.",
      },
    },

    status: { type: String, enum: SWAP_REQUEST_STATUSES, default: "Open", required: true },
    submittedAt: { type: Date, default: Date.now },

    // Completed: who completed it and the group the requester moved into
    completedAt: { type: Date },
    completedBy: { type: mongoose.Schema.Types.ObjectId, ref: "User" },
    destinationTemplate: { type: mongoose.Schema.Types.ObjectId, ref: "ScheduleTemplate" },

    // Withdrawn by the requester, or automatically when the requester completed
    // someone else's swap and so left the group this request was about
    withdrawnAt: { type: Date },
    withdrawnReason: { type: String, enum: ["student", "completedAnotherSwap"] },

    // Still open when the term's swap deadline passed
    expiredAt: { type: Date },
  },
  { timestamps: true }
);

// A student may have only one active (Open) swap request per term
swapRequestSchema.index(
  { requester: 1, term: 1 },
  { unique: true, partialFilterExpression: { status: "Open" } }
);
// Browsing open requests for a term
swapRequestSchema.index({ term: 1, status: 1, desiredTemplates: 1 });
swapRequestSchema.index({ requester: 1, submittedAt: -1 });

const SwapRequest = mongoose.model("SwapRequest", swapRequestSchema);

export default SwapRequest;
