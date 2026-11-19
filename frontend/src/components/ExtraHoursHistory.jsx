/*
 * Requirement 95: the current status and the decision history of one extra-hours request, shown the same way
 * to the Advising Student, the Advisor and the Coordinator. The backend sends `statusLabel` and `history`
 * (submitted, Coordinator decision, awaiting payment choice, paid / deferred / failed, refunded / cancelled).
 */
const TONE = {
  Pending: "warn",
  Rejected: "bad",
  Withdrawn: "muted",
  "Awaiting Payment Choice": "warn",
  "Payment in progress": "warn",
  Paid: "good",
  "Deferred to Next Installment": "good",
  Failed: "bad",
  Cancelled: "muted",
  Refunded: "muted",
};

const when = (value) => (value ? new Date(value).toLocaleString() : null);

export function ExtraHoursStatus({ request }) {
  const label = request.statusLabel || "—";

  return <span className={`eh-status eh-${TONE[label] || "muted"}`}>{label}</span>;
}

export default function ExtraHoursHistory({ request }) {
  const events = request.history || [];

  if (events.length === 0) return <p className="acad-empty">No history yet.</p>;

  return (
    <ol className="eh-history" aria-label="Status and decision history">
      {events.map((event, index) => (
        <li key={event.key} className={index === events.length - 1 ? "current" : ""}>
          <strong>{event.label}</strong>
          <small>
            {[when(event.at) || (event.at === null && event.key === "waiting" ? null : "date not recorded"), event.by]
              .filter(Boolean)
              .join(" · ")}
          </small>
          {event.note && <span>{event.note}</span>}
          {event.reference && <small>Reference: {event.reference}</small>}
        </li>
      ))}
    </ol>
  );
}
