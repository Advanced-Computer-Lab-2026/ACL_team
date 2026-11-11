import mongoose from "mongoose";

// One movement in a student's wallet. The current balance is
// User.walletBalance; these rows are its history.
const walletTransactionSchema = new mongoose.Schema(
  {
    student: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      required: true,
    },
    // credit = money in (refunds), debit = money out (payments)
    type: { type: String, required: true, enum: ["credit", "debit"] },
    // Always positive; the type gives the direction. In EGP.
    amount: { type: Number, required: true, min: 0.01 },
    description: { type: String, required: true, trim: true },
    // The wallet balance right after this transaction
    balanceAfter: { type: Number, required: true, min: 0 },
    // The request or payment this transaction belongs to (Sprint 2 models)
    relatedType: { type: String },
    relatedId: { type: mongoose.Schema.Types.ObjectId },
  },
  { timestamps: true }
);

// Loading a student's history, newest first
walletTransactionSchema.index({ student: 1, createdAt: -1 });

// One wallet debit per extra-hours request. Rows without this related type,
// including seeded history, are outside the index.
walletTransactionSchema.index(
  { relatedId: 1 },
  {
    unique: true,
    partialFilterExpression: {
      relatedType: "extraHoursRequest",
      type: "debit",
    },
  }
);

// One reversal credit per extra-hours request. Debits and unrelated credits,
// including seeded wallet history, stay outside this index.
walletTransactionSchema.index(
  { relatedId: 1 },
  {
    unique: true,
    name: "one_extra_hours_reversal_credit",
    partialFilterExpression: {
      relatedType: "extraHoursRequest",
      type: "credit",
    },
  }
);

const WalletTransaction = mongoose.model(
  "WalletTransaction",
  walletTransactionSchema
);

export default WalletTransaction;
