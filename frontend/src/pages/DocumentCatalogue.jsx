import { useEffect, useState } from "react";
import { ArrowRight, Check, Coins, Hourglass, ShieldCheck, X, Zap } from "lucide-react";

import { getDocumentCatalogue } from "../services/documentService.js";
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
  return (
    <article className={`cp-card dc-card ${doc.eligible ? "open" : "hidden"}`}>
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
        <div>
          <Coins size={15} aria-hidden="true" /> {doc.free ? "No payment needed" : "Paid from your wallet"}
        </div>
      </div>

      <ul className="dc-checks" aria-label="What you need">
        {doc.requirements.map((r) => (
          <li key={r.key} className={r.met ? "met" : "unmet"}>
            {r.met ? <Check size={14} aria-hidden="true" /> : <X size={14} aria-hidden="true" />}
            <span>
              {r.label}
              {!r.met && <small>{r.reason}</small>}
            </span>
          </li>
        ))}
      </ul>

      <p className={`dc-state ${doc.eligible ? "ok" : "no"}`}>{doc.eligible ? "You can request this document" : "Not available to you yet"}</p>
      <small className="dc-verifier">
        <ShieldCheck size={12} aria-hidden="true" /> Anyone who verifies it sees: {doc.verifierSees.length ? doc.verifierSees.join(", ").toLowerCase() : "only that it is valid"}. Never your grades.
      </small>
    </article>
  );
}

function DocumentCatalogue() {
  const [documents, setDocuments] = useState(null);
  const [error, setError] = useState("");
  const [filter, setFilter] = useState("");

  useEffect(() => {
    getDocumentCatalogue().then(setDocuments).catch((err) => setError(message(err, "The documents could not be loaded.")));
  }, []);

  const can = documents?.filter((d) => d.eligible).length ?? 0;
  const cannot = (documents?.length ?? 0) - can;
  const shown = documents?.filter((d) => (filter === "can" ? d.eligible : filter === "cannot" ? !d.eligible : true));

  return (
    <div className="cp-page">
      <div className="page-heading">
        <div>
          <p className="eyebrow">STUDENT · OFFICIAL DOCUMENTS</p>
          <h1>Official documents</h1>
          <p className="page-description">
            Documents the university can issue to you, each with a QR code anyone can scan to check it is genuine. See what each one costs and what you need first, so you only pay for a document you can get.
          </p>
        </div>
      </div>

      {error && (
        <p className="error-message" role="alert">
          {error}
        </p>
      )}

      {documents && (
        <div className="dc-filters" role="group" aria-label="Filter the documents">
          {[["", documents.length, "all"], ["can", can, "I can request"], ["cannot", cannot, "not available yet"]].map(([id, n, label]) => (
            <button key={id || "all"} type="button" className={`dc-filter${filter === id ? " on" : ""}`} aria-pressed={filter === id} onClick={() => setFilter(id)}>
              <b>{n}</b> {label}
            </button>
          ))}
        </div>
      )}

      {documents?.length === 0 && <p className="cp-note">No documents are available right now.</p>}
      <div className="cp-grid">
        {shown?.map((d) => (
          <DocumentCard key={d.id} doc={d} />
        ))}
      </div>
      {shown?.length === 0 && documents?.length > 0 && <p className="cp-note">No documents match this filter.</p>}
    </div>
  );
}

export default DocumentCatalogue;
