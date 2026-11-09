import { useEffect, useState } from "react";
import { getMyExtraHoursRequests } from "../services/advisingService";

/*
 * Requirement 88
 * Advising student: view my Coordinator-approved extra-hours requests.
 */

const SETTLEMENT_STATUS_LABELS = {
  awaitingPaymentChoice: "Awaiting Payment Choice",
  paid: "Paid",
  deferredToNextInstallment: "Deferred to Next Installment",
  failed: "Failed",
  cancelled: "Cancelled",
  refunded: "Refunded",
};

function money(value) {
  return `EGP ${Number(value || 0).toLocaleString()}`;
}

function errorMessage(err, fallback) {
  return err?.response?.data?.error?.message || err?.response?.data?.message || fallback;
}

function MyExtraHours() {
  const [requests, setRequests] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  useEffect(() => {
    let cancelled = false;

    async function load() {
      try {
        setLoading(true);
        setError("");
        const data = await getMyExtraHoursRequests();
        if (!cancelled) setRequests(data.requests || []);
      } catch (err) {
        if (!cancelled) setError(errorMessage(err, "Failed to load your extra-hours requests."));
      } finally {
        if (!cancelled) setLoading(false);
      }
    }

    load();
    return () => {
      cancelled = true;
    };
  }, []);

  return (
    <div className="page-container">
      <div className="page-header">
        <h1>My Extra Hours</h1>
        <p>Extra credit-hour requests approved by the Coordinator.</p>
      </div>

      {loading && <p className="acad-empty acad-card">Loading your requests...</p>}
      {error && <p className="error-message">{error}</p>}

      {!loading && !error && requests.length === 0 && (
        <p className="acad-empty acad-card">You have no approved extra-hours requests.</p>
      )}

      {!loading &&
        !error &&
        requests.map((r) => (
          <section key={r._id} className="acad-card" style={{ marginBottom: "20px" }}>
            <h2>
              Approved on {r.decidedAt ? new Date(r.decidedAt).toLocaleDateString() : "—"}
            </h2>
            <p>
              <strong>Status:</strong>{" "}
              {SETTLEMENT_STATUS_LABELS[r.settlementStatus] || r.settlementStatus || "—"}
            </p>

            <div className="acad-table">
              <table>
                <thead>
                  <tr>
                    <th>Course</th>
                    <th>Type</th>
                    <th>Credit hours</th>
                    <th>Price per hour</th>
                    <th>Subtotal</th>
                  </tr>
                </thead>
                <tbody>
                  {r.items.map((i) => (
                    <tr key={i.courseCode}>
                      <td>{i.courseCode} – {i.courseName}</td>
                      <td>{i.repeated ? "Repeated course" : "New course"}</td>
                      <td>{i.hours}</td>
                      <td>{money(i.pricePerHour)}</td>
                      <td>{money(i.subtotal)}</td>
                    </tr>
                  ))}
                </tbody>
                <tfoot>
                  <tr>
                    <td colSpan="2"><strong>Total</strong></td>
                    <td><strong>{r.requestedHours}</strong></td>
                    <td></td>
                    <td><strong>{money(r.totalCost)}</strong></td>
                  </tr>
                </tfoot>
              </table>
            </div>

            {r.decisionNote && (
              <p style={{ marginTop: "12px" }}>
                <strong>Coordinator note:</strong> {r.decisionNote}
              </p>
            )}
          </section>
        ))}
    </div>
  );
}

export default MyExtraHours;