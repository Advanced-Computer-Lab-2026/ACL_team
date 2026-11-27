// Req 57 - Advising student submits or updates scheduling preferences
import { useEffect, useState } from "react";
import { getCurrentTerm, getMyPreferences, saveMyPreferences } from "../services/preferencesApi";
import {
  DAYS, TYPES, withDefaults, rankedTypes, valuesFor, formatDateTime, dayChoice, setDayChoice,
} from "../utils/preferenceUtils";
import { useToast } from "../components/feedbackContext.js";
import "../styles/preferences.css";

const DAY_OPTIONS = [
  ["", "No preference"], ["preferredDays", "Prefer"], ["avoidedDays", "Avoid"], ["desiredDaysOff", "Day off"],
];

export default function MySchedulingPreferences() {
  const toast = useToast();
  const [status, setStatus] = useState("loading");
  const [loadError, setLoadError] = useState("");
  const [termId, setTermId] = useState(null);
  const [prefs, setPrefs] = useState(withDefaults());
  const [meta, setMeta] = useState({ locked: false, deadline: null, updatedAt: null });
  const [range, setRange] = useState({ list: "preferredTimeRanges", start: "", end: "" });
  const [group, setGroup] = useState("");
  const [formError, setFormError] = useState("");
  const [saving, setSaving] = useState(false);
  const [feedback, setFeedback] = useState(null);

  useEffect(() => {
    (async () => {
      try {
        const term = await getCurrentTerm();
        const id = term._id;
        const data = await getMyPreferences(id);
        const deadline = data.deadline || term.advisingDeadline;
        setTermId(id);
        setPrefs(withDefaults(data.preferences));
        setMeta({ locked: data.locked || term.advisingDeadlinePassed, deadline, updatedAt: data.preferences?.updatedAt || null });
        setStatus("ready");
      } catch (err) { setLoadError(err.message); setStatus("error"); }
    })();
  }, []);

  const update = (patch) => { setPrefs({ ...prefs, ...patch }); setFeedback(null); };

  function addRange(e) {
    e.preventDefault();
    const { list, start, end } = range;
    if (!start || !end) return setFormError("Enter a start and end time.");
    if (start >= end) return setFormError("End time must be after start time.");
    if (prefs[list].some((r) => r.start === start && r.end === end)) return setFormError("You already added this range.");
    update({ [list]: [...prefs[list], { start, end }] });
    setRange({ ...range, start: "", end: "" });
    setFormError("");
  }

  function addGroup(e) {
    e.preventDefault();
    const n = Number(group);
    if (!Number.isInteger(n) || n < 1) return setFormError("Enter a group number of 1 or more.");
    if (prefs.preferredGroups.includes(n)) return setFormError(`Group ${n} is already in your list.`);
    update({ preferredGroups: [...prefs.preferredGroups, n] });
    setGroup("");
    setFormError("");
  }

  const order = rankedTypes(prefs);

  function move(i, step) {
    const next = [...order];
    const j = i + step;
    if (j < 0 || j >= next.length) return;
    [next[i], next[j]] = [next[j], next[i]];
    update({ priorityOrder: next });
  }

  async function save() {
    if (order.length === 0 && !prefs.note.trim()) {
      return setFeedback({ type: "error", text: "Add at least one preference or a note before saving." });
    }
    setSaving(true);
    try {
      const { _id, student, term, createdAt, updatedAt, __v, ...body } = prefs;
      const res = await saveMyPreferences(termId, { ...body, priorityOrder: order, note: prefs.note.trim() });
      setMeta((m) => ({ ...m, updatedAt: res.preferences?.updatedAt || new Date().toISOString() }));
      toast.success("Preferences saved. You can update them until the deadline.");
    } catch (err) {
      setFeedback({ type: "error", text: err.message });
    } finally { setSaving(false); }
  }

  if (status === "loading") return <p className="courses-message">Loading your preferences...</p>;
  if (status === "error") return <p className="courses-message courses-error">{loadError}</p>;

  const Chips = ({ type }) => (
    <ul className="pref-chips">
      {valuesFor(type, prefs).map((label, i) => (
        <li key={label}>
          {label}
          <button type="button" aria-label={`Remove ${label}`}
            onClick={() => update({ [type]: prefs[type].filter((_, n) => n !== i) })}>×</button>
        </li>
      ))}
    </ul>
  );

  return (
    <div>
      <div className="page-heading">
        <div>
          <p className="eyebrow">ADVISING</p>
          <h1>Scheduling preferences</h1>
          <p className="page-description">
            Tell your advisor how you'd like your schedule to look. Preferences are not guaranteed:
            required courses, capacity, clashes and credit-hour limits always come first.
          </p>
        </div>
        {meta.deadline && <span className="week-badge">Deadline: {formatDateTime(meta.deadline)}</span>}
      </div>

      {meta.locked ? (
        <div className="schedule-state locked">
          <div>
            <h2>The preference deadline has passed</h2>
            <p>You can no longer change your preferences. Your advisor will use what you last saved.</p>
          </div>
        </div>
      ) : (
        <div className="pref-layout">
          <div className="courses-panel">
            <h2>Days</h2>
            <div className="pref-days">
              {DAYS.map((day) => (
                <label key={day} className="pref-day">
                  <span>{day}</span>
                  <select value={dayChoice(prefs, day)} onChange={(e) => update(setDayChoice(prefs, day, e.target.value))}>
                    {DAY_OPTIONS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
                  </select>
                </label>
              ))}
            </div>

            <h2 className="pref-h2">Time ranges</h2>
            <form onSubmit={addRange} noValidate>
              <select aria-label="Range type" value={range.list} onChange={(e) => setRange({ ...range, list: e.target.value })}>
                <option value="preferredTimeRanges">Preferred</option>
                <option value="avoidedTimeRanges">Avoided</option>
              </select>
              <div className="pref-row">
                <div><label htmlFor="r-start">From</label><input id="r-start" type="time" value={range.start} onChange={(e) => setRange({ ...range, start: e.target.value })} /></div>
                <div><label htmlFor="r-end">To</label><input id="r-end" type="time" value={range.end} onChange={(e) => setRange({ ...range, end: e.target.value })} /></div>
              </div>
              <button type="submit" className="button secondary">Add time range</button>
            </form>
            {prefs.preferredTimeRanges.length > 0 && <><p className="pref-sub">Preferred</p><Chips type="preferredTimeRanges" /></>}
            {prefs.avoidedTimeRanges.length > 0 && <><p className="pref-sub">Avoided</p><Chips type="avoidedTimeRanges" /></>}

            <h2 className="pref-h2">Preferred groups</h2>
            <form onSubmit={addGroup} className="lookup-row" noValidate>
              <input type="number" min="1" aria-label="Group number" placeholder="Group number" value={group} onChange={(e) => setGroup(e.target.value)} />
              <button type="submit" className="button secondary">Add group</button>
            </form>
            <Chips type="preferredGroups" />

            {formError && <p className="field-error" role="alert">{formError}</p>}
          </div>

          <section className="courses-panel">
            <h2>Your priority order</h2>
            <p className="courses-message">Rank what matters most, highest first. Only types you've filled in appear here.</p>

            {order.length === 0 ? (
              <p className="pref-empty">Nothing added yet. Preferences are optional, but they help your advisor.</p>
            ) : (
              <ol className="pref-list">
                {order.map((type, i) => (
                  <li key={type}>
                    <span className="pref-rank">{i + 1}</span>
                    <span className="pref-text"><strong>{TYPES[type]}</strong><span>{valuesFor(type, prefs).join(", ")}</span></span>
                    <span className="pref-actions">
                      <button type="button" aria-label={`Move ${TYPES[type]} up`} disabled={i === 0} onClick={() => move(i, -1)}>↑</button>
                      <button type="button" aria-label={`Move ${TYPES[type]} down`} disabled={i === order.length - 1} onClick={() => move(i, 1)}>↓</button>
                    </span>
                  </li>
                ))}
              </ol>
            )}

            <label htmlFor="pref-note">Note for your advisor (optional)</label>
            <textarea id="pref-note" rows={3} maxLength={1000} value={prefs.note} onChange={(e) => update({ note: e.target.value })} />

            {feedback && <p className={`assign-feedback ${feedback.type}`} role="status">{feedback.text}</p>}

            <div className="pref-footer">
              <button type="button" className="button primary" onClick={save} disabled={saving}>
                {saving ? "Saving…" : meta.updatedAt ? "Update preferences" : "Submit preferences"}
              </button>
              {meta.updatedAt && <span className="pref-updated">Last saved {formatDateTime(meta.updatedAt)}</span>}
            </div>
          </section>
        </div>
      )}
    </div>
  );
}