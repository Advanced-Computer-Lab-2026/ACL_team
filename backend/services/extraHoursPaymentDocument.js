// Requirement 94, checkpoint 1.
// Builds a payment receipt or a deferred-payment confirmation from one stored
// extra-hours financial record. This function only reads its argument. It does
// not accept a separate payment-details object, and it does not touch the
// database, the wallet, or a payment provider.

const PAYMENT_RECEIPT_TITLE = "Payment Receipt";
const DEFERRED_CONFIRMATION_TITLE = "Deferred-Payment Confirmation";
const PAID_STATUS = "Paid";
const OUTSTANDING_STATUS = "Payment Outstanding";
const PAYMENT_NOT_COLLECTED = "Payment has not yet been collected.";

const PAYMENT_METHOD_LABELS = {
  wallet: "Wallet",
  gateway: "Payment Gateway",
};

const INELIGIBLE_STATUSES = new Set(["failed", "cancelled", "refunded"]);

export class PaymentDocumentError extends Error {
  constructor(code, message) {
    super(message);
    this.name = "PaymentDocumentError";
    this.code = code;
  }
}

function ineligible(message) {
  throw new PaymentDocumentError("INELIGIBLE_RECORD", message);
}

function incomplete(message) {
  throw new PaymentDocumentError("INCOMPLETE_RECORD", message);
}

function storedText(value) {
  if (typeof value !== "string") {
    return "";
  }

  return value.trim();
}

function storedAmount(value) {
  if (typeof value !== "number" || !Number.isFinite(value) || value <= 0) {
    return null;
  }

  return value;
}

function storedDateIso(value) {
  if (value instanceof Date) {
    if (Number.isNaN(value.getTime())) {
      return "";
    }

    return value.toISOString();
  }

  if (typeof value !== "string" || value.trim() === "") {
    return "";
  }

  const parsed = new Date(value);

  if (Number.isNaN(parsed.getTime())) {
    return "";
  }

  return parsed.toISOString();
}

function requireText(value, message) {
  const text = storedText(value);

  if (!text) {
    incomplete(message);
  }

  return text;
}

function requireAmount(record) {
  const amount = storedAmount(record.amount);

  if (amount == null) {
    incomplete("The stored amount is missing.");
  }

  return amount;
}

function requireDate(record, message) {
  const date = storedDateIso(record.occurredAt);

  if (!date) {
    incomplete(message);
  }

  return date;
}

function paymentReceipt(record) {
  if (record.settlementOption !== "wallet" && record.settlementOption !== "gateway") {
    ineligible("A paid receipt has to be a wallet or gateway payment.");
  }

  if (storedText(record.deferredChargeReference)) {
    ineligible("A paid receipt cannot include a deferred charge.");
  }

  return {
    documentType: "paymentReceipt",
    title: PAYMENT_RECEIPT_TITLE,
    status: PAID_STATUS,
    paymentMethod: PAYMENT_METHOD_LABELS[record.settlementOption],
    amount: requireAmount(record),
    transactionReference: requireText(
      record.transactionReference,
      "A paid receipt needs a transaction reference."
    ),
    paymentDate: requireDate(record, "A paid receipt needs a payment date."),
    requestReference: requireText(
      record.requestReference,
      "A paid receipt needs the extra-hours request identifier."
    ),
  };
}

function deferredConfirmation(record) {
  if (record.settlementOption !== "deferred") {
    ineligible("A deferred confirmation has to be a deferred charge.");
  }

  if (storedText(record.transactionReference)) {
    ineligible("A deferred confirmation cannot include a transaction reference.");
  }

  return {
    documentType: "deferredPaymentConfirmation",
    title: DEFERRED_CONFIRMATION_TITLE,
    status: OUTSTANDING_STATUS,
    installment: requireText(
      record.installmentLabel,
      "A deferred confirmation needs the related installment."
    ),
    amountDue: requireAmount(record),
    confirmationDate: requireDate(
      record,
      "A deferred confirmation needs a confirmation date."
    ),
    deferredChargeReference: requireText(
      record.deferredChargeReference,
      "A deferred confirmation needs a deferred-charge reference."
    ),
    requestReference: requireText(
      record.requestReference,
      "A deferred confirmation needs the extra-hours request identifier."
    ),
    notice: PAYMENT_NOT_COLLECTED,
  };
}

// The record is the stored ExtraHoursFinancialRecord. Display names, dates,
// and amounts are taken from its stored fields. Aliases such as title,
// paymentMethod, paymentDate, and amountDue on the argument are ignored.
export function buildExtraHoursPaymentDocument(record) {
  if (record == null || typeof record !== "object" || Array.isArray(record)) {
    ineligible("A stored financial record is required.");
  }

  if (record.origin !== "payment" || storedText(record.demoKey)) {
    ineligible("Sample and non-payment records cannot be issued as payment documents.");
  }

  if (INELIGIBLE_STATUSES.has(record.status)) {
    ineligible("Failed, cancelled, and refunded records cannot be issued as payment documents.");
  }

  if (record.status === "paid") {
    return paymentReceipt(record);
  }

  if (record.status === "deferred") {
    return deferredConfirmation(record);
  }

  ineligible("This record cannot be issued as a payment document.");
}
