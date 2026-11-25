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

// One Paymob checkout. The client secret is never stored.
const gatewayAttemptSchema = new mongoose.Schema(
  {
    reference: { type: String },
    intentionId: { type: String },
    orderId: { type: String },
    transactionId: { type: String },
    amountPiastres: { type: Number },
    currency: { type: String },
    // pending, unknown, failed, or verified.
    outcome: { type: String },
    verifiedAt: { type: Date },
    failedAt: { type: Date },
    // Kept when a later capture replaces a verified decline on an archived attempt.
    declinedTransactionId: { type: String },
    declinedAt: { type: Date },
  },
  { _id: false }
);

// The one Paymob capture chosen as this request's payment.
// Card data and the checkout secret are not stored.
const settledCaptureSchema = new mongoose.Schema(
  {
    reference: { type: String },
    intentionId: { type: String },
    orderId: { type: String },
    transactionId: { type: String },
    amountPiastres: { type: Number },
    currency: { type: String },
    capturedAt: { type: Date },
  },
  { _id: false }
);

// A later verified capture for a different Paymob transaction.
// This records the external charge for investigation. It is not a refund.
const duplicateGatewayCaptureSchema = new mongoose.Schema(
  {
    reference: { type: String },
    orderId: { type: String },
    transactionId: { type: String },
    amountPiastres: { type: Number },
    currency: { type: String },
    detectedAt: { type: Date },
  },
  { _id: false }
);

// Courses this activation added, or approved courses already on the schedule.
// Optional. Existing requests leave it unset until a later checkpoint records it.
const activationCourseSchema = new mongoose.Schema(
  {
    course: { type: mongoose.Schema.Types.ObjectId, ref: "Course" },
    courseCode: { type: String, trim: true },
    creditHours: { type: Number, min: 0 },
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
    decision: { type: String, enum: ["pending", "approved", "rejected", "withdrawn"], default: "pending", index: true },
    decisionNote: String,
    decidedBy: { type: mongoose.Schema.Types.ObjectId, ref: "User" },
    decidedAt: Date,
    withdrawnAt: Date,
    // Last time the requesting advisor changed the courses, hours or note while it was pending
    editedAt: Date,
  withdrawnBy: { type: mongoose.Schema.Types.ObjectId, ref: "User" },
    settlementOption: { type: String, enum: ["payNow", "nextInstallment"] },
    // notAvailable until a coordinator decides. Approval sets
    // awaitingPaymentChoice. Req 90 sets choiceConfirmed when the student
    // saves payNow or nextInstallment. Later payment requirements set
    // paid, deferredToNextInstallment, failed, cancelled, or refunded.
    settlementStatus: { type: String, default: "notAvailable" },
    // Set only by an explicit schedule link. Never defaulted to the current term.
    term: { type: mongoose.Schema.Types.ObjectId, ref: "AcademicTerm" },
    schedule: { type: mongoose.Schema.Types.ObjectId, ref: "StudentSchedule" },
    // Set when a verified payment applies this request.
    paidAt: { type: Date },
    paymentMethod: { type: String, enum: ["wallet", "gateway"] },
    // The live Paymob attempt. The client secret is not stored.
    // A retry replaces this with the new attempt and keeps the old one in
    // previousGatewayAttempts, including its order reference.
    gatewayAttempt: { type: gatewayAttemptSchema },
    // Archived Paymob attempts, oldest first. Req 93 keeps every order
    // reference so a later capture can be matched. This is not deleted when
    // a new checkout is reserved.
    previousGatewayAttempts: { type: [gatewayAttemptSchema] },
    // Set when the first verified capture is accepted. Later captures stay
    // in duplicateGatewayCaptures.
    settledCapture: { type: settledCaptureSchema },
    duplicateGatewayCaptures: { type: [duplicateGatewayCaptureSchema] },
    // Filled when a next-installment confirmation is stored. Absent until then.
    // This is an outstanding charge, not a payment.
    deferredConfirmation: {
      financialRecord: { type: mongoose.Schema.Types.ObjectId, ref: "ExtraHoursFinancialRecord" },
      deferredChargeReference: { type: String, trim: true },
      installmentLabel: { type: String, trim: true },
      amount: { type: Number, min: 0.01 },
      confirmedAt: { type: Date },
    },
    // Filled only after the approved hours are applied to the linked schedule.
    activation: {
      schedule: { type: mongoose.Schema.Types.ObjectId, ref: "StudentSchedule" },
      extraHoursApplied: { type: Number, min: 0 },
      appliedAt: { type: Date },
      addedCourses: { type: [activationCourseSchema], default: undefined },
      alreadyPresent: { type: [activationCourseSchema], default: undefined },
    },
  },
  { timestamps: true }
);

schema.index(
  { "gatewayAttempt.reference": 1 },
  { unique: true, sparse: true, name: "one_gateway_attempt_reference" }
);
schema.index(
  { "gatewayAttempt.transactionId": 1 },
  { unique: true, sparse: true, name: "one_gateway_transaction" }
);

export default mongoose.model("ExtraHoursRequest", schema);