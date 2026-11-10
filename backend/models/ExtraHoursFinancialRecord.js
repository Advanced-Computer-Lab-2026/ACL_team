import mongoose from "mongoose";

// One extra-hours financial record: a wallet payment, a gateway payment,
// or a charge deferred to the next installment.
//
// This list is separate from WalletTransaction. A deferred charge never
// moves wallet money, and a gateway payment does not either. Later payment
// code (Reqs 90–94 and 102) will insert rows with origin "payment".
// The demo seed inserts origin "demo" and never changes a wallet balance.
//
// Req 98 reads this collection. Req 97 reads one student's rows, Req 99
// searches the list, Req 100 filters it, and Req 101 reads one record by id.
// Req 127 exports that same filtered list as CSV. Export does not write
// records, wallets, or payments.
const SETTLEMENT_OPTIONS = ["wallet", "gateway", "deferred"];
const STATUSES = ["paid", "deferred", "failed", "cancelled", "refunded"];

const extraHoursFinancialRecordSchema = new mongoose.Schema(
  {
    student: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      required: true,
    },
    // Shown as the request, and later searched by Req 99.
    // A text id, not a link to an extra-hours request document: that model
    // does not exist yet, and demo rows must not invent approved requests.
    requestReference: { type: String, required: true, trim: true },
    // EGP
    amount: { type: Number, required: true, min: 0.01 },
    // How the student settled the charge: wallet, payment gateway, or the
    // next university installment.
    settlementOption: {
      type: String,
      required: true,
      enum: SETTLEMENT_OPTIONS,
    },
    // Set for wallet and gateway records. Req 98 shows this or the deferred
    // reference, whichever applies.
    transactionReference: { type: String, trim: true },
    // Set for a charge added to the next installment.
    deferredChargeReference: { type: String, trim: true },
    // The payment date, the failed-attempt date, or the deferral confirmation date.
    occurredAt: { type: Date, required: true },
    status: {
      type: String,
      required: true,
      enum: STATUSES,
    },
    // "demo" rows are sample data. Future payment flows set "payment".
    origin: {
      type: String,
      required: true,
      enum: ["demo", "payment"],
      default: "payment",
    },
    // Set only on demo rows so the seed can find them again and skip duplicates.
    // Real payment rows leave this empty. The index is sparse, so many
    // payment rows can omit it.
    demoKey: { type: String, trim: true },
    // Req 94: a deferred confirmation names the installment. Not shown on the
    // Req 98 list.
    installmentLabel: { type: String, trim: true },
    // Req 102 keeps the reversal on the same record instead of deleting it.
    reversedAt: { type: Date },
    reversalNote: { type: String, trim: true },
    // The signed-in coordinator or administrator who reversed this charge.
    reversedBy: { type: mongoose.Schema.Types.ObjectId, ref: "User" },
  },
  { timestamps: true }
);

extraHoursFinancialRecordSchema.pre("validate", function checkReference() {
  const hasTransaction = Boolean(this.transactionReference);
  const hasDeferred = Boolean(this.deferredChargeReference);

  if (this.settlementOption === "deferred") {
    if (!hasDeferred || hasTransaction) {
      this.invalidate(
        "deferredChargeReference",
        "A deferred record needs a deferred-charge reference and no transaction reference."
      );
    }
    return;
  }

  if (!hasTransaction || hasDeferred) {
    this.invalidate(
      "transactionReference",
      "A wallet or gateway record needs a transaction reference and no deferred-charge reference."
    );
  }
});

extraHoursFinancialRecordSchema.index(
  { demoKey: 1 },
  { unique: true, sparse: true }
);
extraHoursFinancialRecordSchema.index({ occurredAt: -1 });
extraHoursFinancialRecordSchema.index({ student: 1, occurredAt: -1 });
extraHoursFinancialRecordSchema.index({ requestReference: 1 });
extraHoursFinancialRecordSchema.index(
  { transactionReference: 1 },
  { sparse: true }
);
extraHoursFinancialRecordSchema.index(
  { deferredChargeReference: 1 },
  { sparse: true }
);

// One real paid record per request. The key includes origin and status so it
// does not replace the general requestReference search index. Demo rows use
// origin "demo", so they stay out of this index and cannot stand in for a payment.
extraHoursFinancialRecordSchema.index(
  { requestReference: 1, origin: 1, status: 1 },
  {
    unique: true,
    name: "one_paid_payment_per_request",
    partialFilterExpression: {
      origin: "payment",
      status: "paid",
    },
  }
);

// One real deferred charge per request. Uniqueness is on requestReference.
// The partial filter admits only payment rows that are still deferred, so
// demo rows and paid payments stay outside this index. This is the existing
// database index of the same name.
extraHoursFinancialRecordSchema.index(
  { requestReference: 1 },
  {
    unique: true,
    name: "one_deferred_payment_per_request",
    partialFilterExpression: {
      origin: "payment",
      settlementOption: "deferred",
      status: "deferred",
    },
  }
);

const ExtraHoursFinancialRecord = mongoose.model(
  "ExtraHoursFinancialRecord",
  extraHoursFinancialRecordSchema
);

export default ExtraHoursFinancialRecord;
