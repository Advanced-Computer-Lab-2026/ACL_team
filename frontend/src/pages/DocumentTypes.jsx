import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { ArrowRight, Coins, Eye, EyeOff, FileText, Hourglass, Pencil, Plus, ScrollText, X } from "lucide-react";

import {
  createDocumentType,
  getDocumentEvents,
  getDocumentMeta,
  getDocumentTemplates,
  getDocumentTypes,
  getTemplateVersions,
  saveDocumentTemplate,
  setDocumentTypeActive,
  updateDocumentType,
} from "../services/documentService.js";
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

const toggle = (list, value) => (list.includes(value) ? list.filter((v) => v !== value) : [...list, value]);

function Chips({ options, value, onChange, label }) {
  return (
    <div className="dc-chips" role="group" aria-label={label}>
      {options.map((o) => (
        <button key={o.key} type="button" className={`dc-chip${value.includes(o.key) ? " on" : ""}`} aria-pressed={value.includes(o.key)} title={o.description} onClick={() => onChange(toggle(value, o.key))}>
          {o.label}
        </button>
      ))}
    </div>
  );
}

// Fills the placeholders with sample data, so the Administrator sees roughly how the paper will read
function fill(text, placeholders) {
  const samples = Object.fromEntries(placeholders.map((p) => [p.key, p.sample]));
  return text.replace(/\{\{\s*(\w+)\s*\}\}/g, (all, name) => samples[name] ?? all);
}

/* ------------------------------------------------------------------------------- type form */

function TypeForm({ type, meta, onClose, onSaved }) {
  const toast = useToast();
  const editing = Boolean(type);
  const [name, setName] = useState(type?.name ?? "");
  const [description, setDescription] = useState(type?.description ?? "");
  const [fee, setFee] = useState(type?.fee ?? 0);
  const [eligibility, setEligibility] = useState(type?.eligibility ?? ["activeStudent"]);
  const [approvalFlow, setApprovalFlow] = useState(type?.approvalFlow ?? []);
  const [validity, setValidity] = useState(type?.validityDays ?? "");
  const [requiresPurpose, setRequiresPurpose] = useState(type?.requiresPurpose ?? true);
  const [disclosedFields, setDisclosed] = useState(type?.disclosedFields ?? ["studentName", "issueDate"]);
  const [tplTitle, setTplTitle] = useState("");
  const [tplBody, setTplBody] = useState("");
  const [busy, setBusy] = useState(false);

  const roles = meta.approverRoles.map((r) => ({ key: r, label: ROLE[r] ?? r }));

  async function submit(event) {
    event.preventDefault();
    setBusy(true);
    const data = {
      name,
      description,
      fee: Number(fee),
      eligibility,
      approvalFlow,
      validityDays: validity === "" ? null : Number(validity),
      requiresPurpose,
      disclosedFields,
    };
    try {
      if (editing) await updateDocumentType(type.id, data);
      else await createDocumentType({ ...data, template: { title: tplTitle || name, body: tplBody } });
      toast.success(editing ? "Document type updated." : "Document type created.");
      onSaved();
    } catch (err) {
      toast.error(message(err, "The document type could not be saved."), "Not saved");
    } finally {
      setBusy(false);
    }
  }

  return createPortal(
    <div className="cp-overlay" role="presentation" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <form className="cp-modal dc-modal-wide" onSubmit={submit} role="dialog" aria-modal="true" aria-label={editing ? "Edit document type" : "New document type"}>
        <header>
          <h3>{editing ? `Edit ${type.name}` : "New document type"}</h3>
          <button type="button" className="cp-x" onClick={onClose} aria-label="Close">
            <X size={18} />
          </button>
        </header>

        <label>
          <span>Name</span>
          <input value={name} onChange={(e) => setName(e.target.value)} maxLength={80} required />
        </label>
        <label>
          <span>What students are told about it</span>
          <textarea value={description} onChange={(e) => setDescription(e.target.value)} maxLength={400} rows={2} />
        </label>

        <div className="cp-two">
          <label>
            <span>Fee (EGP, 0 for free)</span>
            <input type="number" min="0" max="10000" step="0.01" value={fee} onChange={(e) => setFee(e.target.value)} required />
          </label>
          <label>
            <span>Valid for (days, empty for no expiry)</span>
            <input type="number" min="1" max="3650" value={validity} onChange={(e) => setValidity(e.target.value)} />
          </label>
        </div>

        <div className="dc-fieldset">
          Approvals, in order <small>Leave empty and the system issues it by itself once the student is eligible and has paid.</small>
          <Chips options={roles} value={approvalFlow} label="Approvals" onChange={(next) => setApprovalFlow(meta.approverRoles.filter((r) => next.includes(r)))} />
          {approvalFlow.length > 1 && <small>Order: {approvalFlow.map((r) => ROLE[r]).join(" then ")}</small>}
        </div>

        <div className="dc-fieldset">
          The student must satisfy <small>Checked before any payment is taken. Someone who fails is told why and is not charged.</small>
          <Chips options={meta.eligibilityRules} value={eligibility} onChange={setEligibility} label="Eligibility rules" />
        </div>

        <div className="dc-fieldset">
          A public QR scan may show <small>The document type, the issuer and whether it is valid are always shown. Never grades or private records.</small>
          <Chips options={meta.disclosureFields} value={disclosedFields} onChange={setDisclosed} label="Public disclosure" />
        </div>

        <label className="cp-check">
          <input type="checkbox" checked={requiresPurpose} onChange={(e) => setRequiresPurpose(e.target.checked)} />
          <span>The student must say what the document is for</span>
        </label>

        {!editing && (
          <>
            <label>
              <span>Document title (printed at the top)</span>
              <input value={tplTitle} onChange={(e) => setTplTitle(e.target.value)} maxLength={120} placeholder="Same as the name" />
            </label>
            <label>
              <span>Wording of the document</span>
              <textarea value={tplBody} onChange={(e) => setTplBody(e.target.value)} rows={5} required placeholder="This is to certify that {{studentName}} ..." />
            </label>
            <div className="dc-ph" aria-label="Placeholders">
              {meta.placeholders.map((p) => (
                <button key={p.key} type="button" title={p.label} onClick={() => setTplBody((b) => `${b}{{${p.key}}}`)}>
                  {`{{${p.key}}}`}
                </button>
              ))}
            </div>
          </>
        )}
        {editing && <p className="cp-note">The wording is edited in the Templates tab, where every version is kept.</p>}

        <div className="cp-actions">
          <button type="button" className="button secondary" onClick={onClose}>
            Cancel
          </button>
          <button type="submit" className="button primary" disabled={busy}>
            {busy ? "Saving..." : editing ? "Save changes" : "Create document type"}
          </button>
        </div>
      </form>
    </div>,
    document.body,
  );
}

