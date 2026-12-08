import { useEffect, useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { Check, MessageCircleQuestion, X } from "lucide-react";

import ExplainedButton from "../components/ExplainedButton.jsx";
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

function DocumentReviewDetail() {
  const { id } = useParams();
  const navigate = useNavigate();
  const toast = useToast();
  const confirm = useConfirm();
  const [data, setData] = useState(null);
  const [error, setError] = useState("");
  const [reason, setReason] = useState("");
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [tab, setTab] = useState("details");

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
  // Rejecting or asking a question needs a message for the student; an advisor's letter needs the recommendation
  const reasonMissing = reason.trim().length < 5 ? "Write a message for the student first (at least 5 characters)." : null;
  const letterMissing = data.needsRecommendation && text.trim().length < 40 ? "Write your recommendation first (at least 40 characters)." : null;

  async function decide(choice) {
    const needsReason = choice !== "approve";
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

      <div className="template-tabs" role="tablist">
        {[["details", "Details"], ["activity", "Activity"]].map(([id, label]) => (
          <button key={id} type="button" role="tab" aria-selected={tab === id} className={tab === id ? "active" : ""} onClick={() => setTab(id)}>
            {label}
          </button>
        ))}
      </div>

      {tab === "details" && (
        <div className="dc-sections dc-compact">
          <section className="dc-section">
            <h3>Student</h3>
            <dl className="dc-facts">
              <div><dt>Name</dt><dd>{s.name}</dd></div>
              <div><dt>Student ID</dt><dd>{s.studentId || "-"}</dd></div>
              <div><dt>Faculty</dt><dd>{s.faculty || "-"}{s.major ? ` (${s.major})` : ""}</dd></div>
              <div><dt>Semester · GPA</dt><dd>{s.semester ?? "-"} · {typeof s.gpa === "number" ? s.gpa.toFixed(2) : "-"}</dd></div>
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
            <ol className="dc-steps inline" aria-label="Progress">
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
        </div>
      )}

      {tab === "activity" && (
        <section className="dc-section">
          <h3>Activity</h3>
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
      )}

      {data.canAct ? (
        <section className="dc-section dc-decide" style={{ marginTop: 12 }}>
          <h3>Your decision</h3>
          {data.needsRecommendation && (
            <label>
              <span>Your recommendation (printed on the letter, needed to approve)</span>
              <textarea rows={5} value={text} onChange={(e) => setText(e.target.value)} maxLength={1500} placeholder="Write about the student's work, in at least 40 characters." />
            </label>
          )}
          <label>
            <span>Message to the student (needed to reject or to ask a question)</span>
            <textarea rows={3} value={reason} onChange={(e) => setReason(e.target.value)} maxLength={500} placeholder="For example: please upload your passport copy, or why the request is rejected." />
          </label>
          <div className="dc-card-actions dc-decide-actions">
            <Link to="/documents/review" className="button secondary">Back to the requests</Link>
            <span className="dc-decide-gap" />
            <ExplainedButton className="button secondary" busy={busy} disabledReason={reasonMissing} warningTitle="Message needed" onClick={() => decide("moreInfo")}>
              <MessageCircleQuestion size={15} aria-hidden="true" /> Ask for more information
            </ExplainedButton>
            <ExplainedButton className="button reject" busy={busy} disabledReason={reasonMissing} warningTitle="Message needed" onClick={() => decide("reject")}>
              <X size={15} aria-hidden="true" /> Reject
            </ExplainedButton>
            <ExplainedButton className="button approve" busy={busy} disabledReason={letterMissing} warningTitle="Recommendation needed" onClick={() => decide("approve")}>
              <Check size={15} aria-hidden="true" /> Approve
            </ExplainedButton>
          </div>
        </section>
      ) : (
        <p className="cp-note">{data.waitingForStudent ? "This request is waiting for the student to answer your question." : "This request is not waiting for you."}</p>
      )}
    </div>
  );
}

export default DocumentReviewDetail;
