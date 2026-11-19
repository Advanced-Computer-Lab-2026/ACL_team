import { describe, test } from "node:test";
import assert from "node:assert/strict";

import { historyOf, statusLabelOf } from "../services/extraHoursHistory.js";

const base = {
  createdAt: new Date("2026-11-01T10:00:00Z"),
  advisor: { fullName: "Sara Ahmed" },
  note: "Needs the course to graduate",
};
const approved = { ...base, decision: "approved", decidedAt: new Date("2026-11-02T10:00:00Z"), decidedBy: { fullName: "Coordinator" }, decisionNote: "Fine" };
const record = (status, extra = {}) => ({
  _id: status,
  status,
  amount: 2400,
  settlementOption: "wallet",
  transactionReference: "WAL-1",
  occurredAt: new Date("2026-11-03T10:00:00Z"),
  ...extra,
});

describe("extra-hours status and decision history (Req 95)", () => {
  test("the current status is one of the statuses in the requirement", () => {
    assert.equal(statusLabelOf({ decision: "pending" }), "Pending");
    assert.equal(statusLabelOf({ decision: "rejected" }), "Rejected");
    assert.equal(statusLabelOf({ decision: "withdrawn" }), "Withdrawn");
    assert.equal(statusLabelOf({ decision: "approved", settlementStatus: "awaitingPaymentChoice" }), "Awaiting Payment Choice");
    assert.equal(statusLabelOf({ decision: "approved", settlementStatus: "paid" }), "Paid");
    assert.equal(statusLabelOf({ decision: "approved", settlementStatus: "deferredToNextInstallment" }), "Deferred to Next Installment");
    assert.equal(statusLabelOf({ decision: "approved", settlementStatus: "failed" }), "Failed");
    assert.equal(statusLabelOf({ decision: "approved", settlementStatus: "cancelled" }), "Cancelled");
    assert.equal(statusLabelOf({ decision: "approved", settlementStatus: "refunded" }), "Refunded");
  });

  test("a pending request shows it was submitted and is waiting for the Coordinator", () => {
    const events = historyOf({ ...base, decision: "pending" });

    assert.deepEqual(events.map((e) => e.key), ["submitted", "waiting"]);
    assert.equal(events[0].by, "Sara Ahmed");
  });

  test("a rejected request shows the Coordinator, the date and the note, and nothing after it", () => {
    const events = historyOf({ ...approved, decision: "rejected", decisionNote: "Not needed" });

    assert.deepEqual(events.map((e) => e.label), ["Request submitted", "Rejected by the Coordinator"]);
    assert.equal(events[1].by, "Coordinator");
    assert.equal(events[1].note, "Not needed");
  });

  test("an approved request waits for the payment choice, then shows what happened to it", () => {
    assert.deepEqual(
      historyOf({ ...approved, settlementStatus: "awaitingPaymentChoice" }).map((e) => e.label),
      ["Request submitted", "Approved by the Coordinator", "Awaiting Payment Choice"]
    );
    assert.deepEqual(
      historyOf({ ...approved, settlementStatus: "paid" }, [record("paid")]).map((e) => e.label),
      ["Request submitted", "Approved by the Coordinator", "Awaiting Payment Choice", "Paid"]
    );
    assert.deepEqual(
      historyOf({ ...approved, settlementStatus: "deferredToNextInstallment" }, [record("deferred", { settlementOption: "deferred", deferredChargeReference: "DEF-1" })]).map((e) => e.label).slice(-1),
      ["Deferred to Next Installment"]
    );
    assert.equal(
      historyOf({ ...approved, settlementStatus: "failed" }, [record("failed", { settlementOption: "gateway" })]).at(-1).label,
      "Payment failed"
    );
  });

  test("a refund or a cancelled charge comes after the payment or deferral it undid", () => {
    const refunded = historyOf({ ...approved, settlementStatus: "refunded" }, [record("refunded", { reversedAt: new Date("2026-11-05T10:00:00Z") })]);
    assert.deepEqual(refunded.slice(-2).map((e) => e.label), ["Paid", "Refunded"]);

    const cancelled = historyOf({ ...approved, settlementStatus: "cancelled" }, [record("cancelled", { settlementOption: "deferred", reversedAt: new Date("2026-11-05T10:00:00Z") })]);
    assert.deepEqual(cancelled.slice(-2).map((e) => e.label), ["Deferred to Next Installment", "Cancelled"]);
  });
});
