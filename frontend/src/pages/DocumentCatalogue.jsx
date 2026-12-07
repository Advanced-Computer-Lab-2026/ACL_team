import { useEffect, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { ChevronRight, Coins, Hourglass, UserCheck, Wallet, Zap } from "lucide-react";

import { getDocumentCatalogue, getMyDocumentRequests, getMyDocuments, replyToDocumentRequest } from "../services/documentService.js";
import { CertCard } from "../components/CertCard.jsx";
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
      <CertCard typeKey={doc.key} title={doc.name} state="muted" ribbon={{ label: "Not available", tone: "wait" }} lines={doc.requirements.filter((r) => !r.met).map((r) => r.reason)} />
    );
  }
  const facts = [
    { icon: Coins, text: doc.free ? "Free" : `${doc.fee} EGP` },
    { icon: Hourglass, text: doc.validityDays ? `${doc.validityDays} days` : "No expiry" },
    { icon: doc.autoIssue ? Zap : UserCheck, text: doc.autoIssue ? "Issued at once" : doc.approvalFlow.map((r) => ROLE[r]).join(" + ") },
  ];
  return (
    <CertCard to={`/documents/${doc.key}/request`} typeKey={doc.key} title={doc.name} ribbon={{ label: "Available", tone: "ok" }} facts={facts} label={`Request ${doc.name}`}>
      <span className="dc-cert-go">
        Request <ChevronRight size={14} aria-hidden="true" />
      </span>
    </CertCard>
  );
}

const egp = (n) => `${Number(n).toLocaleString("en-GB", { maximumFractionDigits: 2 })} EGP`;
const formatDate = (iso) => new Date(iso).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" });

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

  const payment = r.fee === 0 ? "Free" : r.paymentStatus === "Failed" ? "Not paid" : r.paymentStatus === "Refunded" ? `${egp(r.fee)} refunded` : r.paymentMethod === "card" ? `${egp(r.fee)} by card` : `${egp(r.fee)} from wallet`;
  return (
    <CertCard
      typeKey={r.typeKey}
      title={r.typeName}
      state={["Rejected", "Cancelled"].includes(r.status) ? "stopped" : ""}
      ribbon={{ label: r.statusLabel, tone: REQUEST_TONE[r.status] ?? "wait" }}
      lines={[progressOf(r)]}
      facts={[{ icon: Wallet, text: payment }]}
      foot={`${r.requestId} · ${formatDate(r.submittedAt)}`}
    >
      {r.status === "AwaitingPayment" && <p className="dc-help dc-warn">Waiting for your card payment. It cancels itself after 30 minutes.</p>}
      {r.status === "Rejected" && r.lastDecision && (
        <p className="dc-help dc-warn">
          {ROLE[r.lastDecision.role]}: {r.lastDecision.reason}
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
        <Link to="/documents?tab=documents" className="dc-cert-go">
          Open it in My documents <ChevronRight size={14} aria-hidden="true" />
        </Link>
      )}
    </CertCard>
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
    <div className="dc-certs">
      {requests.map((r) => (
        <RequestCard key={r.id} r={r} onChange={() => setVersion((v) => v + 1)} />
      ))}
    </div>
  );
}

const STATE = { Active: ["Valid", "ok"], Expired: ["Expired", "wait"], Revoked: ["Revoked", "bad"], Replaced: ["Replaced", "wait"] };
const day = (iso) => new Date(iso).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" });

// The documents that were issued to the student, each a small certificate. Click one to see everything on it.
function MyDocuments() {
  const [documents, setDocuments] = useState(null);
  useEffect(() => {
    getMyDocuments().then(setDocuments).catch(() => setDocuments([]));
  }, []);

  if (!documents) return <p className="cp-note">Loading...</p>;
  if (documents.length === 0) return <p className="cp-note">No document has been issued to you yet. Once a request is approved, it appears here.</p>;
  return (
    <div className="dc-certs">
      {documents.map((d) => {
        const [label, tone] = STATE[d.status];
        return (
          <CertCard
            key={d.id}
            to={`/documents/mine/${d.id}`}
            typeKey={d.typeKey}
            title={d.typeName}
            state={tone === "bad" ? "stopped" : ""}
            ribbon={{ label, tone }}
            lines={[d.documentId]}
            foot={d.expiresAt ? `${d.status === "Expired" ? "Expired" : "Valid until"} ${day(d.expiresAt)}` : "Never expires"}
            label={`Open ${d.typeName}, ${label}`}
          />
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
        <div className="dc-certs">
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
