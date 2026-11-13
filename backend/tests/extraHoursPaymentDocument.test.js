import { readFileSync } from "node:fs";
import assert from "node:assert/strict";
import { test } from "node:test";

import {
  buildExtraHoursPaymentDocument,
  PaymentDocumentError,
} from "../services/extraHoursPaymentDocument.js";

const WALLET_PAID_AT = "2026-09-05T10:00:00.000Z";
const GATEWAY_PAID_AT = "2026-09-20T14:30:00.000Z";
const CONFIRMED_AT = "2026-10-01T10:00:00.000Z";

function paidWallet(overrides = {}) {
  return {
    origin: "payment",
    status: "paid",
    settlementOption: "wallet",
    transactionReference: "debit-100",
    amount: 800,
    occurredAt: new Date(WALLET_PAID_AT),
    requestReference: "req-wallet-100",
    ...overrides,
  };
}

function paidGateway(overrides = {}) {
  return {
    origin: "payment",
    status: "paid",
    settlementOption: "gateway",
    transactionReference: "paymob-txn-555",
    amount: 2400,
    occurredAt: new Date(GATEWAY_PAID_AT),
    requestReference: "req-gateway-200",
    ...overrides,
  };
}

function deferred(overrides = {}) {
  return {
    origin: "payment",
    status: "deferred",
    settlementOption: "deferred",
    deferredChargeReference: "CHG-deferred-300",
    installmentLabel: "Next university installment",
    amount: 1600,
    occurredAt: new Date(CONFIRMED_AT),
    requestReference: "req-deferred-300",
    ...overrides,
  };
}

function rejectionCode(record) {
  try {
    buildExtraHoursPaymentDocument(record);
  } catch (error) {
    assert.equal(error instanceof PaymentDocumentError, true);
    return error.code;
  }

  assert.fail("expected the record to be rejected");
}

test("a paid wallet record becomes a payment receipt", () => {
  const document = buildExtraHoursPaymentDocument(paidWallet());

  assert.deepEqual(document, {
    documentType: "paymentReceipt",
    title: "Payment Receipt",
    status: "Paid",
    paymentMethod: "Wallet",
    amount: 800,
    transactionReference: "debit-100",
    paymentDate: WALLET_PAID_AT,
    requestReference: "req-wallet-100",
  });
});

test("a paid gateway record names the payment gateway and its transaction reference", () => {
  const document = buildExtraHoursPaymentDocument(paidGateway());

  assert.equal(document.title, "Payment Receipt");
  assert.equal(document.status, "Paid");
  assert.equal(document.paymentMethod, "Payment Gateway");
  assert.equal(document.amount, 2400);
  assert.equal(document.transactionReference, "paymob-txn-555");
  assert.equal(document.paymentDate, GATEWAY_PAID_AT);
  assert.equal(document.requestReference, "req-gateway-200");
  assert.equal(document.notice, undefined);
  assert.equal(JSON.stringify(document).includes("Deferred-Payment Confirmation"), false);
  assert.equal(JSON.stringify(document).includes("Payment Outstanding"), false);
});

test("a deferred record becomes an outstanding confirmation", () => {
  const document = buildExtraHoursPaymentDocument(deferred());

  assert.deepEqual(document, {
    documentType: "deferredPaymentConfirmation",
    title: "Deferred-Payment Confirmation",
    status: "Payment Outstanding",
    installment: "Next university installment",
    amountDue: 1600,
    confirmationDate: CONFIRMED_AT,
    deferredChargeReference: "CHG-deferred-300",
    requestReference: "req-deferred-300",
    notice: "Payment has not yet been collected.",
  });
  assert.equal(JSON.stringify(document).includes("Payment Receipt"), false);
  assert.equal(JSON.stringify(document).includes("\"Paid\""), false);
  assert.equal(document.paymentMethod, undefined);
  assert.equal(document.transactionReference, undefined);
});

test("dates and references come from the stored record fields", () => {
  const wallet = buildExtraHoursPaymentDocument(
    paidWallet({
      occurredAt: "2026-11-02T08:15:00.000Z",
      paymentDate: "1999-01-01T00:00:00.000Z",
      reference: "client-reference",
      transactionId: "client-transaction",
    })
  );
  const confirmation = buildExtraHoursPaymentDocument(
    deferred({
      occurredAt: "2026-11-03T09:45:00.000Z",
      confirmationDate: "1999-01-01T00:00:00.000Z",
      installment: "Client installment",
      amountDue: 1,
    })
  );

  assert.equal(wallet.paymentDate, "2026-11-02T08:15:00.000Z");
  assert.equal(wallet.transactionReference, "debit-100");
  assert.equal(wallet.requestReference, "req-wallet-100");
  assert.equal(confirmation.confirmationDate, "2026-11-03T09:45:00.000Z");
  assert.equal(confirmation.installment, "Next university installment");
  assert.equal(confirmation.amountDue, 1600);
  assert.equal(confirmation.deferredChargeReference, "CHG-deferred-300");
  assert.equal(confirmation.requestReference, "req-deferred-300");
});