/* ------------------------------------------------------------------------------ type card */

function TypeCard({ type, meta, onChange }) {
  const toast = useToast();
  const [editing, setEditing] = useState(false);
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
        <button type="button" className="button secondary" onClick={() => setEditing(true)} disabled={busy}>
          <Pencil size={14} aria-hidden="true" /> Edit
        </button>
        <button type="button" className="button secondary" onClick={flip} disabled={busy}>
          {type.active ? <EyeOff size={14} aria-hidden="true" /> : <Eye size={14} aria-hidden="true" />} {type.active ? "Hide" : "Show"}
        </button>
      </footer>
      {editing && (
        <TypeForm
          type={type}
          meta={meta}
          onClose={() => setEditing(false)}
          onSaved={() => {
            setEditing(false);
            onChange();
          }}
        />
      )}
    </article>
  );
}

/* ------------------------------------------------------------------------------- templates */

function TemplateEditor({ template, meta, onClose, onSaved }) {
  const toast = useToast();
  const [title, setTitle] = useState(template.title);
  const [body, setBody] = useState(template.body);
  const [note, setNote] = useState("");
  const [versions, setVersions] = useState([]);
  const [busy, setBusy] = useState(false);
  const area = useRef(null);

  useEffect(() => {
    getTemplateVersions(template.key).then(setVersions).catch(() => {});
  }, [template.key]);

  const insert = (key) => {
    const el = area.current;
    const at = el?.selectionStart ?? body.length;
    setBody(`${body.slice(0, at)}{{${key}}}${body.slice(el?.selectionEnd ?? at)}`);
  };

  async function submit(event) {
    event.preventDefault();
    setBusy(true);
    try {
      const saved = await saveDocumentTemplate(template.key, { title, body, note });
      toast.success(`Saved as version ${saved.version}. Documents issued earlier keep their old wording.`);
      onSaved();
    } catch (err) {
      toast.error(message(err, "The template could not be saved."), "Not saved");
    } finally {
      setBusy(false);
    }
  }

  return createPortal(
    <div className="cp-overlay" role="presentation" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <form className="cp-modal dc-modal-wide" onSubmit={submit} role="dialog" aria-modal="true" aria-label="Edit template">
        <header>
          <h3>{template.usedBy.join(", ") || template.key} · version {template.version}</h3>
          <button type="button" className="cp-x" onClick={onClose} aria-label="Close">
            <X size={18} />
          </button>
        </header>
        <div className="dc-tpl">
          <div style={{ display: "grid", gap: 10, alignContent: "start" }}>
            <label>
              <span>Title</span>
              <input value={title} onChange={(e) => setTitle(e.target.value)} maxLength={120} required />
            </label>
            <label>
              <span>Wording (a blank line starts a new paragraph)</span>
              <textarea ref={area} value={body} onChange={(e) => setBody(e.target.value)} rows={11} maxLength={4000} required />
            </label>
            <div className="dc-ph" aria-label="Placeholders">
              {meta.placeholders.map((p) => (
                <button key={p.key} type="button" title={p.label} onClick={() => insert(p.key)}>
                  {`{{${p.key}}}`}
                </button>
              ))}
            </div>
            <label>
              <span>What changed (optional)</span>
              <input value={note} onChange={(e) => setNote(e.target.value)} maxLength={200} />
            </label>
          </div>
          <div style={{ display: "grid", gap: 8, alignContent: "start" }}>
            <strong style={{ fontSize: "0.88rem" }}>Preview with sample data</strong>
            <div className="dc-paper">
              <h4>{fill(title, meta.placeholders)}</h4>
              {fill(body, meta.placeholders)}
            </div>
            <ul className="dc-versions">
              {versions.map((v) => (
                <li key={v.version}>
                  <b>Version {v.version}</b>
                  {v.active ? " (current)" : ""} · {v.createdBy} · {formatDate(v.createdAt)}
                  {v.note ? ` · ${v.note}` : ""}
                </li>
              ))}
            </ul>
          </div>
        </div>
        <div className="cp-actions">
          <button type="button" className="button secondary" onClick={onClose}>
            Cancel
          </button>
          <button type="submit" className="button primary" disabled={busy}>
            {busy ? "Saving..." : "Save as a new version"}
          </button>
        </div>
      </form>
    </div>,
    document.body,
  );
}

