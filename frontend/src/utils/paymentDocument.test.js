import assert from "node:assert/strict";
import { test } from "node:test";

import {
  buildPaymentDocumentPdf,
  historyDocumentAction,
  keepDocumentResponse,
  paymentDocumentErrorMessage,
  readPaymentDocument,
} from "./paymentDocument.js";

const WALLET_PAID_AT = "2026-09-05T10:00:00.000Z";
const GATEWAY_PAID_AT = "2026-09-20T14:30:00.000Z";
const CONFIRMED_AT = "2026-10-01T10:00:00.000Z";

function historyRow(overrides = {}) {
  return {
    id: "507f1f77bcf86cd799439011",
    origin: "payment",
    status: "paid",
    settlementOption: "wallet",
    transactionReference: "debit-100",
    amount: 1,
    date: "1999-01-01T00:00:00.000Z",
    requestReference: "row-request",
    ...overrides,
  };
}

function walletDocument(overrides = {}) {
  return {
    document: {
      documentType: "paymentReceipt",
      title: "Payment Receipt",
      status: "Paid",
      paymentMethod: "Wallet",
      amount: 800,
      transactionReference: "debit-100",
      paymentDate: WALLET_PAID_AT,
      requestReference: "req-wallet-100",
      ...overrides,
    },
  };
}

function gatewayDocument() {
  return walletDocument({
    paymentMethod: "Payment Gateway",
    amount: 2400,
    transactionReference: "paymob-txn-555",
    paymentDate: GATEWAY_PAID_AT,
    requestReference: "req-gateway-200",
  });
}

function deferredDocument(overrides = {}) {
  return {
    document: {
      documentType: "deferredPaymentConfirmation",
      title: "Deferred-Payment Confirmation",
      status: "Payment Outstanding",
      installment: "Next university installment",
      amountDue: 1600,
      confirmationDate: CONFIRMED_AT,
      deferredChargeReference: "CHG-deferred-300",
      requestReference: "req-deferred-300",
      notice: "Payment has not yet been collected.",
      paymentMethod: "Wallet",
      amount: 1,
      ...overrides,
    },
  };
}

function line(preview, label) {
  return preview.lines.find((item) => item.label === label)?.value;
}

function pdfText(preview) {
  return buildPaymentDocumentPdf(preview).pdf.output();
}

test("paid wallet and gateway rows can open a receipt", () => {
  assert.deepEqual(historyDocumentAction(historyRow()), { label: "View receipt" });
  assert.deepEqual(
    historyDocumentAction(historyRow({
      settlementOption: "gateway",
      transactionReference: "paymob-txn-555",
    })),
    { label: "View receipt" }
  );
});

test("a deferred payment row can open a confirmation", () => {
  assert.deepEqual(
    historyDocumentAction(historyRow({
      status: "deferred",
      settlementOption: "deferred",
      transactionReference: undefined,
      deferredChargeReference: "CHG-deferred-300",
    })),
    { label: "View confirmation" }
  );
});

test("demo, failed, cancelled, refunded, and incomplete rows have no document action", () => {
  assert.equal(historyDocumentAction(historyRow({ origin: "demo" })), null);
  assert.equal(historyDocumentAction(historyRow({ status: "failed" })), null);
  assert.equal(historyDocumentAction(historyRow({ status: "cancelled" })), null);
  assert.equal(historyDocumentAction(historyRow({ status: "refunded" })), null);
  assert.equal(historyDocumentAction(historyRow({ transactionReference: " " })), null);
  assert.equal(
    historyDocumentAction(historyRow({
      status: "deferred",
      settlementOption: "deferred",
      transactionReference: undefined,
      deferredChargeReference: "",
    })),
    null
  );
  assert.equal(historyDocumentAction(historyRow({ id: "" })), null);
});

test("the receipt preview uses the server document rather than the history row", () => {
  const wallet = readPaymentDocument(walletDocument());
  const gateway = readPaymentDocument(gatewayDocument());

  assert.equal(wallet.title, "Payment Receipt");
  assert.equal(wallet.status, "Paid");
  assert.equal(line(wallet, "Amount"), "800 EGP");
  assert.equal(line(wallet, "Payment method"), "Wallet");
  assert.equal(line(wallet, "Transaction reference"), "debit-100");
  assert.equal(line(wallet, "Extra-hours request"), "req-wallet-100");
  assert.equal(wallet.filename, "payment-receipt-debit-100.pdf");
  assert.equal(line(gateway, "Payment method"), "Payment Gateway");
  assert.equal(line(gateway, "Amount"), "2,400 EGP");
  assert.equal(line(gateway, "Transaction reference"), "paymob-txn-555");
  assert.equal(gateway.filename, "payment-receipt-paymob-txn-555.pdf");
  assert.equal(wallet.notice, undefined);
});

