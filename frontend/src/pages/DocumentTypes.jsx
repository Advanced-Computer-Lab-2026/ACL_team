import { useCallback, useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { Plus } from "lucide-react";

import { getDocumentEvents, getDocumentMeta, getDocumentTypes, getIssuedDocuments } from "../services/documentService.js";
import { CertCard } from "../components/CertCard.jsx";
import "../styles/course-projects.css";
import "../styles/documents.css";

/*
| Verifiable official documents (Milestone 3, feature 4), step 1.
| The Administrator decides which documents students can ask for and how each is issued: its fee, who approves it,
| which facts must hold first, how long it stays valid, what a public QR scan may show, and the wording of the PDF.
| Everything is stored in the database; students later see only the types that are active.
*/

const message = (err, fallback) => err?.response?.data?.error?.message || err?.response?.data?.message || fallback;
const formatDate = (iso) => new Date(iso).toLocaleString("en-GB", { day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" });

/* ------------------------------------------------------------------------------ type card */

function TypeCard({ type }) {
  // Fee, validity and who approves are on the page that opens, where the document can also be edited
  return (
    <CertCard
      to={`/document-types/${type.id}`}
      typeKey={type.key}
      title={type.name}
      state={type.active ? "" : "muted"}
      ribbon={{ label: type.active ? "Available" : "Hidden", tone: type.active ? "ok" : "wait" }}
    />
  );
}

function Activity({ version }) {
  const [events, setEvents] = useState(null);
  useEffect(() => {
    getDocumentEvents().then(setEvents).catch(() => setEvents([]));
  }, [version]);
  if (!events) return <p className="cp-note">Loading...</p>;
  if (events.length === 0) return <p className="cp-note">Nothing has happened yet.</p>;
  return (
    <ol className="cp-timeline">
      {events.map((e) => (
        <li key={e.id} className={e.actor.role === "system" ? "system" : ""}>
          <strong>{e.eventType}</strong>
          <span>{e.summary}</span>
          <small>
            {e.actor.name} · {formatDate(e.createdAt)}
          </small>
        </li>
      ))}
    </ol>
  );
}

const STATE = { Active: ["Valid", "ok"], Expired: ["Expired", "wait"], Revoked: ["Revoked", "bad"], Replaced: ["Replaced", "wait"] };

// Every document that was issued: find one by its ID or the student. Open one to download, revoke or replace it.
function IssuedDocuments() {
  const [documents, setDocuments] = useState(null);
  const [search, setSearch] = useState("");
  const [status, setStatus] = useState("");

  useEffect(() => {
    const t = setTimeout(() => getIssuedDocuments({ search, status }).then(setDocuments).catch(() => setDocuments([])), 250);
    return () => clearTimeout(t);
  }, [search, status]);

  return (
    <>
      <div className="dc-issued-search">
        <input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search by document ID, student name or student ID" aria-label="Search issued documents" />
        <div className="dc-filters" role="group" aria-label="Filter by state">
          {[["", "All"], ["Active", "Valid"], ["Expired", "Expired"], ["Revoked", "Revoked"], ["Replaced", "Replaced"]].map(([id, label]) => (
            <button key={id || "all"} type="button" className={`dc-filter${status === id ? " on" : ""}`} aria-pressed={status === id} onClick={() => setStatus(id)}>
              {label}
            </button>
          ))}
        </div>
      </div>
      {!documents && <p className="cp-note">Loading...</p>}
      {documents?.length === 0 && <p className="cp-note">No issued document matches.</p>}
      <div className="dc-certs">
        {documents?.map((d) => {
          const [label, tone] = STATE[d.status];
          return <CertCard key={d.id} to={`/document-types/issued/${d.id}`} typeKey={d.typeKey} title={d.typeName} state={tone === "bad" ? "stopped" : ""} ribbon={{ label, tone }} kicker={d.studentName} foot={d.documentId} label={`${d.typeName} of ${d.studentName}, ${label}`} />;
        })}
      </div>
    </>
  );
}

/* ---------------------------------------------------------------------------------- page */

function DocumentTypes() {
  const [meta, setMeta] = useState(null);
  const [types, setTypes] = useState(null);
  const [error, setError] = useState("");
  const [tab, setTab] = useState("types");
  const [filter, setFilter] = useState("");
  const [version, setVersion] = useState(0);

  const reload = useCallback(async () => {
    try {
      const [m, t] = await Promise.all([getDocumentMeta(), getDocumentTypes()]);
      setMeta(m);
      setTypes(t);
      setVersion((v) => v + 1);
      setError("");
    } catch (err) {
      setError(message(err, "The documents could not be loaded."));
    }
  }, []);

  useEffect(() => {
    reload();
  }, [reload]);

  const shown = types?.filter((t) => (filter === "available" ? t.active : filter === "hidden" ? !t.active : filter === "auto" ? t.autoIssue && t.active : true));
  const count = (active) => types?.filter((t) => t.active === active).length ?? 0;

  return (
    <div className="cp-page">
      <div className="page-heading">
        <div>
          <p className="eyebrow">ADMINISTRATOR · OFFICIAL DOCUMENTS</p>
          <h1>Official documents</h1>
          <p className="page-description">
            Decide which documents students can ask for and how each one is issued: the fee, who approves it, what must be true about the student first, how long it stays valid, and the wording of the PDF.
          </p>
        </div>
        <Link to="/document-types/new" className="button primary">
          <Plus size={16} aria-hidden="true" /> New document
        </Link>
      </div>

      {error && (
        <p className="error-message" role="alert">
          {error}
        </p>
      )}

      {types && (
        <div className="dc-filters" role="group" aria-label="Filter the documents">
          {[
            ["available", count(true), "available to students"],
            ["hidden", count(false), "hidden"],
            ["auto", types.filter((t) => t.autoIssue && t.active).length, "issued automatically"],
          ].map(([id, n, label]) => (
            <button key={id} type="button" className={`dc-filter${filter === id ? " on" : ""}`} aria-pressed={filter === id} onClick={() => setFilter(filter === id ? "" : id)}>
              <b>{n}</b> {label}
            </button>
          ))}
          {filter && (
            <button type="button" className="dc-filter clear" onClick={() => setFilter("")}>
              Show all
            </button>
          )}
        </div>
      )}

      <div className="template-tabs" role="tablist">
        {[["types", "Documents"], ["issued", "Issued documents"], ["activity", "Activity"]].map(([id, label]) => (
          <button key={id} type="button" role="tab" aria-selected={tab === id} className={tab === id ? "active" : ""} onClick={() => setTab(id)}>
            {label}
          </button>
        ))}
      </div>

      {tab === "types" && meta && (
        <div className="dc-certs">
          {shown?.map((t) => (
            <TypeCard key={t.id} type={t} />
          ))}
          {shown?.length === 0 && <p className="cp-note">No documents match this filter.</p>}
        </div>
      )}
      {tab === "issued" && <IssuedDocuments />}
      {tab === "activity" && <Activity version={version} />}

    </div>
  );
}

export default DocumentTypes;
