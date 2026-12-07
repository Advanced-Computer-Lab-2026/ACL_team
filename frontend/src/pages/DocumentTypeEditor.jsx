import { Fragment, useEffect, useMemo, useRef, useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { Check, ChevronDown, Lock, Plus, QrCode } from "lucide-react";

import {
  createDocumentType,
  getDocumentMeta,
  getDocumentTypes,
  setDocumentTypeActive,
  getTemplateVersions,
  saveDocumentTemplate,
  updateDocumentType,
} from "../services/documentService.js";
import { useToast } from "../components/feedbackContext.js";
import "../styles/course-projects.css";
import "../styles/documents.css";

/*
| One page to create or change a document type (feature 4, step 1): the settings, and the wording of the paper.
| In the wording, fields are written in plain words between square brackets, like [Student name]. They are stored
| as {{studentName}} and replaced by the real data when the document is issued.
*/

const message = (err, fallback) => err?.response?.data?.error?.message || err?.response?.data?.message || fallback;
const formatDate = (iso) => new Date(iso).toLocaleString("en-GB", { day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" });

const ISSUERS = [
  { id: "auto", flow: [], title: "The system, instantly", text: "Issued as soon as the student is eligible and has paid." },
  { id: "advisor", flow: ["advisor"], title: "The student's advisor", text: "The advisor reviews the request, then it is issued." },
  { id: "coordinator", flow: ["coordinator"], title: "The coordinator", text: "The coordinator reviews the request, then it is issued." },
  { id: "both", flow: ["advisor", "coordinator"], title: "Advisor, then coordinator", text: "Both must approve, in this order." },
];
const issuerOf = (flow) => ISSUERS.find((i) => i.flow.join() === flow.join())?.id ?? "auto";

// How the fields are grouped for the person writing, in plain words
const FIELD_GROUPS = [
  { title: "About the student", keys: ["studentName", "studentId", "faculty"] },
  { title: "About the request", keys: ["purpose", "issueDate", "documentId"] },
  { title: "Studies and grades", keys: ["currentTerm", "registeredCourses", "gpa", "standing", "transcriptTable", "expectedGraduation"] },
  { title: "The advisor", keys: ["advisorName", "recommendationText"] },
];

// Where each field belongs in a document, top to bottom: who it is about, their studies, then the request details
const FIELD_ORDER = ["studentName", "studentId", "faculty", "currentTerm", "registeredCourses", "gpa", "standing", "transcriptTable", "expectedGraduation", "recommendationText", "advisorName", "purpose", "issueDate", "documentId"];
const rankOf = (key) => FIELD_ORDER.indexOf(key);

// The fields a line of text uses, as ranks
const ranksIn = (line, placeholders) => [...line.matchAll(/\[([^\]\n]+)\]/g)].map((m) => rankOf(placeholders.find((p) => p.label === m[1].trim())?.key)).filter((r) => r >= 0);

// The line a field adds: "GPA: [Cumulative GPA]". A text written by the advisor stands alone.
const lineFor = (p) => (p.key === "recommendationText" || p.key === "transcriptTable" ? `[${p.label}]` : `${p.label}: [${p.label}]`);

// Puts a new field's line before the first line that holds a field which comes later in a document, else at the end
function addField(body, p, placeholders) {
  const lines = body.split("\n");
  const mine = rankOf(p.key);
  let at = lines.findIndex((line) => ranksIn(line, placeholders).some((r) => r > mine));
  if (at === -1) at = lines.length;
  lines.splice(at, 0, lineFor(p));
  return lines.join("\n");
}

const DEFAULT_BODY = "This is to certify that [Student name], student ID [Student ID], ...\n\nIssued on [Issue date] for: [Purpose].";

// {{studentName}} <-> [Student name]
const toLabels = (text, placeholders) => text.replace(/\{\{\s*(\w+)\s*\}\}/g, (all, key) => { const p = placeholders.find((x) => x.key === key); return p ? `[${p.label}]` : all; });
const toKeys = (text, placeholders) => text.replace(/\[([^\]\n]+)\]/g, (all, label) => { const p = placeholders.find((x) => x.label === label.trim()); return p ? `{{${p.key}}}` : all; });

// The document as the student will see it, with every field replaced by a sample and highlighted
function Paper({ title, body, placeholders }) {
  const bySample = Object.fromEntries(placeholders.map((p) => [p.label, p.sample]));
  const parts = body.split(/(\[[^\]\n]+\])/g);
  return (
    <div className="dc-paper">
      <div className="dc-letterhead">German University in Cairo</div>
      <h4>{title || "Document title"}</h4>
      <div className="dc-text">
        {parts.map((part, i) => {
          const label = part.startsWith("[") && part.endsWith("]") ? part.slice(1, -1).trim() : null;
          return label && bySample[label] !== undefined ? <mark key={i}>{bySample[label]}</mark> : <Fragment key={i}>{part}</Fragment>;
        })}
      </div>
      <div className="dc-seal">
        <QrCode size={46} aria-hidden="true" />
        <small>Document ID, issue date and a QR code to verify this document are added automatically.</small>
      </div>
    </div>
  );
}

