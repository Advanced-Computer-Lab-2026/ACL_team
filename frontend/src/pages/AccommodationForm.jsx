import { useEffect, useState } from "react";
import { Link, useNavigate } from "react-router-dom";

import { AgentNote, message, shortDate } from "../components/accommodationBits.jsx";
import { useToast } from "../components/feedbackContext.js";
import { getAccommodationOptions, readExcuse, submitAccommodation } from "../services/accommodationService.js";
import "../styles/course-projects.css";
import "../styles/documents.css";

/*
| Asking for special arrangements (accessibility feature, step 2).
| Planned: made before the swap deadline, covers the whole term. Emergency: any time, only for the dates of the excuse.
*/
const today = () => new Date().toISOString().slice(0, 10);

export default function AccommodationForm() {
  const navigate = useNavigate();
  const toast = useToast();
  const [options, setOptions] = useState(null);
  const [kind, setKind] = useState("planned");
  const [condition, setCondition] = useState("");
  const [needs, setNeeds] = useState([]);
  const [details, setDetails] = useState("");
  const [start, setStart] = useState(today());
  const [end, setEnd] = useState("");
  const [file, setFile] = useState(null);
  const [reading, setReading] = useState(false);
  const [read, setRead] = useState(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    getAccommodationOptions().then(setOptions).catch((err) => setError(message(err, "The form could not be loaded.")));
  }, []);

  const ready = condition && needs.length && details.trim().length >= 10 && file && (kind === "planned" || (start && end)) && !busy && !reading;
  const toggle = (key) => setNeeds((n) => (n.includes(key) ? n.filter((x) => x !== key) : [...n, key]));

  async function pickFile(chosen) {
    setFile(chosen);
    setRead(null);
    if (!chosen || kind !== "emergency") return;
    setReading(true);
    setError("");
    try {
      const result = await readExcuse(chosen);
      setRead(result);
      if (result.found) {
        setStart(result.startDate);
        setEnd(result.endDate);
      }
    } catch (err) {
      setError(message(err, "The excuse could not be read."));
    } finally {
      setReading(false);
    }
  }

  async function submit(event) {
    event.preventDefault();
    setBusy(true);
    setError("");
    const form = new FormData();
    form.append("kind", kind);
    form.append("condition", condition);
    needs.forEach((n) => form.append("needs", n));
    form.append("details", details.trim());
    if (kind === "emergency") {
      form.append("startDate", start);
      form.append("endDate", end);
    }
    if (file) form.append("evidence", file);
    try {
      const request = await submitAccommodation(form);
      toast.success("Request sent to your advisor.");
      navigate(`/accommodations/${request.id}`, { replace: true });
    } catch (err) {
      setError(message(err, "The request could not be sent."));
      setBusy(false);
    }
  }

  const Tile = ({ on, onClick, title, hint, role = "radio" }) => (
    <button type="button" role={role} aria-checked={role === "radio" ? on : undefined} aria-pressed={role === "checkbox" ? on : undefined} className={`af-tile${on ? " on" : ""}`} onClick={onClick}>
      <b>{title}</b>
      {hint && <small>{hint}</small>}
    </button>
  );
  const CONDITION_HINT = { "Mobility aid (wheelchair, crutches, walker)": "Wheelchair, crutches, walker", "Injury or surgery": "Recovering", "Chronic condition": "Long-term", "Other medical reason": "Anything else" };
  const CONDITION_TITLE = { "Mobility aid (wheelchair, crutches, walker)": "Mobility aid" };

  return (
    <div className="cp-page">
      <div className="page-heading">
        <div>
          <p className="eyebrow">STUDENT · SPECIAL ARRANGEMENTS</p>
          <h1>New request</h1>
          <p className="page-description">Your medical file is private. Only you, your advisor and the Coordinator can open it.</p>
        </div>
      </div>

      {error && <p className="error-message" role="alert">{error}</p>}
      {!options ? (!error && <p className="cp-note">Loading...</p>) : (
        <form onSubmit={submit} className="af-form">
          <header className="af-head">
            <b>Special arrangements request</b>
          </header>

          <div className="af-body">
          <fieldset className="af-block">
            <legend><i>1</i> Type of request</legend>
            <div className="af-grid two" role="radiogroup" aria-label="Kind of request">
              <Tile on={kind === "planned"} title="Planned" hint="Whole term, before the swap deadline" onClick={() => { setKind("planned"); setFile(null); setRead(null); }} />
              <Tile on={kind === "emergency"} title="Emergency" hint="Any time, for the dates of the excuse" onClick={() => { setKind("emergency"); setFile(null); setRead(null); }} />
            </div>
          </fieldset>

          <fieldset className="af-block">
            <legend><i>2</i> Medical excuse <em>required</em></legend>
            <div className="af-grid two">
              <label className="af-field">
                <span>File (PDF, JPG or PNG, up to 3 MB)</span>
                <input type="file" accept="application/pdf,image/jpeg,image/png" onChange={(e) => (kind === "emergency" ? pickFile(e.target.files?.[0] ?? null) : setFile(e.target.files?.[0] ?? null))} />
              </label>
              {kind === "emergency" ? (
                <div className="af-dates">
                  <label className="af-field"><span>First day</span><input type="date" value={start} min={today()} onChange={(e) => setStart(e.target.value)} /></label>
                  <label className="af-field"><span>Last day</span><input type="date" value={end} min={start || today()} onChange={(e) => setEnd(e.target.value)} /></label>
                </div>
              ) : (
                <div className="af-field"><span>Covers</span><p className="af-fixed">The whole teaching period</p></div>
              )}
            </div>
            {reading && <AgentNote agent={{ name: "Salma", role: "Medical Excuse Reader", color: "#2a7f9e" }}>Reading your excuse...</AgentNote>}
            {read && (
              <AgentNote agent={read.agent} tone={read.found ? "ok" : "warn"}>
                {read.unavailable ? read.message : read.found ? (
                  <>I found <b>{shortDate(read.startDate)}</b> to <b>{shortDate(read.endDate)}</b> ({read.confidence} confidence). {read.summary} Check the dates. If you change them, your advisor will see that.</>
                ) : read.readable ? "I could not find the dates in this document. Please enter them yourself." : "This does not look like a readable medical excuse. Try a clearer file."}
              </AgentNote>
            )}
          </fieldset>

          <fieldset className="af-block">
            <legend><i>3</i> Reason</legend>
            <div className="af-grid four" role="radiogroup" aria-label="Reason">
              {options.conditions.map((c) => <Tile key={c} on={condition === c} title={CONDITION_TITLE[c] ?? c} hint={CONDITION_HINT[c]} onClick={() => setCondition(c)} />)}
            </div>
          </fieldset>

          <fieldset className="af-block">
            <legend><i>4</i> Arrangements needed</legend>
            <div className="af-grid three" role="group" aria-label="Arrangements needed">
              {options.needs.map((n) => <Tile key={n.key} role="checkbox" on={needs.includes(n.key)} title={n.label} onClick={() => toggle(n.key)} />)}
            </div>
          </fieldset>
          <fieldset className="af-block af-wide">
            <legend><i>5</i> Details</legend>
            <label className="af-field">
              <span>Tell us a little more about your situation</span>
              <textarea rows={2} value={details} onChange={(e) => setDetails(e.target.value)} maxLength={1000} placeholder="For example: broken leg, using crutches until the end of March." />
              <small>{details.trim().length}/1000 · at least 10 characters</small>
            </label>
          </fieldset>
          </div>

          <footer className="af-foot">
            <Link to="/accommodations" className="button secondary">Cancel</Link>
            <button type="submit" className="button primary" disabled={!ready}>{busy ? "Sending..." : "Send request"}</button>
          </footer>
        </form>
      )}
    </div>
  );
}
