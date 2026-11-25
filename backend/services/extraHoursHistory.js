import ExtraHoursFinancialRecord from "../models/ExtraHoursFinancialRecord.js";

/*
| Requirement 95: the status and decision history of an extra-hours request, for the Advising Student,
| the Advisor and the Coordinator.
|
| Nothing new is stored. The history is read off the request (submitted, Coordinator decision,
| withdrawal) and off its financial records (payment, deferral, failure, refund, cancellation), in the
| order it happened, together with one current status.
|
| Statuses:  Pending, Rejected, Withdrawn, Awaiting Payment Choice, Paid, Deferred to Next Installment,
|            Failed, Cancelled, Refunded (plus "Payment in progress" while a card payment is being confirmed)
*/

const IN_PROGRESS = new Set(["gatewayPending", "gatewayPaidPendingActivation", "choiceConfirmed", "installmentClaimed"]);

const by = (user) => (user?.fullName ? user.fullName : null);

// The current status shown for a request
export function statusLabelOf(request) {
  if (request.decision === "pending") return "Pending";
  if (request.decision === "rejected") return "Rejected";
  if (request.decision === "withdrawn") return "Withdrawn";

  switch (request.settlementStatus) {
    case "paid":
      return "Paid";
    case "deferredToNextInstallment":
      return "Deferred to Next Installment";
    case "failed":
      return "Failed";
    case "cancelled":
      return "Cancelled";
    case "refunded":
      return "Refunded";
    case "awaitingPaymentChoice":
      return "Awaiting Payment Choice";
    default:
      // The student confirmed an option but the payment is not final yet
      return IN_PROGRESS.has(request.settlementStatus) && request.settlementOption === "payNow"
        ? "Payment in progress"
        : "Awaiting Payment Choice";
  }
}

const METHOD = { wallet: "from the wallet", gateway: "by card" };

// The events of one request, oldest first
export function historyOf(request, records = []) {
  const events = [];

  events.push({
    key: "submitted",
    label: "Request submitted",
    at: request.createdAt,
    by: by(request.advisor),
    note: request.note || null,
  });

  if (request.editedAt) {
    events.push({ key: "edited", label: "Request edited by the Advisor", at: request.editedAt, by: by(request.advisor), note: null });
  }

  if (request.decision === "pending") {
    events.push({ key: "waiting", label: "Waiting for the Coordinator's decision", at: null, by: null, note: null });
    return events;
  }

  if (request.decision === "withdrawn") {
    events.push({ key: "withdrawn", label: "Withdrawn by the requesting Advisor", at: request.withdrawnAt ?? null, by: by(request.advisor), note: null });
    return events;
  }

  const approved = request.decision === "approved";
  events.push({
    key: "decision",
    label: approved ? "Approved by the Coordinator" : "Rejected by the Coordinator",
    at: request.decidedAt ?? null,
    by: by(request.decidedBy),
    note: request.decisionNote || null,
  });

  if (!approved) return events;

  events.push({ key: "awaiting", label: "Awaiting Payment Choice", at: request.decidedAt ?? null, by: null, note: null });

  const sorted = [...records].sort((a, b) => new Date(a.occurredAt) - new Date(b.occurredAt));

  for (const record of sorted) {
    const reference = record.transactionReference || record.deferredChargeReference || null;
    const amount = `EGP ${record.amount}`;

    if (record.status === "failed") {
      events.push({ key: `failed-${record._id}`, label: "Payment failed", at: record.occurredAt, by: null, note: `${amount} by card could not be taken.`, reference });
      continue;
    }

    const deferred = record.settlementOption === "deferred";
    events.push({
      key: `settled-${record._id}`,
      label: deferred ? "Deferred to Next Installment" : "Paid",
      at: record.occurredAt,
      by: null,
      note: deferred ? `${amount} added to the next university installment.` : `${amount} paid ${METHOD[record.settlementOption] ?? ""}`.trim(),
      reference,
    });

    if (record.status === "refunded" || record.status === "cancelled") {
      events.push({
        key: `reversed-${record._id}`,
        label: record.status === "refunded" ? "Refunded" : "Cancelled",
        at: record.reversedAt ?? null,
        by: null,
        note: record.reversalNote || null,
        reference,
      });
    }
  }

  // A request without a financial record (older data) still shows its payment from the request itself
  if (sorted.length === 0) {
    if (request.settlementStatus === "paid") {
      events.push({ key: "paid", label: "Paid", at: request.paidAt ?? null, by: null, note: request.paymentMethod ? `Paid ${METHOD[request.paymentMethod]}` : null });
    } else if (request.settlementStatus === "deferredToNextInstallment") {
      events.push({ key: "deferred", label: "Deferred to Next Installment", at: request.deferredConfirmation?.confirmedAt ?? null, by: null, note: null });
    } else if (request.settlementStatus === "failed") {
      events.push({ key: "failed", label: "Payment failed", at: request.gatewayAttempt?.failedAt ?? null, by: null, note: null });
    }
  }

  return events;
}

// Adds `statusLabel` and `history` to every request of a list
export async function withHistory(requests) {
  if (!requests.length) return requests;

  const records = await ExtraHoursFinancialRecord.find({
    requestReference: { $in: requests.map((request) => String(request._id)) },
  })
    .select("requestReference amount settlementOption transactionReference deferredChargeReference occurredAt status reversedAt reversalNote")
    .lean();

  const byRequest = new Map();
  for (const record of records) {
    if (!byRequest.has(record.requestReference)) byRequest.set(record.requestReference, []);
    byRequest.get(record.requestReference).push(record);
  }

  return requests.map((request) => ({
    ...request,
    statusLabel: statusLabelOf(request),
    history: historyOf(request, byRequest.get(String(request._id)) ?? []),
  }));
}