test("client-supplied labels cannot turn a wallet payment into another document", () => {
  const document = buildExtraHoursPaymentDocument(
    paidWallet({
      title: "Deferred-Payment Confirmation",
      statusLabel: "Payment Outstanding",
      paymentMethod: "Payment Gateway",
      notice: "Payment has not yet been collected.",
      amountDue: 1,
    })
  );

  assert.equal(document.title, "Payment Receipt");
  assert.equal(document.status, "Paid");
  assert.equal(document.paymentMethod, "Wallet");
  assert.equal(document.amount, 800);
  assert.equal(document.notice, undefined);
});

test("client-supplied receipt labels cannot relabel a deferred confirmation", () => {
  const document = buildExtraHoursPaymentDocument(
    deferred({
      title: "Payment Receipt",
      statusLabel: "Paid",
      paymentMethod: "Wallet",
      notice: "Paid in full",
    })
  );

  assert.equal(document.title, "Deferred-Payment Confirmation");
  assert.equal(document.status, "Payment Outstanding");
  assert.equal(document.notice, "Payment has not yet been collected.");
  assert.equal(document.paymentMethod, undefined);
});

test("demo, failed, cancelled, and refunded records are rejected", () => {
  assert.equal(rejectionCode(paidWallet({ origin: "demo" })), "INELIGIBLE_RECORD");
  assert.equal(rejectionCode(deferred({ origin: "demo" })), "INELIGIBLE_RECORD");
  assert.equal(
    rejectionCode(paidWallet({ demoKey: "demo-req98-paid-wallet" })),
    "INELIGIBLE_RECORD"
  );
  assert.equal(
    rejectionCode(
      paidGateway({
        status: "failed",
        transactionReference: "DEMO-TXN-GATEWAY-FAILED",
      })
    ),
    "INELIGIBLE_RECORD"
  );
  assert.equal(rejectionCode(paidWallet({ status: "cancelled" })), "INELIGIBLE_RECORD");
  assert.equal(rejectionCode(paidWallet({ status: "refunded" })), "INELIGIBLE_RECORD");
  assert.equal(rejectionCode(null), "INELIGIBLE_RECORD");
  assert.equal(rejectionCode(paidWallet({ settlementOption: "deferred" })), "INELIGIBLE_RECORD");
  assert.equal(rejectionCode(deferred({ settlementOption: "wallet" })), "INELIGIBLE_RECORD");
  assert.equal(
    rejectionCode(paidWallet({ deferredChargeReference: "CHG-should-not-exist" })),
    "INELIGIBLE_RECORD"
  );
  assert.equal(
    rejectionCode(deferred({ transactionReference: "client-txn" })),
    "INELIGIBLE_RECORD"
  );
});

test("incomplete paid and deferred records are rejected", () => {
  assert.equal(rejectionCode(paidWallet({ transactionReference: "  " })), "INCOMPLETE_RECORD");
  assert.equal(rejectionCode(paidGateway({ transactionReference: 555 })), "INCOMPLETE_RECORD");
  assert.equal(rejectionCode(paidWallet({ amount: undefined })), "INCOMPLETE_RECORD");
  assert.equal(rejectionCode(paidGateway({ amount: 0 })), "INCOMPLETE_RECORD");
  assert.equal(rejectionCode(paidGateway({ amount: "2400" })), "INCOMPLETE_RECORD");
  assert.equal(rejectionCode(paidWallet({ occurredAt: undefined })), "INCOMPLETE_RECORD");
  assert.equal(rejectionCode(paidWallet({ occurredAt: "not-a-date" })), "INCOMPLETE_RECORD");
  assert.equal(rejectionCode(paidWallet({ requestReference: "" })), "INCOMPLETE_RECORD");
  assert.equal(rejectionCode(deferred({ installmentLabel: " " })), "INCOMPLETE_RECORD");
  assert.equal(rejectionCode(deferred({ deferredChargeReference: "" })), "INCOMPLETE_RECORD");
  assert.equal(rejectionCode(deferred({ amount: null })), "INCOMPLETE_RECORD");
  assert.equal(rejectionCode(deferred({ occurredAt: undefined })), "INCOMPLETE_RECORD");
  assert.equal(rejectionCode(deferred({ requestReference: "" })), "INCOMPLETE_RECORD");
});

test("building a document does not change the stored record or call payment services", () => {
  const record = Object.freeze(paidWallet());
  const before = JSON.stringify(record);
  const document = buildExtraHoursPaymentDocument(record);

  assert.equal(JSON.stringify(record), before);
  assert.equal(document.transactionReference, "debit-100");
  assert.equal(buildExtraHoursPaymentDocument.length, 1);

  const source = readFileSync(
    new URL("../services/extraHoursPaymentDocument.js", import.meta.url),
    "utf8"
  );
  assert.equal(source.includes("mongoose"), false);
  assert.equal(source.includes("extraHoursWalletPaymentService"), false);
  assert.equal(source.includes("extraHoursGatewayPaymentService"), false);
  assert.equal(source.includes("extraHoursInstallmentConfirmationService"), false);
  assert.equal(source.includes("paymob"), false);
});
