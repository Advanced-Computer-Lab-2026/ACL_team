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

  const ready = condition && needs.length && details.trim().length >= 10 && (kind === "planned" || (file && start && end)) && !busy && !reading;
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
        <form onSubmit={submit} className="dc-sections dc-form-page">
          <section className="dc-section">
            <h3>When do you need it?</h3>
            <div className="dc-chips" role="radiogroup" aria-label="Kind of request">
              {[["planned", "Planned, for the whole term"], ["emergency", "Emergency, for some dates"]].map(([id, label]) => (
                <button key={id} type="button" role="radio" aria-checked={kind === id} className={`dc-chip${kind === id ? " on" : ""}`} onClick={() => { setKind(id); setFile(null); setRead(null); }}>{label}</button>
              ))}
            </div>
            <p className="dc-help">{kind === "planned" ? "Only possible before the swap deadline. Your classes can then be placed with this in mind." : "Possible any time in the term. Upload your medical excuse and the dates are read from it. You will attend with another group of the same instructor for those dates only."}</p>
            {kind === "emergency" && (
              <label>
                <span>Medical excuse (PDF, JPG or PNG, up to 3 MB)</span>
                <input type="file" accept="application/pdf,image/jpeg,image/png" onChange={(e) => pickFile(e.target.files?.[0] ?? null)} />
              </label>
            )}
            {reading && <AgentNote agent={{ name: "Salma", role: "Medical Excuse Reader", color: "#2a7f9e" }}>Reading your excuse...</AgentNote>}
            {read && (
              <AgentNote agent={read.agent} tone={read.found ? "ok" : "warn"}>
                {read.unavailable ? read.message : read.found ? (
                  <>I found <b>{shortDate(read.startDate)}</b> to <b>{shortDate(read.endDate)}</b> ({read.confidence} confidence). {read.summary} Check the dates below. You can correct them, and your advisor will see if you do.</>
                ) : read.readable ? "I could not find the dates in this document. Please enter them yourself." : "This does not look like a readable medical excuse. Try a clearer file."}
              </AgentNote>
            )}
            {kind === "emergency" && (
              <div className="dc-two">
                <label><span>First day</span><input type="date" value={start} min={today()} onChange={(e) => setStart(e.target.value)} /></label>
                <label><span>Last day</span><input type="date" value={end} min={start || today()} onChange={(e) => setEnd(e.target.value)} /></label>
              </div>
            )}
          </section>

          <section className="dc-section">
            <h3>What is the reason?</h3>
            <div className="dc-chips" role="radiogroup" aria-label="Reason">
              {options.conditions.map((c) => (
                <button key={c} type="button" role="radio" aria-checked={condition === c} className={`dc-chip${condition === c ? " on" : ""}`} onClick={() => setCondition(c)}>{c}</button>
              ))}
            </div>
            <label>
              <span>Tell us a little more</span>
              <textarea rows={3} value={details} onChange={(e) => setDetails(e.target.value)} maxLength={1000} placeholder="For example: broken leg, using crutches until the end of March." />
            </label>
          </section>

          <section className="dc-section">
            <h3>What do you need?</h3>
            <div className="dc-chips" role="group" aria-label="Needs">
              {options.needs.map((n) => (
                <button key={n.key} type="button" aria-pressed={needs.includes(n.key)} className={`dc-chip${needs.includes(n.key) ? " on" : ""}`} onClick={() => toggle(n.key)}>{n.label}</button>
              ))}
            </div>
            {kind === "planned" && (
              <label>
                <span>Medical document (optional, PDF, JPG or PNG, up to 3 MB)</span>
                <input type="file" accept="application/pdf,image/jpeg,image/png" onChange={(e) => setFile(e.target.files?.[0] ?? null)} />
              </label>
            )}
          </section>

          <div className="dc-card-actions dc-span">
            <Link to="/accommodations" className="button secondary">Cancel</Link>
            <button type="submit" className="button primary" disabled={!ready}>{busy ? "Sending..." : "Send request"}</button>
          </div>
        </form>
      )}
    </div>
  );
}
