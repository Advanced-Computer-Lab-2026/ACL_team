import mongoose from "mongoose";

export const REQUEST_STATUSES = ["AwaitingPayment", "Pending", "MoreInfoNeeded", "Approved", "Rejected", "Issued", "Cancelled"];
export const PAYMENT_STATUSES = ["NotRequired", "Pending", "Paid", "Failed", "Refunded"];
// A request is "open" while it is still on its way to a document
export const OPEN_STATUSES = ["AwaitingPayment", "Pending", "MoreInfoNeeded", "Approved"];

/*
| A student's request for an official document (feature 4, step 3). What the document type said at the moment of the
| request (fee, approvals, validity) is copied here, so a later change by the Administrator never alters a request
| that was already paid for. Payment, approvals and issuance are all recorded on the request.
*/
const documentRequestSchema = new mongoose.Schema(
  {
    // Shown to people, e.g. REQ-2026-000042
    requestId: { type: String, required: true, unique: true },
    student: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true },
    documentType: { type: mongoose.Schema.Types.ObjectId, ref: "DocumentType", required: true },
    typeKey: { type: String, required: true },
    typeName: { type: String, required: true },
    templateKey: { type: String, required: true },
    fee: { type: Number, required: true, min: 0 },
    approvalFlow: { type: [{ type: String, enum: ["advisor", "coordinator"] }], default: [] },
    validityDays: { type: Number, default: null },
    disclosedFields: { type: [String], default: [] },

    purpose: { type: String, trim: true, maxlength: 200, default: "" },
    language: { type: String, enum: ["en", "ar"], default: "en" },

    status: { type: String, enum: REQUEST_STATUSES, required: true },
    // The role whose approval is next; empty when nobody has to act
    awaiting: { type: String, enum: ["advisor", "coordinator"], default: null },
    // Decisions made so far (step 4)
    approvals: [
      {
        _id: false,
        role: { type: String, enum: ["advisor", "coordinator"], required: true },
        approver: { type: mongoose.Schema.Types.ObjectId, ref: "User" },
        decision: { type: String, enum: ["approved", "rejected", "moreInfo"], required: true },
        reason: { type: String, trim: true, default: "" },
        // Only for an advisor's approval of a recommendation letter: the text the advisor wrote
        recommendationText: { type: String, trim: true, maxlength: 1500 },
        decidedAt: { type: Date, default: Date.now },
      },
    ],

    // What the student answered when an approver asked for more information
    studentReplies: [{ _id: false, message: { type: String, trim: true, maxlength: 1000 }, at: { type: Date, default: Date.now } }],
    issuedDocument: { type: mongoose.Schema.Types.ObjectId, ref: "IssuedDocument" },

    paymentStatus: { type: String, enum: PAYMENT_STATUSES, required: true },
    amountPaid: { type: Number, default: 0, min: 0 },
    // How the fee was paid. A card is entered on Paymob's own page: only the last four digits ever reach us.
    paymentMethod: { type: String, enum: ["none", "wallet", "card"], default: "none" },
    cardLast4: { type: String },
    cardBrand: { type: String },
    // The card payment with Paymob: our reference for it, and what Paymob answers with
    gateway: {
      _id: false,
      reference: { type: String },
      amountPiastres: { type: Number },
      intentionId: { type: String },
      orderId: { type: String },
      transactionId: { type: String },
    },
    paymentTransaction: { type: mongoose.Schema.Types.ObjectId, ref: "WalletTransaction" },
    // true while the request is on its way; the index below allows one open request per student and document
    open: { type: Boolean, default: true },
    submittedAt: { type: Date, default: Date.now },
  },
  { timestamps: true },
);

documentRequestSchema.index({ student: 1, submittedAt: -1 });
documentRequestSchema.index({ awaiting: 1, status: 1 });
documentRequestSchema.index({ "gateway.reference": 1 }, { unique: true, sparse: true });
documentRequestSchema.index({ student: 1, typeKey: 1 }, { unique: true, partialFilterExpression: { open: true } });

export default mongoose.model("DocumentRequest", documentRequestSchema);
