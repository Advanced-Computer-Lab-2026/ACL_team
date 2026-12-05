import mongoose from "mongoose";

export const ROUND_STATUSES = ["Draft", "Open", "Closed", "Allocated", "Published"];
export const ALLOCATION_POLICIES = ["gpa-serial", "lottery", "max-satisfaction"];

/*
| One bachelor-project allocation round: when students may rank topics, who may take part, how many choices
| they get and which policy the allocation engine uses. Draft -> Open -> Closed -> Allocated -> Published.
*/
const allocationRoundSchema = new mongoose.Schema(
  {
    name: { type: String, required: true, trim: true, maxlength: 80 },
    opensAt: { type: Date, required: true },
    closesAt: { type: Date, required: true },
    maxChoices: { type: Number, required: true, min: 1, max: 10, default: 5 },
    policy: { type: String, enum: ALLOCATION_POLICIES, default: "gpa-serial" },
    // Stored so a lottery run can be repeated and gives the same result
    lotterySeed: { type: Number, default: () => Math.floor(Math.random() * 1_000_000) },
    eligibility: {
      programs: { type: [String], default: ["CS", "DMET"] },
      // Uses the same bachelor-project rule as the advising summary
      requireBachelorEligible: { type: Boolean, default: true },
    },
    status: { type: String, enum: ROUND_STATUSES, default: "Draft", required: true },
    createdBy: { type: mongoose.Schema.Types.ObjectId, ref: "User" },
  },
  { timestamps: true }
);

allocationRoundSchema.index({ status: 1, createdAt: -1 });

export default mongoose.model("AllocationRound", allocationRoundSchema);
