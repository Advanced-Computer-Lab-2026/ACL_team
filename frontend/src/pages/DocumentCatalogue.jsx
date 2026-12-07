import { useEffect, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";

import { getDocumentCatalogue, getMyDocumentRequests, getMyDocuments } from "../services/documentService.js";
import { CertCard } from "../components/CertCard.jsx";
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


function DocumentCard({ doc }) {
  // Everything about the document (cost, review, what is missing) is on the page that opens
  return (
    <CertCard
      to={`/documents/${doc.key}/request`}
      typeKey={doc.key}
      title={doc.name}
      state={doc.eligible ? "" : "muted"}
      ribbon={doc.eligible ? { label: "Available", tone: "ok" } : { label: "Not available", tone: "wait" }}
      label={`${doc.name}, ${doc.eligible ? "available" : "not available"}`}
    />
  );
}

const formatDate = (iso) => new Date(iso).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" });

// A request is a small certificate; its progress, payment and any question open on the page behind it
function RequestCard({ r }) {
  return (
    <CertCard
      to={`/documents/requests/${r.id}`}
      typeKey={r.typeKey}
      title={r.typeName}
      state={["Rejected", "Cancelled"].includes(r.status) ? "stopped" : ""}
      ribbon={{ label: r.statusLabel, tone: REQUEST_TONE[r.status] ?? "wait" }}
      foot={formatDate(r.submittedAt)}
      label={`${r.typeName}, ${r.statusLabel}`}
    />
  );
}

function MyRequests() {
  const [requests, setRequests] = useState(null);
  useEffect(() => {
    getMyDocumentRequests().then(setRequests).catch(() => setRequests([]));
  }, []);
  if (!requests) return <p className="cp-note">Loading...</p>;
  if (requests.length === 0) return <p className="cp-note">You have not requested any document yet.</p>;
  return (
    <div className="dc-certs">
      {requests.map((r) => (
        <RequestCard key={r.id} r={r} />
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
