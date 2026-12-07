import { useEffect, useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { Check, X } from "lucide-react";

import { decideOnRequest, getReviewRequest } from "../services/documentService.js";
import { useConfirm, useToast } from "../components/feedbackContext.js";
import "../styles/course-projects.css";
import "../styles/documents.css";

/*
| Official documents, reviewing one request (feature 4, step 4).
| The reviewer sees who is asking, what they paid, whether every requirement still holds in the real records, what
| has happened so far, and then decides: approve, ask the student for more information, or reject with a reason.
*/

const message = (err, fallback) => err?.response?.data?.error?.message || err?.response?.data?.message || fallback;
const formatDate = (iso) => new Date(iso).toLocaleString("en-GB", { day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" });
const egp = (n) => `${Number(n).toLocaleString("en-GB", { maximumFractionDigits: 2 })} EGP`;
const ROLE = { advisor: "Advisor", coordinator: "Coordinator" };
const DECISION = { approved: "approved it", rejected: "rejected it", moreInfo: "asked for more information" };

const CHOICES = [
  ["approve", "Approve"],
  ["moreInfo", "Ask for more information"],
  ["reject", "Reject"],
];

function DocumentReviewDetail() {
  const { id } = useParams();
  const navigate = useNavigate();
  const toast = useToast();
  const confirm = useConfirm();
  const [data, setData] = useState(null);
  const [error, setError] = useState("");
  const [choice, setChoice] = useState("approve");
  const [reason, setReason] = useState("");
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    getReviewRequest(id).then(setData).catch((err) => setError(message(err, "The request could not be loaded.")));
  }, [id]);

  if (error)
    return (
      <div className="cp-page">
        <p className="error-message" role="alert">{error}</p>
        <Link to="/documents/review" className="button secondary" style={{ width: "fit-content" }}>Back to the requests</Link>
      </div>
    );
  if (!data) return <div className="cp-page"><p className="cp-note">Loading...</p></div>;

  const { request: r, student: s } = data;
  const needsReason = choice !== "approve";
  const ready = !busy && (!needsReason || reason.trim().length >= 5) && (choice !== "approve" || !data.needsRecommendation || text.trim().length >= 40);

  async function submit(event) {
    event.preventDefault();
    const refund = r.fee > 0 && choice === "reject" ? ` ${egp(r.fee)} will be given back to the student.` : "";
    const ok = await confirm({
      title: choice === "approve" ? "Approve this request?" : choice === "reject" ? "Reject this request?" : "Ask the student for more information?",
      message: choice === "approve" ? `${r.typeName} for ${s.name} will move on to the next step.` : `${s.name} will be told: "${reason.trim()}".${refund}`,
      confirmLabel: choice === "approve" ? "Approve" : choice === "reject" ? "Reject" : "Send question",
    });
    if (!ok) return;
    setBusy(true);
    try {
      const updated = await decideOnRequest(id, { decision: choice, reason: needsReason ? reason : "", recommendationText: data.needsRecommendation && choice === "approve" ? text : undefined });
      toast.success(choice === "approve" ? (updated.status === "Issued" ? "Approved. The document was issued." : "Approved. It moved on to the next step.") : choice === "reject" ? "Rejected. The student was told." : "Question sent to the student.");
      navigate("/documents/review");
    } catch (err) {
      toast.error(message(err, "The decision could not be saved."), "Not saved");
      setBusy(false);
    }
  }

  return (
    <div className="cp-page">
      <div className="page-heading">
        <div>
          <p className="eyebrow">STAFF · DOCUMENT REQUEST</p>
          <h1>{r.typeName}</h1>
          <p className="page-description">{r.requestId} · asked on {formatDate(r.submittedAt)} · {r.statusLabel}</p>
        </div>
      </div>

      <div className="dc-sections">
        <section className="dc-section">
          <h3>Student</h3>
          <dl className="dc-facts">
            <div><dt>Name</dt><dd>{s.name}</dd></div>
            <div><dt>Student ID</dt><dd>{s.studentId || "-"}</dd></div>
            <div><dt>Faculty</dt><dd>{s.faculty || "-"}{s.major ? ` (${s.major})` : ""}</dd></div>
            <div><dt>Semester</dt><dd>{s.semester ?? "-"}</dd></div>
            <div><dt>GPA</dt><dd>{typeof s.gpa === "number" ? s.gpa.toFixed(2) : "-"}</dd></div>
            <div><dt>Advisor</dt><dd>{s.advisor || "-"}</dd></div>
          </dl>
        </section>

        <section className="dc-section">
          <h3>Request</h3>
          <dl className="dc-facts">
            <div><dt>Purpose</dt><dd>{r.purpose || "-"}</dd></div>
            <div><dt>Fee</dt><dd>{r.fee === 0 ? "Free" : `${egp(r.fee)} by ${r.paidBy}`}</dd></div>
            <div><dt>Route</dt><dd>{r.approvalFlow.map((x) => ROLE[x]).join(" then ")}</dd></div>
          </dl>
          <ol className="dc-steps" aria-label="Progress">
            {r.steps.map((st) => (
              <li key={st.label} className={st.state}>
                {st.state === "done" ? <Check size={13} aria-hidden="true" /> : <i aria-hidden="true" />}
                {st.label}
              </li>
            ))}
          </ol>
        </section>

        <section className="dc-section">
          <h3>Requirements, checked now</h3>
          <ul className="dc-checks">
            {data.checks.map((c) => (
              <li key={c.label} className={c.met ? "met" : "unmet"}>
                {c.met ? <Check size={14} aria-hidden="true" /> : <X size={14} aria-hidden="true" />}
                <span>{c.met ? c.label : c.reason}</span>
              </li>
            ))}
          </ul>
        </section>

        <section className="dc-section">
          <h3>What happened so far</h3>
          <ol className="cp-timeline">
            {data.history.map((h, i) => (
              <li key={i}>
                <strong>{h.type}</strong>
                <span>{h.summary.replace(/^REQ-[\w-]+: /, "")}</span>
                <small>{formatDate(h.at)}</small>
              </li>
            ))}
          </ol>
        </section>
      </div>

      {r.decisions.length > 0 && (
        <section className="dc-section" style={{ marginTop: 12 }}>
          <h3>Decisions</h3>
          <ul className="dc-checks">
            {r.decisions.map((d, i) => (
              <li key={i}><span>{d.by || ROLE[d.role]} ({ROLE[d.role]}) {DECISION[d.decision]}{d.reason ? `: ${d.reason}` : ""}</span></li>
            ))}
            {r.replies.map((x, i) => (
              <li key={`r${i}`}><span>Student answered: {x.message}</span></li>
            ))}
          </ul>
        </section>
      )}

      {data.canAct ? (
        <form onSubmit={submit} className="dc-section dc-decide" style={{ marginTop: 12 }}>
          <h3>Your decision</h3>
          <div className="dc-chips" role="radiogroup" aria-label="Decision">
            {CHOICES.map(([key, label]) => (
              <button key={key} type="button" role="radio" aria-checked={choice === key} className={`dc-chip${choice === key ? " on" : ""}`} onClick={() => setChoice(key)}>
                {label}
              </button>
            ))}
          </div>
          {choice === "approve" && data.needsRecommendation && (
            <label>
              <span>Your recommendation (printed on the letter)</span>
              <textarea rows={5} value={text} onChange={(e) => setText(e.target.value)} maxLength={1500} placeholder="Write about the student's work, in at least 40 characters." />
            </label>
          )}
          {needsReason && (
            <label>
              <span>{choice === "reject" ? "Why is it rejected? The student will read this." : "What do you need from the student?"}</span>
              <textarea rows={3} value={reason} onChange={(e) => setReason(e.target.value)} maxLength={500} placeholder="At least 5 characters" />
            </label>
          )}
          <div className="dc-card-actions">
            <Link to="/documents/review" className="button secondary">Cancel</Link>
            <button type="submit" className={`button ${choice === "reject" ? "danger" : "primary"}`} disabled={!ready}>
              {busy ? "Please wait..." : choice === "approve" ? "Approve" : choice === "reject" ? "Reject" : "Send question"}
            </button>
          </div>
        </form>
      ) : (
        <p className="cp-note">{data.waitingForStudent ? "This request is waiting for the student to answer your question." : "This request is not waiting for you."}</p>
      )}
    </div>
  );
}

export default DocumentReviewDetail;