test("the deferred preview stays an outstanding confirmation", () => {
  const preview = readPaymentDocument(deferredDocument());
  const rendered = JSON.stringify(preview);

  assert.equal(preview.title, "Deferred-Payment Confirmation");
  assert.equal(preview.status, "Payment Outstanding");
  assert.equal(preview.notice, "Payment has not yet been collected.");
  assert.equal(line(preview, "Installment"), "Next university installment");
  assert.equal(line(preview, "Amount due"), "1,600 EGP");
  assert.equal(line(preview, "Deferred-charge reference"), "CHG-deferred-300");
  assert.equal(line(preview, "Extra-hours request"), "req-deferred-300");
  assert.equal(line(preview, "Notice"), "Payment has not yet been collected.");
  assert.equal(preview.filename, "deferred-payment-confirmation-CHG-deferred-300.pdf");
  assert.equal(rendered.includes("Payment Receipt"), false);
  assert.equal(rendered.includes("\"Paid\""), false);
  assert.equal(line(preview, "Payment method"), undefined);
});

test("a malformed or mislabelled document is not shown", () => {
  assert.equal(readPaymentDocument({}), null);
  assert.equal(readPaymentDocument({ record: walletDocument().document }), null);
  assert.equal(
    readPaymentDocument(walletDocument({ title: "Deferred-Payment Confirmation" })),
    null
  );
  assert.equal(
    readPaymentDocument(walletDocument({ amount: "800" })),
    null
  );
  assert.equal(
    readPaymentDocument(deferredDocument({ status: "Paid", title: "Payment Receipt" })),
    null
  );
  assert.equal(
    readPaymentDocument(deferredDocument({ notice: "Paid" })),
    null
  );
  assert.equal(
    readPaymentDocument(deferredDocument({ installment: " " })),
    null
  );
});

test("filenames keep the reference and drop path characters", () => {
  const preview = readPaymentDocument(
    walletDocument({ transactionReference: "../../debit 100" })
  );

  assert.equal(preview.filename, "payment-receipt-debit-100.pdf");
  assert.equal(preview.filename.includes("/"), false);
  assert.equal(preview.filename.includes(".."), false);
});

test("a late response for another row is ignored", () => {
  assert.equal(keepDocumentResponse(1, 1), true);
  assert.equal(keepDocumentResponse(1, 2), false);
});

test("document errors stay on the safe message", () => {
  assert.equal(
    paymentDocumentErrorMessage({
      response: {
        status: 404,
        data: { error: { message: "That extra-hours financial record was not found." } },
      },
    }),
    "That extra-hours financial record was not found."
  );
  assert.equal(
    paymentDocumentErrorMessage({
      response: {
        status: 409,
        data: { error: { message: "Error\n    at getMyPaymentDocument (/secret/app.js:1:1)" } },
      },
    }),
    "That record cannot be issued as a payment document."
  );
  assert.equal(
    paymentDocumentErrorMessage({ response: { status: 403, data: {} } }),
    "Only advising students can view this document."
  );
  assert.equal(
    paymentDocumentErrorMessage({ response: { status: 401, data: {} } }),
    "You need to be signed in to view this document."
  );
  assert.equal(
    paymentDocumentErrorMessage(new Error("connect ECONNREFUSED 10.0.0.8:27017")),
    "The payment document could not be loaded."
  );
});

test("the PDF contains the server document and uses its filename", () => {
  const wallet = readPaymentDocument(walletDocument());
  const confirmation = readPaymentDocument(deferredDocument());
  const walletPdf = buildPaymentDocumentPdf(wallet);
  const confirmationPdf = buildPaymentDocumentPdf(confirmation);
  const walletText = walletPdf.pdf.output();
  const confirmationText = confirmationPdf.pdf.output();

  assert.equal(walletPdf.filename, "payment-receipt-debit-100.pdf");
  assert.equal(walletText.includes("Payment Receipt"), true);
  assert.equal(walletText.includes("800 EGP"), true);
  assert.equal(walletText.includes("Wallet"), true);
  assert.equal(walletText.includes("debit-100"), true);
  assert.equal(walletText.includes("req-wallet-100"), true);
  assert.equal(walletText.includes(line(wallet, "Payment date")), true);

  assert.equal(
    confirmationPdf.filename,
    "deferred-payment-confirmation-CHG-deferred-300.pdf"
  );
  assert.equal(confirmationText.includes("Deferred-Payment Confirmation"), true);
  assert.equal(confirmationText.includes("Payment Outstanding"), true);
  assert.equal(confirmationText.includes("1,600 EGP"), true);
  assert.equal(confirmationText.includes("Next university installment"), true);
  assert.equal(confirmationText.includes("CHG-deferred-300"), true);
  assert.equal(confirmationText.includes("req-deferred-300"), true);
  assert.equal(confirmationText.includes(line(confirmation, "Confirmation date")), true);
  assert.equal(confirmationText.includes("Payment has not yet been collected."), true);
  assert.equal(confirmationText.includes("Payment Receipt"), false);
  assert.equal(confirmationText.includes("(Paid)"), false);
});
