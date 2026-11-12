import { useEffect, useState } from "react";
import { useToast } from "./feedbackContext.js";
import { requestExtraHours, getStudentExtraHoursRequests } from "../services/advisingService";

const REPEATED_PRICE = 1000; // EGP per hour, preview only
const NEW_PRICE = 800;
const DECISION_LABELS = {
  pending: "Pending",
  approved: "Approved",
  rejected: "Rejected",
};
const SETTLEMENT_STATUS_LABELS = {
  notAvailable: "Not applicable yet",
  awaitingPaymentChoice: "Awaiting Payment Choice",
  paid: "Paid",
  deferredToNextInstallment: "Deferred to Next Installment",
  failed: "Failed",
  cancelled: "Cancelled",
  refunded: "Refunded",
};

function errorMessage(err, fallback) {
  return err?.response?.data?.error?.message || err?.response?.data?.message || fallback;
}

export default function ExtraHoursPanel({ studentId, history, canRequest }) {
  const toast = useToast();
  const [requests, setRequests] = useState([]);
  const [selected, setSelected] = useState({}); // { courseCode: hours }
  const [note, setNote] = useState("");
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);

  const courses = history?.remaining || [];
  const repeatedCodes = new Set(
    (history?.mandatoryCandidates || []).filter((c) => c.reason === "Failed").map((c) => c.code)
  );

  async function loadRequests() {
    try {
      const data = await getStudentExtraHoursRequests(studentId);
      setRequests(data.requests || []);
    } catch {
      setRequests([]);
    }
  }

  useEffect(() => {
    loadRequests();
  }, [studentId]); // eslint-disable-line react-hooks/exhaustive-deps

  function toggleCourse(course) {
    setSelected((prev) => {
      const next = { ...prev };
      if (next[course.code] !== undefined) delete next[course.code];
      else next[course.code] = course.creditHours;
      return next;
    });
  }

  const lines = courses
    .filter((c) => selected[c.code] !== undefined)
    .map((c) => {
      const hours = Number(selected[c.code]) || 0;
      const repeated = repeatedCodes.has(c.code);
      const price = repeated ? REPEATED_PRICE : NEW_PRICE;
      return { code: c.code, name: c.name, max: c.creditHours, hours, repeated, price, subtotal: hours * price };
    });
  const totalHours = lines.reduce((s, l) => s + l.hours, 0);
  const totalCost = lines.reduce((s, l) => s + l.subtotal, 0);

  async function handleSubmit(e) {
    e.preventDefault();
    try {
      setSaving(true);
      setError("");
      await requestExtraHours(studentId, {
        items: lines.map((l) => ({ courseCode: l.code, hours: l.hours })),
        note,
      });
      toast.success("Extra-hours request submitted.");
      setSelected({});
      setNote("");
      await loadRequests();
    } catch (err) {
      setError(errorMessage(err, "Could not submit the extra-hours request."));
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="extra-hours-view acad-card">
      <h2>Extra Credit Hours</h2>
      <p>
        Select the courses and hours to request. Probation students cannot receive extra hours.
        New-course hours cost EGP {NEW_PRICE} each; repeated-course hours cost EGP {REPEATED_PRICE} each.
      </p>

      {!canRequest ? (
        <p className="acad-empty">Only the student's assigned advisor can request extra hours.</p>
      ) : (
        <form onSubmit={handleSubmit}>
          {error && <div className="assign-feedback error">{error}</div>}

          {courses.length === 0 ? (
            <p className="acad-empty">No remaining courses to request hours for.</p>
          ) : (
            <div className="acad-table">
              <table>
                <thead>
                  <tr>
                    <th></th>
                    <th>Code</th>
                    <th>Course</th>
                    <th>Course hours</th>
                    <th>Requested hours</th>
                    <th>Type</th>
                    <th>Subtotal (EGP)</th>
                  </tr>
                </thead>
                <tbody>
                  {courses.map((c) => {
                    const line = lines.find((l) => l.code === c.code);
                    return (
                      <tr key={c.code}>
                        <td>
                          <input
                            type="checkbox"
                            checked={Boolean(line)}
                            onChange={() => toggleCourse(c)}
                            aria-label={`Select ${c.code}`}
                          />
                        </td>
                        <td>{c.code}</td>
                        <td>{c.name}</td>
                        <td>{c.creditHours}</td>
                        <td>
                          {line ? (
                            <input
                              type="number"
                              min="1"
                              max={c.creditHours}
                              value={selected[c.code]}
                              onChange={(e) =>
                                setSelected((prev) => ({ ...prev, [c.code]: e.target.value }))
                              }
                              style={{ width: "70px" }}
                            />
                          ) : (
                            "—"
                          )}
                        </td>
                        <td>{line ? (line.repeated ? "Repeated" : "New") : "—"}</td>
                        <td>{line ? line.subtotal : "—"}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}

          <p style={{ marginTop: "12px" }}>
            <strong>Total requested hours:</strong> {totalHours} &nbsp;|&nbsp;
            <strong>Estimated cost:</strong> EGP {totalCost}
          </p>

          <div className="lookup-form">
            <label htmlFor="extra-hours-note">Note (optional)</label>
            <textarea
              id="extra-hours-note"
              rows={3}
              maxLength={1000}
              value={note}
              onChange={(e) => setNote(e.target.value)}
            />
            <div className="lookup-row" style={{ marginTop: "12px" }}>
              <button type="submit" className="button primary" disabled={saving || lines.length === 0}>
                {saving ? "Submitting..." : "Submit request"}
              </button>
            </div>
          </div>
        </form>
      )}

      <h3 style={{ marginTop: "24px" }}>Submitted requests</h3>
      {requests.length === 0 ? (
        <p className="acad-empty">No extra-hours requests yet.</p>
      ) : (
        <div className="acad-table">
          <table>
            <thead>
              <tr>
                <th>Submitted</th>
                <th>Courses</th>
                <th>Hours</th>
                <th>Cost (EGP)</th>
                <th>Decision</th>
                <th>Settlement status</th>
                <th>Decision history</th>
              </tr>
            </thead>
            <tbody>
              {requests.map((r) => (
                <tr key={r._id}>
                  <td>{new Date(r.createdAt).toLocaleDateString()}</td>
                  <td>{r.items.map((i) => `${i.courseCode} (${i.hours}h)`).join(", ")}</td>
                  <td>{r.requestedHours}</td>
                  <td>{r.totalCost}</td>
                  <td>{DECISION_LABELS[r.decision] || r.decision || "Pending"}</td>
                  <td>{SETTLEMENT_STATUS_LABELS[r.settlementStatus] || r.settlementStatus || "—"}</td>
                  <td>
                    {r.decisionNote || (r.decision === "pending" ? "Awaiting coordinator decision." : "—")}
                    {r.decidedAt && (
                      <small style={{ display: "block", marginTop: "4px" }}>
                        {r.decidedBy?.fullName ? `${r.decidedBy.fullName} · ` : ""}
                        {new Date(r.decidedAt).toLocaleString()}
                      </small>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}