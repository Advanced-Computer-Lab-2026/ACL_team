import { jsPDF } from "jspdf";

const RECEIPT_TITLE = "Payment Receipt";
const CONFIRMATION_TITLE = "Deferred-Payment Confirmation";
const PAID_STATUS = "Paid";
const OUTSTANDING_STATUS = "Payment Outstanding";
const NOT_COLLECTED = "Payment has not yet been collected.";
const PAYMENT_METHODS = new Set(["Wallet", "Payment Gateway"]);

function text(value) {
  if (typeof value !== "string") {
    return "";
  }

  return value.trim();
}

function amount(value) {
  if (typeof value !== "number" || !Number.isFinite(value) || value <= 0) {
    return null;
  }

  return value;
}

function dateIso(value) {
  if (typeof value !== "string" || value.trim() === "") {
    return "";
  }

  const parsed = new Date(value);

  if (Number.isNaN(parsed.getTime())) {
    return "";
  }

  return parsed.toISOString();
}

export function formatDocumentAmount(value) {
  const formatted = value.toLocaleString("en-US", {
    minimumFractionDigits: 0,
    maximumFractionDigits: 2,
  });
  return `${formatted} EGP`;
}

export function formatDocumentDate(iso) {
  return new Date(iso).toLocaleString("en-GB", {
    day: "numeric",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    timeZone: "UTC",
  });
}

export function sanitizeFilenamePart(value) {
  const cleaned = text(value)
    .replace(/[^A-Za-z0-9._-]+/g, "-")
    .replace(/^[-.]+|[-.]+$/g, "")
    .slice(0, 80);

  return cleaned || "document";
}

export function paymentDocumentFilename(kind, reference) {
  const prefix =
    kind === "deferredPaymentConfirmation"
      ? "deferred-payment-confirmation"
      : "payment-receipt";

  return `${prefix}-${sanitizeFilenamePart(reference)}.pdf`;
}

// The history row only decides whether a document can be requested.
// Amounts, dates, and references shown later come from the document endpoint.
export function historyDocumentAction(record) {
  if (!record || typeof record !== "object" || Array.isArray(record)) {
    return null;
  }

  if (record.origin !== "payment" || !text(record.id)) {
    return null;
  }

  if (
    record.status === "paid" &&
    (record.settlementOption === "wallet" || record.settlementOption === "gateway") &&
    text(record.transactionReference)
  ) {
    return { label: "View receipt" };
  }

  if (
    record.status === "deferred" &&
    record.settlementOption === "deferred" &&
    text(record.deferredChargeReference)
  ) {
    return { label: "View confirmation" };
  }

  return null;
}

function receiptPreview(document) {
  const paidAmount = amount(document.amount);
  const paidAt = dateIso(document.paymentDate);
  const reference = text(document.transactionReference);
  const requestReference = text(document.requestReference);

  if (
    document.title !== RECEIPT_TITLE ||
    document.status !== PAID_STATUS ||
    !PAYMENT_METHODS.has(document.paymentMethod) ||
    paidAmount == null ||
    !paidAt ||
    !reference ||
    !requestReference
  ) {
    return null;
  }

  return {
    kind: "paymentReceipt",
    title: RECEIPT_TITLE,
    status: PAID_STATUS,
    filename: paymentDocumentFilename("paymentReceipt", reference),
    lines: [
      { label: "Status", value: PAID_STATUS },
      { label: "Amount", value: formatDocumentAmount(paidAmount) },
      { label: "Payment method", value: document.paymentMethod },
      { label: "Transaction reference", value: reference },
      { label: "Payment date", value: formatDocumentDate(paidAt) },
      { label: "Extra-hours request", value: requestReference },
    ],
  };
}

function confirmationPreview(document) {
  const due = amount(document.amountDue);
  const confirmedAt = dateIso(document.confirmationDate);
  const reference = text(document.deferredChargeReference);
  const requestReference = text(document.requestReference);
  const installment = text(document.installment);

  if (
    document.title !== CONFIRMATION_TITLE ||
    document.status !== OUTSTANDING_STATUS ||
    document.notice !== NOT_COLLECTED ||
    due == null ||
    !confirmedAt ||
    !reference ||
    !requestReference ||
    !installment
  ) {
    return null;
  }

  return {
    kind: "deferredPaymentConfirmation",
    title: CONFIRMATION_TITLE,
    status: OUTSTANDING_STATUS,
    notice: NOT_COLLECTED,
    filename: paymentDocumentFilename("deferredPaymentConfirmation", reference),
    lines: [
      { label: "Status", value: OUTSTANDING_STATUS },
      { label: "Installment", value: installment },
      { label: "Amount due", value: formatDocumentAmount(due) },
      { label: "Confirmation date", value: formatDocumentDate(confirmedAt) },
      { label: "Deferred-charge reference", value: reference },
      { label: "Extra-hours request", value: requestReference },
      { label: "Notice", value: NOT_COLLECTED },
    ],
  };
}

// Accepts the JSON body from GET /api/me/extra-hours/financial-records/:id.
export function readPaymentDocument(payload) {
  const document = payload?.document;

  if (!document || typeof document !== "object" || Array.isArray(document)) {
    return null;
  }

  if (document.documentType === "paymentReceipt") {
    return receiptPreview(document);
  }

  if (document.documentType === "deferredPaymentConfirmation") {
    return confirmationPreview(document);
  }

  return null;
}

export function keepDocumentResponse(requestId, currentId) {
  return requestId === currentId;
}

const STATUS_MESSAGES = {
  401: "You need to be signed in to view this document.",
  403: "Only advising students can view this document.",
  404: "That payment document was not found.",
  409: "That record cannot be issued as a payment document.",
};

export function paymentDocumentErrorMessage(error) {
  const status = error?.response?.status;
  const message = error?.response?.data?.error?.message;

  if (typeof message === "string") {
    const trimmed = message.trim();

    if (
      trimmed &&
      trimmed.length <= 240 &&
      !trimmed.includes("\n") &&
      !/at\s+\S+\s+\(/.test(trimmed)
    ) {
      return trimmed;
    }
  }

  if (STATUS_MESSAGES[status]) {
    return STATUS_MESSAGES[status];
  }

  return "The payment document could not be loaded.";
}

export function buildPaymentDocumentPdf(preview) {
  const doc = new jsPDF({ compress: false });
  doc.setFont("times", "bold");
  doc.setFontSize(16);
  const titleLines = doc.splitTextToSize(preview.title, 180);
  doc.text(titleLines, 105, 22, { align: "center" });

  doc.setFont("times", "normal");
  doc.setFontSize(12);
  let y = 22 + titleLines.length * 8 + 8;

  for (const line of preview.lines) {
    const wrapped = doc.splitTextToSize(`${line.label}: ${line.value}`, 180);
    if (y + wrapped.length * 7 > 280) {
      doc.addPage();
      y = 20;
    }
    doc.text(wrapped, 14, y);
    y += wrapped.length * 7 + 4;
  }

  return { filename: preview.filename, pdf: doc };
}
