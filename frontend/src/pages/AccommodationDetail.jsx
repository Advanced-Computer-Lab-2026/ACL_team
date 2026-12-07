import { useCallback, useEffect, useState } from "react";
import { useParams } from "react-router-dom";
import { FileText } from "lucide-react";

import { AgentNote, message, shortDate } from "../components/accommodationBits.jsx";
import { useConfirm, useToast } from "../components/feedbackContext.js";
import { useAuth } from "../context/useAuth.js";
import { cancelAccommodation, decideAccommodation, getAccommodation, openEvidence } from "../services/accommodationService.js";
import "../styles/course-projects.css";
import "../styles/documents.css";

/* One request, for the student and for the staff who decide it. */
export default function AccommodationDetail() {
  const { id } = useParams();
  const { user } = useAuth();
  const toast = useToast();
  const confirm = useConfirm();
  const [data, setData] = useState(null);
  const [error, setError] = useState("");
  const [choice, setChoice] = useState("approved");
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);

  const load = useCallback(() => getAccommodation(id).then((d) => { setData(d); setError(""); }).catch((err) => setError(message(err, "This request could not be loaded."))), [id]);
  useEffect(() => { load(); }, [load]);

  if (error && !data) return <div className="cp-page"><p className="error-message" role="alert">{error}</p></div>;
  if (!data) return <div className="cp-page"><p className="cp-note">Loading...</p></div>;
  const r = data.request;
  const staff = user?.role !== "student";
  const ready = choice === "approved" || note.trim().length >= 5;

  async function decide(event) {
    event.preventDefault();
    setBusy(true);
    try {
      setData(await decideAccommodation(id, choice, note.trim()));
      toast.success(choice === "approved" ? "Approved." : "Rejected.");
      setNote("");
    } catch (err) {
      setError(message(err, "The decision could not be saved."));
    } finally {
      setBusy(false);
    }
  }

  async function cancel() {
    if (!(await confirm({ title: "Cancel this request?", message: "Your advisor will no longer see it.", confirmLabel: "Cancel request", tone: "danger" }))) return;
    try {
      const updated = await cancelAccommodation(id);
      setData({ ...data, request: { ...r, ...updated } });
    } catch (err) {
      setError(message(err, "The request could not be cancelled."));
    }
  }

  return (
    <div className="cp-page">
      <div className="page-heading">
        <div>
          <p className="eyebrow">{staff ? "STAFF · SPECIAL ARRANGEMENTS" : "STUDENT · SPECIAL ARRANGEMENTS"}</p>
          <h1>{r.kind === "emergency" ? "Emergency arrangement" : "Planned arrangement"}</h1>
          <p className="page-description">{r.requestId} · asked on {shortDate(r.submittedAt)} · {r.shownStatus}{r.provisional ? " (granted by the Coordinator before the advisor)" : ""}</p>
        </div>
      </div>
      {error && <p className="error-message" role="alert">{error}</p>}

      <div className="dc-sections dc-compact">
        <section className="dc-section">
          <h3>Request</h3>
          <dl className="dc-facts">
            {staff && <div><dt>Student</dt><dd>{r.studentName} · {r.studentId}</dd></div>}
            <div><dt>Reason</dt><dd>{r.condition}</dd></div>
            <div><dt>Covers</dt><dd>{r.kind === "planned" ? "The whole term" : `${shortDate(r.startDate)} – ${shortDate(r.endDate)}`}</dd></div>
          </dl>
          <p className="dc-help">{r.details}</p>
          {r.agentReading && (
            <AgentNote agent={r.agentReading.agent} tone={r.agentReading.edited ? "warn" : "ok"}>
              I read <b>{shortDate(r.agentReading.startDate)}</b> to <b>{shortDate(r.agentReading.endDate)}</b> in the excuse ({r.agentReading.confidence} confidence). {r.agentReading.edited ? "The student then changed the dates, so please check the document." : "The student kept these dates."}
            </AgentNote>
          )}
          {r.hasEvidence && <button type="button" className="button secondary" onClick={() => openEvidence(id).catch((err) => setError(message(err, "The file could not be opened.")))}><FileText size={15} aria-hidden="true" /> Open medical document</button>}
        </section>
        <section className="dc-section">
          <h3>What is needed</h3>
          <ul className="dc-checks">{r.needs.map((n) => <li key={n.key} className="met">{n.label}</li>)}</ul>
        </section>
        <section className="dc-section">
          <h3>Progress</h3>
          {r.approvals.length === 0 && <p className="dc-help">{r.status === "Pending" ? `Waiting for the ${r.awaiting === "coordinator" ? "Coordinator" : "advisor"}.` : "No decision recorded."}</p>}
          <ol className="cp-timeline">
            {r.approvals.map((a, i) => <li key={i}><b>{a.role === "advisor" ? "Advisor" : "Coordinator"} {a.decision}</b> · {a.approverName} · {shortDate(a.decidedAt)}{a.note ? ` — ${a.note}` : ""}</li>)}
          </ol>
          {r.status === "Pending" && r.approvals.length > 0 && <p className="dc-help">Now waiting for the {r.awaiting === "coordinator" ? "Coordinator" : "advisor"}.</p>}
        </section>
      </div>

      {data.canDecide && (
        <form onSubmit={decide} className="dc-section dc-decide" style={{ marginTop: 12 }}>
          <h3>Your decision</h3>
          {data.canGrantNow && <p className="dc-help">This is an emergency. If you approve now, it starts immediately and the advisor is told.</p>}
          <div className="dc-chips" role="radiogroup" aria-label="Decision">
            {[["approved", "Approve"], ["rejected", "Reject"]].map(([key, label]) => (
              <button key={key} type="button" role="radio" aria-checked={choice === key} className={`dc-chip${choice === key ? " on" : ""}`} onClick={() => setChoice(key)}>{label}</button>
            ))}
          </div>
          <label>
            <span>{choice === "rejected" ? "Why is it rejected? The student will read this." : "Note (optional)"}</span>
            <textarea rows={3} value={note} onChange={(e) => setNote(e.target.value)} maxLength={500} />
          </label>
          <div className="dc-card-actions">
            <button type="submit" className={`button ${choice === "rejected" ? "danger" : "primary"}`} disabled={!ready || busy}>{busy ? "Please wait..." : choice === "approved" ? "Approve" : "Reject"}</button>
          </div>
        </form>
      )}
      {!staff && ["Pending", "Approved"].includes(r.status) && r.shownStatus !== "Ended" && (
        <div className="dc-card-actions"><button type="button" className="button danger" onClick={cancel}>Cancel request</button></div>
      )}
    </div>
  );
}
