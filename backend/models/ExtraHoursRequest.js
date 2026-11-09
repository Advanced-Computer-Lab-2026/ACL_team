import mongoose from "mongoose";

const itemSchema = new mongoose.Schema(
  {
    courseCode: { type: String, required: true },
    courseName: String,
    hours: { type: Number, required: true, min: 1 },
    repeated: { type: Boolean, required: true },
    pricePerHour: { type: Number, required: true },
    subtotal: { type: Number, required: true },
  },
  { _id: false }
);

const schema = new mongoose.Schema(
  {
    student: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true, index: true },
    advisor: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true, index: true },
    items: { type: [itemSchema], required: true },
    requestedHours: { type: Number, required: true },
    totalCost: { type: Number, required: true },
    note: { type: String, trim: true, maxlength: 1000 },
    eligibility: {
      probation: Boolean,
      graduatingWithinOneYear: Boolean,
      standardAllowance: Number,
      maxExtraHours: Number,
      totalHoursAfter: Number,
    },
    // filled later by the coordinator (req 87) and the student (req 90)
    decision: { type: String, enum: ["pending", "approved", "rejected"], default: "pending", index: true },
    decisionNote: String,
    decidedBy: { type: mongoose.Schema.Types.ObjectId, ref: "User" },
    decidedAt: Date,
    settlementOption: { type: String, enum: ["payNow", "nextInstallment"] },
    // notAvailable until a coordinator decides. Approval sets
    // awaitingPaymentChoice. Req 90 sets choiceConfirmed when the student
    // saves payNow or nextInstallment. Later payment requirements set
    // paid, deferredToNextInstallment, failed, cancelled, or refunded.
    settlementStatus: { type: String, default: "notAvailable" },
  },
  { timestamps: true }
);

export default mongoose.model("ExtraHoursRequest", schema);