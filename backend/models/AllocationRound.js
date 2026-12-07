import mongoose from "mongoose";

export const ROUND_STATUSES = ["Draft", "Open", "Closed", "Allocated", "Published"];
// One policy for every round (nothing to choose): students are placed by the best total of everyone's rankings,
// with a higher GPA giving a student more weight when two of them compete for the last seat.
export const ALLOCATION_POLICIES = ["hybrid"];

/*
| One bachelor-project allocation round: when students may rank topics, who may take part and how many choices
| they get. Every round is allocated the same way (the hybrid policy). Draft -> Open -> Closed -> Allocated -> Published.
*/
const allocationRoundSchema = new mongoose.Schema(
  {
    name: { type: String, required: true, trim: true, maxlength: 80 },
    opensAt: { type: Date, required: true },
    closesAt: { type: Date, required: true },
    maxChoices: { type: Number, required: true, min: 1, max: 10, default: 5 },
    policy: { type: String, enum: ALLOCATION_POLICIES, default: "hybrid" },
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