// A text box that grows with its text, so it never shows a scrollbar
function AutoText({ value, onChange, ...rest }) {
  const ref = useRef(null);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    el.style.height = "auto";
    el.style.height = `${el.scrollHeight + 2}px`;
  }, [value]);
  return <textarea ref={ref} value={value} onChange={onChange} rows={1} className="dc-auto" {...rest} />;
}

function DocumentTypeEditor() {
  const { typeId } = useParams();
  const creating = !typeId;
  const navigate = useNavigate();
  const toast = useToast();

  const [meta, setMeta] = useState(null);
  const [type, setType] = useState(null);
  const [error, setError] = useState("");
  const [tab, setTab] = useState("settings");
  const [busy, setBusy] = useState(false);

  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [fee, setFee] = useState(0);
  const [expires, setExpires] = useState(true);
  const [validity, setValidity] = useState(90);
  const [issuer, setIssuer] = useState("auto");
  const [eligibility, setEligibility] = useState(["activeStudent"]);
  const [disclosed, setDisclosed] = useState(["studentName", "issueDate"]);
  const [requiresPurpose, setRequiresPurpose] = useState(true);

  const [title, setTitle] = useState("");
  const [body, setBody] = useState(DEFAULT_BODY);
  const [note, setNote] = useState("");
  const [versions, setVersions] = useState([]);
  const area = useRef(null);
  const [fieldsOpen, setFieldsOpen] = useState(false);
  const [category, setCategory] = useState(0);

  useEffect(() => {
    let live = true;
    (async () => {
      try {
        const [m, types] = await Promise.all([getDocumentMeta(), creating ? [] : getDocumentTypes()]);
        if (!live) return;
        setMeta(m);
        if (creating) return;
        const t = types.find((x) => x.id === typeId);
        if (!t) return setError("This document type does not exist.");
        setType(t);
        setName(t.name);
        setDescription(t.description);
        setFee(t.fee);
        setExpires(t.validityDays !== null);
        setValidity(t.validityDays ?? 90);
        setIssuer(issuerOf(t.approvalFlow));
        setEligibility(t.eligibility);
        setDisclosed(t.disclosedFields);
        setRequiresPurpose(t.requiresPurpose);
        setTitle(t.template?.title ?? "");
        setBody(toLabels(t.template?.body ?? "", m.placeholders));
        setVersions(await getTemplateVersions(t.templateKey));
      } catch (err) {
        if (live) setError(message(err, "The document type could not be loaded."));
      }
    })();
    return () => {
      live = false;
    };
  }, [typeId, creating]);

  const flow = ISSUERS.find((i) => i.id === issuer).flow;
  const ruleLabel = useMemo(() => Object.fromEntries((meta?.eligibilityRules ?? []).map((r) => [r.key, r.label])), [meta]);

  // A field can only be used when this document guarantees the data behind it
  const blockedReason = (p) => {
    if (p.needsRule && !eligibility.includes(p.needsRule)) return `Turn on "${ruleLabel[p.needsRule]}" in Settings first`;
    if (p.needsApprover && !flow.includes(p.needsApprover)) return `Set the ${p.needsApprover} as issuer in Settings first`;
    return null;
  };

  // the text box grows with the text, so the whole page scrolls instead of the box
  useEffect(() => {
    const el = area.current;
    if (!el) return;
    el.style.height = "auto";
    el.style.height = `${el.scrollHeight + 2}px`;
  }, [body, tab]);

  const labelsIn = useMemo(() => new Set([...body.matchAll(/\[([^\]\n]+)\]/g)].map((m) => m[1].trim())), [body]);

  // Pressing a field puts it in its place in the text; pressing one already there takes its line away again
  const insert = (p) => {
    if (labelsIn.has(p.label)) {
      const own = lineFor(p);
      if (body.split("\n").includes(own)) {
        const lines = body.split("\n");
        lines.splice(lines.indexOf(own), 1);
        setBody(lines.join("\n"));
      } else toast.info?.(`"${p.label}" is already used inside your text. Edit it there.`);
      return;
    }
    setBody(addField(body, p, meta.placeholders));
  };

  const settings = () => ({
    name,
    description,
    fee: Number(fee),
    validityDays: expires ? Number(validity) : null,
    approvalFlow: flow,
    eligibility,
    disclosedFields: disclosed,
    requiresPurpose,
  });

  async function run(work, done) {
    setBusy(true);
    try {
      await work();
      toast.success(done);
    } catch (err) {
      toast.error(message(err, "It could not be saved."), "Not saved");
    } finally {
      setBusy(false);
    }
  }

  const create = () =>
    run(async () => {
      await createDocumentType({ ...settings(), template: { title: title || name, body: toKeys(body, meta.placeholders) } });
      navigate("/document-types");
    }, "Document created.");

  const saveSettings = () =>
    run(async () => {
      const saved = await updateDocumentType(type.id, settings());
      setType(saved);
    }, "Settings saved.");

  const saveWording = () =>
    run(async () => {
      await saveDocumentTemplate(type.templateKey, { title, body: toKeys(body, meta.placeholders), note });
      setNote("");
      setVersions(await getTemplateVersions(type.templateKey));
      setType((await getDocumentTypes()).find((x) => x.id === type.id));
    }, "Wording saved as a new version. Documents issued earlier keep their old wording.");

  const toggle = (list, setList, key) => setList(list.includes(key) ? list.filter((k) => k !== key) : [...list, key]);

  if (error)
    return (
      <div className="cp-page">
        <p className="error-message" role="alert">
          {error}
        </p>
      </div>
    );
  async function flipActive() {
    setBusy(true);
    try {
      await setDocumentTypeActive(type.id, !type.active);
      toast.success(type.active ? "Hidden from students." : "Students can ask for it again.");
      setType((await getDocumentTypes()).find((x) => x.id === type.id));
    } catch (err) {
      toast.error(message(err, "The change could not be saved."));
    } finally {
      setBusy(false);
    }
  }

  if (!meta || (!creating && !type)) return <p className="cp-note">Loading...</p>;

  return (
    <div className="cp-page dc-edit">
      <div className="page-heading">
        <div>
          <p className="eyebrow">ADMINISTRATOR · OFFICIAL DOCUMENTS</p>
          <h1>{creating ? "New document" : type.name}</h1>
          <p className="page-description">{creating ? "Describe the document, then write what it says." : "Change how this document is issued, or what it says."}</p>
        </div>
        {!creating && (
          <button type="button" className="button secondary" disabled={busy} onClick={flipActive}>
            {type.active ? "Hide from students" : "Show to students"}
          </button>
        )}
      </div>

      <div className="template-tabs" role="tablist">
        {[["settings", "1 · Settings"], ["wording", "2 · Wording of the document"]].map(([id, label]) => (
          <button key={id} type="button" role="tab" aria-selected={tab === id} className={tab === id ? "active" : ""} onClick={() => setTab(id)}>
            {label}
          </button>
        ))}
      </div>

      {tab === "settings" && (
        <div className="dc-sections">
          <section className="dc-section">
            <h3>About this document</h3>
            <label>
              <span>Name</span>
              <input value={name} onChange={(e) => setName(e.target.value)} maxLength={80} />
            </label>
            <label>
              <span>What students are told about it</span>
              <AutoText value={description} onChange={(e) => setDescription(e.target.value)} maxLength={400} />
            </label>
          </section>

          <section className="dc-section">
            <h3>Cost and validity</h3>
            <div className="cp-two">
              <label>
                <span>Fee in EGP (0 means free)</span>
                <input type="number" min="0" max="10000" step="0.01" value={fee} onChange={(e) => setFee(e.target.value)} />
              </label>
              <label>
                <span>Valid for</span>
                <span className="dc-inline">
                  <input type="number" min="1" max="3650" value={validity} onChange={(e) => setValidity(e.target.value)} disabled={!expires} />
                  <em>days</em>
                </span>
              </label>
            </div>
            <label className="dc-check">
              <input type="checkbox" checked={!expires} onChange={(e) => setExpires(!e.target.checked)} />
              <span>This document never expires</span>
            </label>
          </section>

          <section className="dc-section">
            <h3>Who issues it?</h3>
            <div className="dc-radios" role="radiogroup" aria-label="Who issues it">
              {ISSUERS.map((i) => (
                <label key={i.id} className={`dc-radio${issuer === i.id ? " on" : ""}`} title={i.text}>
                  <input type="radio" name="issuer" checked={issuer === i.id} onChange={() => setIssuer(i.id)} />
                  <strong>{i.title}</strong>
                </label>
              ))}
            </div>
            <p className="dc-help">{ISSUERS.find((i) => i.id === issuer).text}</p>
          </section>

          <section className="dc-section">
            <h3>Who is allowed to ask for it?</h3>
            <p className="dc-help">Checked before any payment. A student who does not qualify is told why and is not charged. Hover a rule to read what it checks.</p>
            <div className="dc-list">
              {meta.eligibilityRules.map((r) => (
                <label key={r.key} className="dc-check" title={r.description}>
                  <input type="checkbox" checked={eligibility.includes(r.key)} onChange={() => toggle(eligibility, setEligibility, r.key)} />
                  <span>{r.label}</span>
                </label>
              ))}
            </div>
          </section>

          <section className="dc-section">
            <h3>What a QR scan shows</h3>
            <p className="dc-help">Anyone who scans the code sees whether the document is genuine and valid, its type, and who issued it. They also see what you tick below, and never grades or other private records.</p>
            <div className="dc-list dc-row">
              {meta.disclosureFields.map((f) => (
                <label key={f.key} className="dc-check">
                  <input type="checkbox" checked={disclosed.includes(f.key)} onChange={() => toggle(disclosed, setDisclosed, f.key)} />
                  <span>{f.label}</span>
                </label>
              ))}
            </div>
          </section>

          <section className="dc-section">
            <h3>How students will see it</h3>
            <label className="dc-check">
              <input type="checkbox" checked={requiresPurpose} onChange={(e) => setRequiresPurpose(e.target.checked)} />
              <span>Ask the student what the document is for</span>
            </label>
            <ul className="dc-summary">
              <li><b>Cost:</b> {Number(fee) === 0 ? "free" : `${fee} EGP`}</li>
              <li><b>Valid:</b> {expires ? `${validity} days` : "never expires"}</li>
              <li><b>Issued by:</b> {ISSUERS.find((i) => i.id === issuer).title.toLowerCase()}</li>
              <li><b>Requirements:</b> {eligibility.length} to check before payment</li>
              <li><b>QR scan shows:</b> {disclosed.length ? disclosed.map((d) => meta.disclosureFields.find((f) => f.key === d)?.label.toLowerCase()).join(", ") : "only whether it is valid"}</li>
            </ul>
          </section>
        </div>
      )}

      {tab === "wording" && (
        <div className="dc-wording">
          <div className="dc-editor">
            <label>
              <span>Title at the top of the document</span>
              <input value={title} onChange={(e) => setTitle(e.target.value)} maxLength={120} placeholder={name || "Document title"} />
            </label>

            <div>
              <strong className="dc-label">Write the text</strong>
              <p className="dc-help">Type normally. A blank line starts a new paragraph. To put the student's own data in, press one of the buttons below; it adds a field in square brackets that the system replaces when the document is issued.</p>
              <textarea ref={area} value={body} onChange={(e) => setBody(e.target.value)} rows={8} maxLength={4000} aria-label="Text of the document" />
            </div>

            <div>
              <button type="button" className={`dc-addbtn${fieldsOpen ? " open" : ""}`} aria-expanded={fieldsOpen} onClick={() => setFieldsOpen(!fieldsOpen)}>
                <Plus size={15} aria-hidden="true" /> Add the student's data <ChevronDown size={15} className="dc-caret" aria-hidden="true" />
              </button>
              {fieldsOpen && (
                <div className="dc-picker">
                  <p className="dc-help">Pick a category, then press a field. It goes in its proper place in the document and the system fills it in for each student.</p>
                  <div className="dc-cats" role="tablist" aria-label="Field categories">
                    {FIELD_GROUPS.map((g, i) => {
                      const added = g.keys.filter((k) => labelsIn.has(meta.placeholders.find((x) => x.key === k)?.label)).length;
                      return (
                        <button key={g.title} type="button" role="tab" aria-selected={category === i} className={`dc-cat${category === i ? " on" : ""}`} onClick={() => setCategory(i)}>
                          {g.title}
                          {added > 0 && <span>{added}</span>}
                        </button>
                      );
                    })}
                  </div>
                  <div className="dc-fields">
                    {FIELD_GROUPS[category].keys.map((key) => {
                      const p = meta.placeholders.find((x) => x.key === key);
                      if (!p) return null;
                      const reason = blockedReason(p);
                      const used = labelsIn.has(p.label);
                      return (
                        <button key={key} type="button" className={`dc-field${reason ? " locked" : ""}${used ? " used" : ""}`} disabled={Boolean(reason)} onClick={() => insert(p)}>
                          <strong>{used && <Check size={13} aria-hidden="true" />} {p.label}</strong>
                          <small>{reason ? <><Lock size={11} aria-hidden="true" /> {reason}</> : used ? "In the document. Press to remove its line." : `e.g. ${p.sample}`}</small>
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}
            </div>

            {!creating && (
              <label>
                <span>What did you change? (optional)</span>
                <input value={note} onChange={(e) => setNote(e.target.value)} maxLength={200} />
              </label>
            )}
          </div>

          <div className="dc-side">
            <strong className="dc-label">How it will look</strong>
            <Paper title={title || name} body={body} placeholders={meta.placeholders} />
            <p className="dc-help">The highlighted words are sample data.</p>
            {!creating && versions.length > 0 && (
              <>
                <strong className="dc-label">Earlier versions</strong>
                <ul className="dc-versions">
                  {versions.map((v) => (
                    <li key={v.version}>
                      <b>Version {v.version}</b>
                      {v.active ? " (current)" : ""} · {v.createdBy} · {formatDate(v.createdAt)}
                      {v.note ? ` · ${v.note}` : ""}
                    </li>
                  ))}
                </ul>
              </>
            )}
          </div>
        </div>
      )}

      <div className="dc-savebar">
        <Link to="/document-types" className="button secondary">
          Cancel
        </Link>
        {creating ? (
          <button type="button" className="button primary" disabled={busy} onClick={create}>
            {busy ? "Saving..." : "Create document"}
          </button>
        ) : tab === "settings" ? (
          <button type="button" className="button primary" disabled={busy} onClick={saveSettings}>
            {busy ? "Saving..." : "Save settings"}
          </button>
        ) : (
          <button type="button" className="button primary" disabled={busy} onClick={saveWording}>
            {busy ? "Saving..." : "Save wording as a new version"}
          </button>
        )}
      </div>
    </div>
  );
}

export default DocumentTypeEditor;
