import { useCallback, useEffect, useState } from "react";
import { Link, useParams } from "react-router-dom";
import { FileText } from "lucide-react";

import ScheduleAccessCheck from "./ScheduleAccessCheck.jsx";
import { AgentThinking, ExcuseAnalysis, Orb } from "../components/AgentOrb.jsx";
import { message, shortDate } from "../components/accommodationBits.jsx";
import { useConfirm, useToast } from "../components/feedbackContext.js";
import { useAuth } from "../context/useAuth.js";
import { analyzeAccommodation, cancelAccommodation, decideAccommodation, getAccommodation, openEvidence } from "../services/accommodationService.js";
import "../styles/course-projects.css";
import "../styles/documents.css";

/* One request, for the student and for the staff who decide it. */
// For normal students only: the section shows up only when the server says cross attendance applies to them
function ClassesBlock() {
  return <ScheduleAccessCheck compact />;
}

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

  const [analysis, setAnalysis] = useState(null);
  const [block, setBlock] = useState(null);
  const [analyzing, setAnalyzing] = useState(false);

  const load = useCallback(() => getAccommodation(id).then((d) => { setData(d); setError(""); }).catch((err) => setError(message(err, "This request could not be loaded."))), [id]);
  useEffect(() => { load(); }, [load]);

  // The analyst reads the excuse only when the reviewer presses Analyze (it is kept afterwards)
  const requestId = data?.request?.id;
  useEffect(() => {
    if (data?.analysis) { setAnalysis(data.analysis); setBlock(data.approvalBlock); }
  }, [data]);
  async function analyze() {
    setAnalyzing(true);
    setError("");
    try {
      const [res] = await Promise.all([analyzeAccommodation(requestId), new Promise((resolve) => setTimeout(resolve, 2600))]);
      setAnalysis(res.analysis);
      setBlock(res.approvalBlock);
    } catch (err) {
      setError(message(err, "The excuse could not be analysed."));
    } finally {
      setAnalyzing(false);
    }
  }

  // when the excuse has no stamp the only possible decision is to reject
  useEffect(() => {
    if (!block) return;
    setChoice("rejected");
    setNote((n) => n || (block.includes("no medical stamp") ? "The excuse has no medical stamp." : block.includes("do not match") ? "The dates in the excuse do not match the dates you entered." : "The excuse is not a readable medical document."));
  }, [block]);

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

      <section className="dc-section ad-card">
        <div className="ad-cols">
          <div>
            <h3>Request</h3>
            <dl className="dc-facts">
              {staff && <div><dt>Student</dt><dd>{r.studentName} · {r.studentId}</dd></div>}
              <div><dt>Covers</dt><dd>{r.kind === "planned" ? "The whole term" : `${shortDate(r.startDate)} – ${shortDate(r.endDate)}`}</dd></div>
            </dl>
            {r.details && <p className="dc-help">“{r.details}”</p>}
            <ul className="ad-needs">{r.needs.map((n) => <li key={n.key}>{n.label}</li>)}</ul>
          </div>
          <div>
            <h3>Progress</h3>
            {r.approvals.length === 0 && <p className="dc-help">{r.status === "Pending" ? `Waiting for the ${r.awaiting === "coordinator" ? "Coordinator" : "advisor"}.` : "No decision recorded."}</p>}
            <ol className="cp-timeline">
              {r.approvals.map((a, i) => <li key={i}><b>{a.role === "advisor" ? "Advisor" : "Coordinator"} {a.decision}</b> · {a.approverName} · {shortDate(a.decidedAt)}{a.note ? ` — ${a.note}` : ""}</li>)}
            </ol>
            {r.status === "Pending" && r.approvals.length > 0 && <p className="dc-help">Now waiting for the {r.awaiting === "coordinator" ? "Coordinator" : "advisor"}.</p>}
          </div>
        </div>
        <div className="ad-actions">
          {r.hasEvidence && <button type="button" className="button secondary" onClick={() => openEvidence(id).catch((err) => setError(message(err, "The file could not be opened.")))}><FileText size={15} aria-hidden="true" /> Medical document</button>}
          {staff && r.studentRef && <Link to={`/accessibility/schedule/${r.studentRef}`} className="button secondary">Walking times</Link>}
          {staff && r.studentRef && (user.role === "coordinator" || r.studentType === "advising") && <Link to={`/accessibility/planner/${r.studentRef}`} className="button secondary">Schedule plan</Link>}
        </div>
      </section>

      {!staff && r.status === "Approved" && r.shownStatus === "Active" && <ClassesBlock />}

      {staff && r.hasEvidence && (
        <div className="dc-analysis">
          {analyzing && <AgentThinking agent={{ name: "Verity", role: "Medical Excuse Analyst", color: "#2a7f9e" }} />}
          {!analyzing && !analysis && (
            <div className="ag-panel" style={{ "--agent": "#2a7f9e" }}>
              <Orb state="idle" />
              <div>
                <p className="ag-who"><b>Verity</b> · Medical Excuse Analyst</p>
                <p className="ag-body">Verity can read the excuse and check the stamp, the signature and the dates.</p>
              </div>
              <button type="button" className="button primary" style={{ marginLeft: "auto" }} onClick={analyze}>Analyze the excuse</button>
            </div>
          )}
          {!analyzing && analysis && <ExcuseAnalysis analysis={analysis} approvalBlock={block} emergency={r.kind === "emergency"} />}
        </div>
      )}

      {data.canDecide && (
        <form onSubmit={decide} className="dc-section dc-decide ad-decide">
          <h3>Your decision</h3>
          {data.canGrantNow && <p className="dc-help">This is an emergency. If you approve now, it starts immediately and the advisor is told.</p>}
          {block && <p className="error-message" role="alert">{block}</p>}
          <div className="dc-chips" role="radiogroup" aria-label="Decision">
            {[["approved", "Approve"], ["rejected", "Reject"]].map(([key, label]) => (
              <button key={key} type="button" role="radio" aria-checked={choice === key} disabled={key === "approved" && Boolean(block)} className={`dc-chip${choice === key ? " on" : ""}`} onClick={() => setChoice(key)}>{label}</button>
            ))}
          </div>
          <label>
            <span>{choice === "rejected" ? "Why is it rejected? The student will read this." : "Note (optional)"}</span>
            <textarea rows={3} value={note} onChange={(e) => setNote(e.target.value)} maxLength={500} placeholder={block ? "For example: The excuse has no medical stamp." : ""} />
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
