import mongoose from "mongoose";

export const ACCOMMODATION_STATUSES = ["Pending", "Approved", "Rejected", "Cancelled"];
export const NEEDS = ["stepFree", "lift", "shortWalks"];
export const CONDITIONS = ["Mobility aid (wheelchair, crutches, walker)", "Injury or surgery", "Chronic condition", "Other medical reason"];

/*
| A request for special arrangements (accessibility feature, step 2).
| "planned" is made before the swap deadline and covers the whole term, so the slots can be placed with it in mind.
| "emergency" can be made at any time and covers only the dates of the medical excuse.
*/
const accommodationSchema = new mongoose.Schema(
  {
    requestId: { type: String, required: true, unique: true },
    student: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true, index: true },
    term: { type: mongoose.Schema.Types.ObjectId, ref: "AcademicTerm", required: true },
    kind: { type: String, enum: ["planned", "emergency"], required: true },
    condition: { type: String, enum: CONDITIONS, required: true },
    needs: { type: [{ type: String, enum: NEEDS }], default: [] },
    details: { type: String, required: true, trim: true, maxlength: 1000 },
    startDate: { type: Date, required: true },
    endDate: { type: Date, required: true },

    status: { type: String, enum: ACCOMMODATION_STATUSES, default: "Pending", index: true },
    awaiting: { type: String, enum: ["advisor", "coordinator", null], default: "advisor" },
    // Granted by the Coordinator before the advisor looked at it (emergencies only)
    provisional: { type: Boolean, default: false },
    approvals: {
      type: [{ _id: false, role: String, approver: { type: mongoose.Schema.Types.ObjectId, ref: "User" }, decision: { type: String, enum: ["approved", "rejected"] }, note: { type: String, default: "" }, decidedAt: Date }],
      default: [],
    },
    submittedAt: { type: Date, default: Date.now },

    // What the Medical Excuse Analyst (Verity) found when it checked the file for the reviewers
    agentReading: {
      type: {
        _id: false,
        agent: String, readable: Boolean, found: Boolean, startDate: String, endDate: String, confidence: String,
        stampPresent: Boolean, stampNote: String, signaturePresent: Boolean, issuer: String, summary: String,
        accepted: Boolean, issues: [String], days: Number, matchesStudent: Boolean, analyzedAt: Date,
      },
      default: undefined,
    },

    // The medical document. Private: only the student, their advisor and the Coordinator can open it
    evidence: { type: { _id: false, fileName: String, mime: String, size: Number, data: { type: Buffer, select: false } }, default: undefined },
  },
  { timestamps: true },
);

accommodationSchema.index({ student: 1, startDate: 1, endDate: 1 });

export default mongoose.model("AccommodationRequest", accommodationSchema);