function Templates({ meta, version, onChange }) {
  const [templates, setTemplates] = useState(null);
  const [editing, setEditing] = useState(null);

  useEffect(() => {
    getDocumentTemplates().then(setTemplates).catch(() => setTemplates([]));
  }, [version]);

  if (!templates) return <p className="cp-note">Loading...</p>;
  return (
    <>
      <div className="cp-grid">
        {templates.map((t) => (
          <article key={t.key} className="cp-card open">
            <header>
              <h3>{t.title}</h3>
              <span className="cp-code">v{t.version}</span>
            </header>
            <p className="cp-desc">{t.body.length > 150 ? `${t.body.slice(0, 150)}...` : t.body}</p>
            <div className="cp-facts">
              <div>
                <FileText size={15} aria-hidden="true" /> Used by {t.usedBy.join(", ") || "no document type"}
              </div>
              <div>
                <ScrollText size={15} aria-hidden="true" /> {t.versions} version{t.versions === 1 ? "" : "s"} kept
              </div>
            </div>
            <footer>
              <button type="button" className="button secondary" onClick={() => setEditing(t)}>
                <Pencil size={14} aria-hidden="true" /> Edit wording
              </button>
            </footer>
          </article>
        ))}
      </div>
      {editing && (
        <TemplateEditor
          template={editing}
          meta={meta}
          onClose={() => setEditing(null)}
          onSaved={() => {
            setEditing(null);
            onChange();
          }}
        />
      )}
    </>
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
  const [creating, setCreating] = useState(false);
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
        <button type="button" className="button primary" onClick={() => setCreating(true)} disabled={!meta}>
          <Plus size={16} aria-hidden="true" /> New document type
        </button>
      </div>

      {error && (
        <p className="error-message" role="alert">
          {error}
        </p>
      )}

      {types && (
        <div className="cp-summary">
          <div><b>{count(true)}</b> available to students</div>
          <div><b>{count(false)}</b> hidden</div>
          <div><b>{types.filter((t) => t.autoIssue && t.active).length}</b> issued automatically</div>
        </div>
      )}

      <div className="template-tabs" role="tablist">
        {[["types", "Document types"], ["templates", "Templates"], ["activity", "Activity"]].map(([id, label]) => (
          <button key={id} type="button" role="tab" aria-selected={tab === id} className={tab === id ? "active" : ""} onClick={() => setTab(id)}>
            {label}
          </button>
        ))}
      </div>

      {tab === "types" && meta && (
        <div className="cp-grid">
          {types?.map((t) => (
            <TypeCard key={t.id} type={t} meta={meta} onChange={reload} />
          ))}
        </div>
      )}
      {tab === "templates" && meta && <Templates meta={meta} version={version} onChange={reload} />}
      {tab === "activity" && <Activity version={version} />}

      {creating && meta && (
        <TypeForm
          meta={meta}
          onClose={() => setCreating(false)}
          onSaved={() => {
            setCreating(false);
            reload();
          }}
        />
      )}
    </div>
  );
}

export default DocumentTypes;
