import User from "../models/User.js";
import WalletTransaction from "../models/WalletTransaction.js";

function serializeTransaction(transaction) {
  return {
    id: String(transaction._id),
    type: transaction.type,
    amount: transaction.amount,
    date: new Date(transaction.createdAt).toISOString(),
    description: transaction.description,
    relatedType: transaction.relatedType ?? null,
    relatedId: transaction.relatedId == null ? null : String(transaction.relatedId),
    balanceAfter: transaction.balanceAfter,
  };
}

// Reads the signed-in student's stored balance and history. The current
// balance is User.walletBalance; transaction rows are not summed.
export async function getWallet(studentId) {
  const user = await User.findById(studentId).select("walletBalance").lean();
  const transactions = await WalletTransaction.find({ student: studentId })
    .sort({ createdAt: -1 })
    .lean();

  return {
    balance: user?.walletBalance ?? 0,
    transactions: transactions.map(serializeTransaction),
  };
}
