import { useEffect, useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { Check } from "lucide-react";

import { cancelDocumentRequest, getMyDocumentRequest, replyToDocumentRequest } from "../services/documentService.js";
import { useToast } from "../components/feedbackContext.js";
import "../styles/course-projects.css";
import "../styles/documents.css";

/*
| One of the student's requests (feature 4): where it is, what was paid, and anything a reviewer said.
| A question from a reviewer is answered here, and an unpaid card request can be cancelled here.
*/

const message = (err, fallback) => err?.response?.data?.error?.message || err?.response?.data?.message || fallback;
const day = (iso) => new Date(iso).toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric" });
const egp = (n) => `${Number(n).toLocaleString("en-GB", { maximumFractionDigits: 2 })} EGP`;
const ROLE = { advisor: "Advisor", coordinator: "Coordinator" };
const TONE = { Issued: "ok", Approved: "ok", Rejected: "bad", Cancelled: "bad", Pending: "wait", MoreInfoNeeded: "wait", AwaitingPayment: "wait" };

function DocumentRequestDetail() {
  const { id } = useParams();
  const navigate = useNavigate();
  const toast = useToast();
  const [r, setR] = useState(null);
  const [error, setError] = useState("");
  const [answer, setAnswer] = useState("");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    getMyDocumentRequest(id).then(setR).catch((err) => setError(message(err, "The request could not be loaded.")));
  }, [id]);

  async function send(event) {
    event.preventDefault();
    setBusy(true);
    try {
      setR(await replyToDocumentRequest(id, answer));
      setAnswer("");
      toast.success("Your answer was sent.");
    } catch (err) {
      toast.error(message(err, "Your answer could not be sent."), "Not sent");
    } finally {
      setBusy(false);
    }
  }

  async function cancel() {
    setBusy(true);
    try {
      setR(await cancelDocumentRequest(id));
    } catch (err) {
      toast.error(message(err, "The request could not be cancelled."));
    } finally {
      setBusy(false);
    }
  }

  if (error)
    return (
      <div className="cp-page">
        <p className="error-message" role="alert">{error}</p>
        <Link to="/documents?tab=requests" className="button secondary" style={{ width: "fit-content" }}>Back to my requests</Link>
      </div>
    );
  if (!r) return <div className="cp-page"><p className="cp-note">Loading...</p></div>;

  const payment = r.fee === 0 ? "Free" : r.paymentStatus === "Failed" ? "Not paid. Nothing was charged." : r.paymentStatus === "Refunded" ? `${egp(r.fee)} refunded` : r.paymentMethod === "card" ? `${egp(r.fee)} paid by card${r.cardLast4 ? ` ending ${r.cardLast4}` : ""}` : `${egp(r.fee)} paid from your wallet`;

  return (
    <div className="cp-page">
      <div className="page-heading">
        <div>
          <p className="eyebrow">MY REQUEST</p>
          <h1>{r.typeName}</h1>
          <p className="page-description">{r.requestId} · asked on {day(r.submittedAt)}</p>
        </div>
        <span className={`dc-state ${TONE[r.status] ?? "wait"}`} style={{ alignSelf: "start" }}>{r.statusLabel}</span>
      </div>

      <div className="dc-sections">
        <section className="dc-section">
          <h3>Progress</h3>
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
          <h3>Details</h3>
          <dl className="dc-facts">
            <div><dt>Purpose</dt><dd>{r.purpose || "-"}</dd></div>
            <div><dt>Payment</dt><dd>{payment}</dd></div>
          </dl>
        </section>
      </div>

      {r.status === "AwaitingPayment" && (
        <section className="dc-section" style={{ marginTop: 12 }}>
          <h3>Waiting for your card payment</h3>
          <p className="dc-help dc-warn">If you did not finish paying, the request cancels itself after 30 minutes and nothing is charged.</p>
          <div className="dc-actions">
            <button type="button" className="button secondary" onClick={cancel} disabled={busy}>Cancel this request</button>
          </div>
        </section>
      )}

      {r.status === "Rejected" && r.lastDecision && (
        <section className="dc-section" style={{ marginTop: 12 }}>
          <h3>Rejected by the {ROLE[r.lastDecision.role]}</h3>
          <p className="dc-help dc-warn">{r.lastDecision.reason}{r.refunded ? " Your fee was given back." : ""}</p>
        </section>
      )}

      {r.status === "MoreInfoNeeded" && r.lastDecision && (
        <form onSubmit={send} className="dc-section dc-decide" style={{ marginTop: 12 }}>
          <h3>The {ROLE[r.lastDecision.role]} asks</h3>
          <p className="dc-help dc-warn">{r.lastDecision.reason}</p>
          <textarea rows={3} value={answer} onChange={(e) => setAnswer(e.target.value)} maxLength={1000} placeholder="Type your answer" aria-label="Your answer" />
          <div className="dc-card-actions">
            <button type="submit" className="button primary" disabled={busy || answer.trim().length < 2}>{busy ? "Sending..." : "Send answer"}</button>
          </div>
        </form>
      )}

      {r.status === "Issued" && r.documentRef && (
        <div className="dc-actions" style={{ marginTop: 12 }}>
          <Link to={`/documents/mine/${r.documentRef}`} className="button primary">Open the document</Link>
        </div>
      )}
      {r.status === "Issued" && !r.documentRef && <button type="button" className="button primary" style={{ marginTop: 12, width: "fit-content" }} onClick={() => navigate("/documents?tab=documents")}>Open my documents</button>}
    </div>
  );
}

export default DocumentRequestDetail;
