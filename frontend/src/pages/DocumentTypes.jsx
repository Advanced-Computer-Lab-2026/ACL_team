import { useCallback, useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { ArrowRight, Coins, Download, Eye, EyeOff, FileText, Hourglass, Pencil, Plus } from "lucide-react";

import { downloadDocumentPdf, getDocumentEvents, getDocumentMeta, getDocumentTypes, getIssuedDocuments, replaceIssuedDocument, revokeIssuedDocument, setDocumentTypeActive } from "../services/documentService.js";
import { useToast } from "../components/feedbackContext.js";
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
const ROLE = { advisor: "Advisor", coordinator: "Coordinator" };

/* ------------------------------------------------------------------------------ type card */

function TypeCard({ type, meta, onChange }) {
  const toast = useToast();
  const [busy, setBusy] = useState(false);
  const ruleLabel = useMemo(() => Object.fromEntries(meta.eligibilityRules.map((r) => [r.key, r.label])), [meta]);

  async function flip() {
    setBusy(true);
    try {
      await setDocumentTypeActive(type.id, !type.active);
      toast.success(type.active ? "Hidden from students." : "Students can ask for it again.");
      onChange();
    } catch (err) {
      toast.error(message(err, "The change could not be saved."));
    } finally {
      setBusy(false);
    }
  }

  return (
    <article className={`cp-card dc-card ${type.active ? "open" : "hidden"}`}>
      <header>
        <h3>{type.name}</h3>
        <span className={`cp-status ${type.active ? "open" : "closed"}`}>{type.active ? "Available" : "Hidden"}</span>
      </header>
      <p className="cp-desc">{type.description}</p>
      <div className="cp-facts">
        <div>
          <Coins size={15} aria-hidden="true" /> {type.fee === 0 ? "Free" : `${type.fee} EGP`}
        </div>
        <div>
          <Hourglass size={15} aria-hidden="true" /> {type.validityDays ? `Valid for ${type.validityDays} days` : "Never expires"}
        </div>
        <div>
          <FileText size={15} aria-hidden="true" /> {type.template ? `Template v${type.template.version}` : "No template"}
        </div>
      </div>
      <div className="dc-flow" aria-label="How it is issued">
        {type.autoIssue ? (
          <span className="dc-step auto">Issued automatically</span>
        ) : (
          type.approvalFlow.flatMap((role, i) => [
            i > 0 ? <ArrowRight key={`a${role}`} size={14} className="dc-arrow" aria-hidden="true" /> : null,
            <span key={role} className="dc-step">
              {ROLE[role]} approves
            </span>,
          ])
        )}
      </div>
      <div className="dc-rules">
        {type.eligibility.map((r) => (
          <span key={r}>{ruleLabel[r] ?? r}</span>
        ))}
      </div>
      <footer>
        <Link to={`/document-types/${type.id}`} className="button primary">
          <Pencil size={14} aria-hidden="true" /> Edit
        </Link>
        <button type="button" className="button secondary" onClick={flip} disabled={busy}>
          {type.active ? <EyeOff size={14} aria-hidden="true" /> : <Eye size={14} aria-hidden="true" />} {type.active ? "Hide" : "Show"}
        </button>
      </footer>
    </article>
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

const STATE = { Active: ["Valid", "ok"], Expired: ["Expired", "no"], Revoked: ["Revoked", "no"], Replaced: ["Replaced", "no"] };
const day = (iso) => new Date(iso).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" });

// Every document that was issued: find one by its ID or the student, download it, revoke it or replace it
function IssuedDocuments({ onChange }) {
  const toast = useToast();
  const [documents, setDocuments] = useState(null);
  const [search, setSearch] = useState("");
  const [status, setStatus] = useState("");
  const [open, setOpen] = useState(null); // { id, action }
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  const [version, setVersion] = useState(0);

  useEffect(() => {
    const t = setTimeout(() => getIssuedDocuments({ search, status }).then(setDocuments).catch(() => setDocuments([])), 250);
    return () => clearTimeout(t);
  }, [search, status, version]);

  async function submit(event) {
    event.preventDefault();
    setBusy(true);
    try {
      if (open.action === "revoke") await revokeIssuedDocument(open.id, reason);
      else await replaceIssuedDocument(open.id, reason);
      toast.success(open.action === "revoke" ? "The document was revoked and the student was told." : "A new document was issued and the old one was retired.");
      setOpen(null);
      setReason("");
      setVersion((v) => v + 1);
      onChange();
    } catch (err) {
      toast.error(message(err, "The change could not be saved."), "Not saved");
    } finally {
      setBusy(false);
    }
  }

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
      <div className="cp-grid">
        {documents?.map((d) => {
          const [label, tone] = STATE[d.status];
          return (
            <article key={d.id} className={`cp-card dc-card ${d.status === "Active" ? "open" : "hidden"}`}>
              <header>
                <h3>{d.typeName}</h3>
                <span className={`dc-state ${tone}`}>{label}</span>
              </header>
              <p className="cp-desc">
                <b>{d.studentName}</b> · {d.studentId}
              </p>
              <small className="dc-verifier">
                {d.documentId} · issued {day(d.issuedAt)}
                {d.expiresAt ? ` · until ${day(d.expiresAt)}` : ""}
              </small>
              {d.statusReason && <p className="dc-help dc-warn">{d.statusReason}</p>}
              {open?.id === d.id ? (
                <form onSubmit={submit} className="dc-revoke">
                  <label className="dc-help">{open.action === "revoke" ? "Why is this document revoked? The student will read it." : "Why is it replaced? A new document with a new ID is issued from the current records."}</label>
                  <textarea rows={2} value={reason} onChange={(e) => setReason(e.target.value)} maxLength={300} placeholder="At least 5 characters" aria-label="Reason" />
                  <div className="dc-actions">
                    <button type="submit" className={`button ${open.action === "revoke" ? "danger" : "primary"}`} disabled={busy || reason.trim().length < 5}>
                      {busy ? "Please wait..." : open.action === "revoke" ? "Revoke" : "Replace"}
                    </button>
                    <button type="button" className="button secondary" onClick={() => { setOpen(null); setReason(""); }}>Cancel</button>
                  </div>
                </form>
              ) : (
                <div className="dc-actions">
                  <button type="button" className="button secondary" onClick={() => downloadDocumentPdf(d.id, `${d.documentId}.pdf`, true).catch(() => toast.error("The document could not be downloaded."))}>
                    <Download size={14} aria-hidden="true" /> PDF
                  </button>
                  {d.status === "Active" && (
                    <>
                      <button type="button" className="button secondary" onClick={() => { setOpen({ id: d.id, action: "replace" }); setReason(""); }}>Replace</button>
                      <button type="button" className="button secondary" onClick={() => { setOpen({ id: d.id, action: "revoke" }); setReason(""); }}>Revoke</button>
                    </>
                  )}
                </div>
              )}
            </article>
          );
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
        <div className="cp-grid">
          {shown?.map((t) => (
            <TypeCard key={t.id} type={t} meta={meta} onChange={reload} />
          ))}
          {shown?.length === 0 && <p className="cp-note">No documents match this filter.</p>}
        </div>
      )}
      {tab === "issued" && <IssuedDocuments onChange={() => setVersion((v) => v + 1)} />}
      {tab === "activity" && <Activity version={version} />}

    </div>
  );
}

export default DocumentTypes;
