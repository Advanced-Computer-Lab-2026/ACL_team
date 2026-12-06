import { useCallback, useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { ArrowRight, Coins, Eye, EyeOff, FileText, Hourglass, Pencil, Plus } from "lucide-react";

import { getDocumentEvents, getDocumentMeta, getDocumentTypes, setDocumentTypeActive } from "../services/documentService.js";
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
        {[["types", "Documents"], ["activity", "Activity"]].map(([id, label]) => (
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
      {tab === "activity" && <Activity version={version} />}

    </div>
  );
}

export default DocumentTypes;
