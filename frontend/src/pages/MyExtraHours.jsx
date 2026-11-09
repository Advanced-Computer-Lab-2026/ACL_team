import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { chooseExtraHoursSettlement, getMyExtraHoursRequests } from "../services/advisingService";
import { useConfirm, useToast } from "../components/feedbackContext.js";

/*
 * Requirement 88: view Coordinator-approved extra-hours requests.
 * Requirement 90: save pay-now or next-installment. This page does not
 * charge a wallet, open a gateway, or create a deferred charge.
 */

const SETTLEMENT_STATUS_LABELS = {
  awaitingPaymentChoice: "Awaiting Payment Choice",
  choiceConfirmed: "Choice confirmed",
  paid: "Paid",
  deferredToNextInstallment: "Deferred to Next Installment",
  failed: "Failed",
  cancelled: "Cancelled",
  refunded: "Refunded",
};

const OPTION_LABELS = {
  payNow: "Pay now",
  nextInstallment: "Add to next installment",
};

const CONFIRMED_MESSAGE =
  "Your choice is confirmed. Payment or installment processing is still pending.";

function money(value) {
  return `EGP ${Number(value || 0).toLocaleString()}`;
}

function errorMessage(err, fallback) {
  return err?.response?.data?.error?.message || err?.response?.data?.message || fallback;
}

function MyExtraHours() {
  const confirm = useConfirm();
  const toast = useToast();
  const [requests, setRequests] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [savingId, setSavingId] = useState("");
  const [choiceErrors, setChoiceErrors] = useState({});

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

  async function handleChoice(request, option) {
    const total = money(request.totalCost);
    const payingNow = option === "payNow";

    const confirmed = await confirm({
      title: payingNow ? "Save pay now?" : "Save next installment?",
      message: payingNow
        ? `This only saves your choice to pay ${total} now. Wallet or gateway payment happens later and does not start here. Your wallet is not charged, and your courses and hours are not activated.`
        : `This only saves your choice to add ${total} to your next installment. The deferred charge is created later and is not created here. Your wallet is not charged, and your courses and hours are not activated.`,
      confirmLabel: payingNow ? "Save pay now" : "Save installment choice",
    });
    if (!confirmed) return;

    try {
      setSavingId(request._id);
      setChoiceErrors((prev) => ({ ...prev, [request._id]: "" }));
      const data = await chooseExtraHoursSettlement(request._id, option);
      setRequests((prev) =>
        prev.map((item) => (item._id === request._id ? { ...item, ...data.request } : item))
      );
      toast.success(CONFIRMED_MESSAGE);
    } catch (err) {
      setChoiceErrors((prev) => ({
        ...prev,
        [request._id]: errorMessage(err, "Could not save your choice."),
      }));
    } finally {
      setSavingId("");
    }
  }

  return (
    <div className="page-container">
      <Link className="back-link" to="/dashboard">
        ← Back to dashboard
      </Link>

      <div className="page-header">
        <h1>My Extra Hours</h1>
        <p>Extra credit-hour requests approved by the Coordinator.</p>
      </div>

      {loading && <p className="acad-empty acad-card">Loading your requests...</p>}
      {error && <p className="error-message" role="alert">{error}</p>}

      {!loading && !error && requests.length === 0 && (
        <p className="acad-empty acad-card">You have no approved extra-hours requests.</p>
      )}

      {!loading &&
        !error &&
        requests.map((r) => {
          const waiting =
            r.settlementStatus === "awaitingPaymentChoice" && !r.settlementOption;
          const confirmed = r.settlementStatus === "choiceConfirmed";
          const saving = savingId === r._id;

          return (
            <section key={r._id} className="acad-card" style={{ marginBottom: "20px" }}>
              <h2>
                Approved on {r.decidedAt ? new Date(r.decidedAt).toLocaleDateString() : "—"}
              </h2>
              <p>
                <strong>Status:</strong>{" "}
                {SETTLEMENT_STATUS_LABELS[r.settlementStatus] || r.settlementStatus || "—"}
              </p>
              <p>
                <strong>Approved total:</strong> {money(r.totalCost)}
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

              {waiting && (
                <div className="settlement-choice">
                  <p>Choose how to settle this approved amount.</p>
                  {choiceErrors[r._id] && (
                    <p className="error-message" role="alert">{choiceErrors[r._id]}</p>
                  )}
                  <div className="settlement-choice-actions">
                    <button
                      type="button"
                      className="button primary"
                      disabled={Boolean(savingId)}
                      onClick={() => handleChoice(r, "payNow")}
                    >
                      {saving ? "Saving..." : "Pay now"}
                    </button>
                    <button
                      type="button"
                      className="button secondary"
                      disabled={Boolean(savingId)}
                      onClick={() => handleChoice(r, "nextInstallment")}
                    >
                      {saving ? "Saving..." : "Add to next installment"}
                    </button>
                  </div>
                </div>
              )}

              {confirmed && (
                <div className="settlement-choice">
                  <p>
                    <strong>Saved choice:</strong>{" "}
                    {OPTION_LABELS[r.settlementOption] || r.settlementOption}
                  </p>
                  <p role="status">{CONFIRMED_MESSAGE}</p>
                </div>
              )}
            </section>
          );
        })}
    </div>
  );
}

export default MyExtraHours;
