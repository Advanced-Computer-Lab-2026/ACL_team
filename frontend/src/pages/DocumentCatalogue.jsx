import { useEffect, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { ArrowRight, Check, ChevronRight, Hourglass, X, Zap } from "lucide-react";

import { getDocumentCatalogue, getMyDocumentRequests } from "../services/documentService.js";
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

// The student's requests, with the path each one follows
function MyRequests() {
  const [requests, setRequests] = useState(null);
  useEffect(() => {
    getMyDocumentRequests().then(setRequests).catch(() => setRequests([]));
  }, []);
  if (!requests) return <p className="cp-note">Loading...</p>;
  if (requests.length === 0) return <p className="cp-note">You have not requested any document yet.</p>;
  return (
    <div className="cp-grid">
      {requests.map((r) => (
        <article key={r.id} className="cp-card dc-card open">
          <header>
            <h3>{r.typeName}</h3>
            <span className="cp-code">{r.statusLabel}</span>
          </header>
          <small className="dc-verifier">
            {r.requestId} · {formatDate(r.submittedAt)}
          </small>
          {r.purpose && <p className="cp-desc">For: {r.purpose}</p>}
          <ol className="dc-steps" aria-label="Progress">
            {r.steps.map((st) => (
              <li key={st.label} className={st.state}>
                {st.state === "done" ? <Check size={13} aria-hidden="true" /> : <i aria-hidden="true" />}
                {st.label}
              </li>
            ))}
          </ol>
          {r.status === "AwaitingPayment" && <p className="dc-help dc-warn">Waiting for your card payment to be confirmed. If you did not finish paying, the request cancels itself after 30 minutes.</p>}
          <p className="dc-help">{r.fee === 0 ? "Free" : r.paymentStatus === "Failed" ? "Not paid. Nothing was charged." : r.paymentMethod === "card" ? `${egp(r.fee)} paid by card${r.cardLast4 ? ` ending ${r.cardLast4}` : ""}` : `${egp(r.fee)} paid from your wallet`}</p>
        </article>
      ))}
    </div>
  );
}

function DocumentCatalogue() {
  const [params, setParams] = useSearchParams();
  const tab = params.get("tab") === "requests" ? "requests" : "catalogue";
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
        {[["catalogue", "Documents"], ["requests", "My requests"]].map(([id, label]) => (
          <button key={id} type="button" role="tab" aria-selected={tab === id} className={tab === id ? "active" : ""} onClick={() => setParams(id === "requests" ? { tab: "requests" } : {})}>
            {label}
          </button>
        ))}
      </div>

      {tab === "requests" && <MyRequests />}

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
