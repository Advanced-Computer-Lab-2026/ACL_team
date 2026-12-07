import { useEffect, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { ArrowRight, Check, ChevronRight, Download, Hourglass, ShieldCheck, X, Zap } from "lucide-react";

import { downloadDocumentPdf, getDocumentCatalogue, getMyDocumentRequests, getMyDocuments, replyToDocumentRequest } from "../services/documentService.js";
import { useToast } from "../components/feedbackContext.js";
import "../styles/course-projects.css";
import "../styles/documents.css";

/*
| Official documents, the student's view (Milestone 3, feature 4, step 2).
| The student browses what the university can issue: what each document costs, whether it is issued at once or
| reviewed first, how long it stays valid, and whether they meet the requirements. The requirements are checked
| against the real records, and a failed one is explained, so nobody pays for a document they cannot get.
*/

const message = (err, fallback) => err?.response?.data?.error?.message || err?.response?.data?.message || fallback;
const ROLE = { advisor: "Advisor", coordinator: "Coordinator" };
const REQUEST_TONE = { Issued: "ok", Approved: "ok", Rejected: "bad", Cancelled: "bad", Pending: "wait", MoreInfoNeeded: "wait", AwaitingPayment: "wait" };

// One line instead of the whole path: where the request is now
function progressOf(r) {
  const done = r.steps.filter((s) => s.state === "done").length;
  const current = r.steps.find((s) => s.state === "current");
  if (r.status === "Issued") return "Done: your document is ready";
  if (r.status === "Rejected" || r.status === "Cancelled") return "Stopped";
  return `Step ${done + 1} of ${r.steps.length}${current ? ` · ${current.label}` : ""}`;
}

function DocumentCard({ doc }) {
  // A document the student cannot get yet shows only its name and what is missing
  if (!doc.eligible) {
    return (
      <article className="cp-card dc-card hidden">
        <header>
          <h3>{doc.name}</h3>
        </header>
        <ul className="dc-checks" aria-label="Why it is not available">
          {doc.requirements
            .filter((r) => !r.met)
            .map((r) => (
              <li key={r.key} className="unmet">
                <X size={14} aria-hidden="true" />
                <span>{r.reason}</span>
              </li>
            ))}
        </ul>
        <p className="dc-state no">Not available</p>
      </article>
    );
  }

  return (
    <Link to={`/documents/${doc.key}/request`} className="cp-card dc-card open dc-link" aria-label={`Request ${doc.name}`}>
      <header>
        <h3>{doc.name}</h3>
        <span className="cp-code">{doc.free ? "Free" : `${doc.fee} EGP`}</span>
      </header>
      <p className="cp-desc">{doc.description}</p>
      <div className="cp-facts">
        <div>
          {doc.autoIssue ? <Zap size={15} aria-hidden="true" /> : <ArrowRight size={15} aria-hidden="true" />}
          {doc.autoIssue ? "Issued at once" : `Reviewed by the ${doc.approvalFlow.map((r) => ROLE[r]).join(", then the ")}`}
        </div>
        <div>
          <Hourglass size={15} aria-hidden="true" /> {doc.validityDays ? `Valid for ${doc.validityDays} days` : "Never expires"}
        </div>
      </div>
      <span className="dc-go">
        Request this document <ChevronRight size={15} aria-hidden="true" />
      </span>
    </Link>
  );
}

const egp = (n) => `${Number(n).toLocaleString("en-GB", { maximumFractionDigits: 2 })} EGP`;
const formatDate = (iso) => new Date(iso).toLocaleString("en-GB", { day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" });

// One request, with the path it follows. A question from a reviewer is answered right on the card.
function RequestCard({ r, onChange }) {
  const toast = useToast();
  const [answer, setAnswer] = useState("");
  const [busy, setBusy] = useState(false);

  async function send(event) {
    event.preventDefault();
    setBusy(true);
    try {
      await replyToDocumentRequest(r.id, answer);
      toast.success("Your answer was sent.");
      onChange();
    } catch (err) {
      toast.error(message(err, "Your answer could not be sent."), "Not sent");
    } finally {
      setBusy(false);
    }
  }

  return (
    <article className={`cp-card dc-card ${["Rejected", "Cancelled"].includes(r.status) ? "stopped" : "open"}`}>
      <header>
        <h3>{r.typeName}</h3>
        <span className={`dc-state ${REQUEST_TONE[r.status] ?? "wait"}`}>{r.statusLabel}</span>
      </header>
      <small className="dc-verifier">
        {r.requestId} · {formatDate(r.submittedAt)}
      </small>
      <p className="dc-progress">{progressOf(r)}</p>
      {r.status === "AwaitingPayment" && <p className="dc-help dc-warn">Waiting for your card payment to be confirmed. If you did not finish paying, the request cancels itself after 30 minutes.</p>}
      {r.status === "Rejected" && r.lastDecision && (
        <p className="dc-help dc-warn">
          Rejected by the {ROLE[r.lastDecision.role]}: {r.lastDecision.reason}
          {r.refunded ? " Your fee was given back." : ""}
        </p>
      )}
      {r.status === "MoreInfoNeeded" && r.lastDecision && (
        <form onSubmit={send} className="dc-reply">
          <p className="dc-help dc-warn">
            The {ROLE[r.lastDecision.role]} asks: {r.lastDecision.reason}
          </p>
          <textarea rows={2} value={answer} onChange={(e) => setAnswer(e.target.value)} maxLength={1000} placeholder="Type your answer" aria-label="Your answer" />
          <button type="submit" className="button primary" disabled={busy || answer.trim().length < 2}>
            {busy ? "Sending..." : "Send answer"}
          </button>
        </form>
      )}
      {r.status === "Issued" && (
        <Link to="/documents?tab=documents" className="dc-go">
          Open it in My documents <ChevronRight size={15} aria-hidden="true" />
        </Link>
      )}
      <p className="dc-help">{r.fee === 0 ? "Free" : r.paymentStatus === "Failed" ? "Not paid. Nothing was charged." : r.paymentStatus === "Refunded" ? `${egp(r.fee)} refunded` : r.paymentMethod === "card" ? `${egp(r.fee)} paid by card${r.cardLast4 ? ` ending ${r.cardLast4}` : ""}` : `${egp(r.fee)} paid from your wallet`}</p>
    </article>
  );
}

function MyRequests() {
  const [requests, setRequests] = useState(null);
  const [version, setVersion] = useState(0);
  useEffect(() => {
    getMyDocumentRequests().then(setRequests).catch(() => setRequests([]));
  }, [version]);
  if (!requests) return <p className="cp-note">Loading...</p>;
  if (requests.length === 0) return <p className="cp-note">You have not requested any document yet.</p>;
  return (
    <div className="cp-grid">
      {requests.map((r) => (
        <RequestCard key={r.id} r={r} onChange={() => setVersion((v) => v + 1)} />
      ))}
    </div>
  );
}

const STATE = { Active: ["Valid", "ok"], Expired: ["Expired", "wait"], Revoked: ["Revoked", "bad"], Replaced: ["Replaced", "wait"] };
const day = (iso) => new Date(iso).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" });

// The documents that were issued to the student: download the PDF, or open the page anyone scanning the QR sees
function MyDocuments() {
  const toast = useToast();
  const [documents, setDocuments] = useState(null);
  const [busy, setBusy] = useState("");
  useEffect(() => {
    getMyDocuments().then(setDocuments).catch(() => setDocuments([]));
  }, []);

  async function download(d) {
    setBusy(d.id);
    try {
      await downloadDocumentPdf(d.id, `${d.documentId}.pdf`);
    } catch (err) {
      toast.error(message(err, "The document could not be downloaded."), "Not downloaded");
    } finally {
      setBusy("");
    }
  }

  if (!documents) return <p className="cp-note">Loading...</p>;
  if (documents.length === 0) return <p className="cp-note">No document has been issued to you yet. Once a request is approved, it appears here.</p>;
  return (
    <div className="cp-grid">
      {documents.map((d) => {
        const [label, tone] = STATE[d.status];
        return (
          <article key={d.id} className={`cp-card dc-card ${d.status === "Active" ? "open" : d.status === "Revoked" ? "stopped" : "hidden"}`}>
            <header>
              <h3>{d.typeName}</h3>
              <span className={`dc-state ${tone}`}>{label}</span>
            </header>
            <small className="dc-verifier">
              {d.documentId} · {d.expiresAt ? `${d.status === "Expired" ? "expired" : "until"} ${day(d.expiresAt)}` : "no expiry"}
            </small>
            {d.statusReason && <p className="dc-help dc-warn">{d.statusReason}</p>}
            <div className="dc-actions">
              <button type="button" className="button primary" onClick={() => download(d)} disabled={busy === d.id}>
                <Download size={14} aria-hidden="true" /> {busy === d.id ? "Preparing..." : "Download PDF"}
              </button>
              <Link className="button secondary" to={new URL(d.verifyUrl).pathname}>
                <ShieldCheck size={14} aria-hidden="true" /> Check page
              </Link>
            </div>
          </article>
        );
      })}
    </div>
  );
}

function DocumentCatalogue() {
  const [params, setParams] = useSearchParams();
  const tab = ["requests", "documents"].includes(params.get("tab")) ? params.get("tab") : "catalogue";
  const [documents, setDocuments] = useState(null);
  const [error, setError] = useState("");
  const [filter, setFilter] = useState("");

  useEffect(() => {
    getDocumentCatalogue().then(setDocuments).catch((err) => setError(message(err, "The documents could not be loaded.")));
  }, []);

  const shown = documents?.filter((d) => (filter === "can" ? d.eligible : filter === "cannot" ? !d.eligible : true));

  return (
    <div className="cp-page">
      <div className="page-heading">
        <div>
          <p className="eyebrow">STUDENT · OFFICIAL DOCUMENTS</p>
          <h1>Official documents</h1>
          <p className="page-description">
            Documents the university can issue to you, each with a QR code anyone can scan to check it is genuine. A document you cannot get yet shows what is missing.
          </p>
        </div>
      </div>

      {error && (
        <p className="error-message" role="alert">
          {error}
        </p>
      )}

      <div className="template-tabs" role="tablist">
        {[["catalogue", "Documents"], ["requests", "My requests"], ["documents", "My documents"]].map(([id, label]) => (
          <button key={id} type="button" role="tab" aria-selected={tab === id} className={tab === id ? "active" : ""} onClick={() => setParams(id === "catalogue" ? {} : { tab: id })}>
            {label}
          </button>
        ))}
      </div>

      {tab === "requests" && <MyRequests />}
      {tab === "documents" && <MyDocuments />}

      {tab === "catalogue" && documents && (
        <div className="dc-filters" role="group" aria-label="Filter the documents">
          {[["", "All"], ["can", "Available"], ["cannot", "Not available"]].map(([id, label]) => (
            <button key={id || "all"} type="button" className={`dc-filter${filter === id ? " on" : ""}`} aria-pressed={filter === id} onClick={() => setFilter(id)}>
              {label}
            </button>
          ))}
        </div>
      )}

      {tab === "catalogue" && documents?.length === 0 && <p className="cp-note">No documents are available right now.</p>}
      {tab === "catalogue" && (
        <div className="cp-grid">
          {shown?.map((d) => (
            <DocumentCard key={d.id} doc={d} />
          ))}
        </div>
      )}
      {tab === "catalogue" && shown?.length === 0 && documents?.length > 0 && <p className="cp-note">No documents match this filter.</p>}
    </div>
  );
}

export default DocumentCatalogue;
