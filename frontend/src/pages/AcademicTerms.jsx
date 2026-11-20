import { useEffect, useRef, useState } from "react";
import { useConfirm } from "../components/feedbackContext.js";
import { getTerms, createTerm, updateTerm } from "../services/termsService";

const SEASONS = ["Winter", "Spring", "Summer"];

const emptyForm = {
  academicYear: "",
  season: "Winter",
  termStart: "",
  termEnd: "",
  teachingStart: "",
  teachingEnd: "",
  advisingDeadline: "",
  swapDeadline: "",
};

const DATE_FIELDS = [
  ["termStart", "Term Start"],
  ["termEnd", "Term End"],
  ["teachingStart", "Teaching Start"],
  ["teachingEnd", "Teaching End"],
  ["advisingDeadline", "Advising Deadline"],
  ["swapDeadline", "Swap Deadline"],
];

// Backend stores full ISO datetimes; <input type="date"> needs "YYYY-MM-DD".
// Term dates are calendar days in Cairo: a start is 00:00 Cairo (the evening before in UTC),
// so the day is read in Cairo time, not from the UTC text.
const CAIRO = "Africa/Cairo";

function toDateInputValue(isoString) {
  return isoString ? new Date(isoString).toLocaleDateString("en-CA", { timeZone: CAIRO }) : "";
}

function formatDate(isoString) {
  return isoString ? new Date(isoString).toLocaleDateString(undefined, { timeZone: CAIRO }) : "—";
}

function formatShortDate(isoString) {
  return isoString
    ? new Date(isoString).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: CAIRO })
    : "—";
}

export default function Terms() {
  const confirm = useConfirm();
  const formRef = useRef(null);

  const [terms, setTerms] = useState([]);
  const [form, setForm] = useState(emptyForm);
  const [editingId, setEditingId] = useState(null);
  // One job at a time, like the course catalogue: browse the terms or add/edit one
  const [view, setView] = useState("list");

  const [message, setMessage] = useState("");
  const [error, setError] = useState("");

  async function loadData() {
    try {
      setError("");
      const result = await getTerms();
      setTerms(result.terms);
    } catch (err) {
      setError(err.response?.data?.message || "Could not load terms.");
    }
  }

  useEffect(() => {
    loadData();
  }, []);

  function startEdit(term) {
    setView("form");
    setEditingId(term._id);
    setForm({
      academicYear: term.academicYear,
      season: term.season,
      termStart: toDateInputValue(term.termStart),
      termEnd: toDateInputValue(term.termEnd),
      teachingStart: toDateInputValue(term.teachingStart),
      teachingEnd: toDateInputValue(term.teachingEnd),
      advisingDeadline: toDateInputValue(term.advisingDeadline),
      swapDeadline: toDateInputValue(term.swapDeadline),
    });
    setMessage("");
    setError("");
    formRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
  }

  function cancelEdit() {
    setEditingId(null);
    setForm(emptyForm);
    setView("list");
  }

  async function handleSubmit(e) {
    e.preventDefault();

    if (editingId) {
      const confirmed = await confirm({
        title: "Update this term?",
        message: "Changing term dates also changes deadlines that students and staff see.",
        confirmLabel: "Update term",
      });

      if (!confirmed) {
        return;
      }
    }

    try {
      setError("");
      setMessage("");

      if (editingId) {
        // academicYear/season aren't editable — only the six dates go out.
        const payload = {
          termStart: form.termStart,
          termEnd: form.termEnd,
          teachingStart: form.teachingStart,
          teachingEnd: form.teachingEnd,
          advisingDeadline: form.advisingDeadline,
          swapDeadline: form.swapDeadline,
        };

        const result = await updateTerm(editingId, payload);
        setMessage(`${result.term.season} ${result.term.academicYear} was updated successfully.`);

        setTerms((prev) => prev.map((t) => (t._id === result.term._id ? result.term : t)));
      } else {
        const result = await createTerm(form);
        setMessage(`${result.term.season} ${result.term.academicYear} was created successfully.`);
        setTerms((prev) => [...prev, result.term]);
      }

      cancelEdit();
      await loadData();
    } catch (err) {
      setError(err.response?.data?.message || "Could not save term.");
    }
  }

  return (
    <div>
      <div className="page-heading">
        <div>
          <p className="eyebrow">GERMAN UNIVERSITY IN CAIRO</p>
          <h1>Academic Terms</h1>
          <p className="page-description">
            Create a term and set its registration and advising-season deadlines.
          </p>
        </div>
      </div>

      {message && <div className="assign-feedback success">{message}</div>}
      {error && <div className="assign-feedback error">{error}</div>}

      {terms.length > 0 && (() => {
        const now = Date.now();
        const sorted = [...terms].sort((a, b) => new Date(a.termStart) - new Date(b.termStart));
        const current =
          sorted.find((t) => new Date(t.termStart) <= now && now <= new Date(t.termEnd)) ??
          sorted.find((t) => new Date(t.termStart) > now) ??
          sorted[sorted.length - 1];
        const dates = [
          current.advisingDeadline && { label: "Advising deadline", date: current.advisingDeadline },
          current.swapDeadline && { label: "Group swap deadline", date: current.swapDeadline },
        ]
          .filter(Boolean)
          .sort((a, b) => new Date(a.date) - new Date(b.date));
        const next = dates.find((d) => new Date(d.date) > now) ?? dates[dates.length - 1];
        const daysLeft = Math.max(Math.ceil((new Date(current.termEnd) - now) / 86400000), 0);

        return (
          <div className="terms-summary">
            <div className="terms-tile">
              <small>Current term</small>
              <strong>{current.season} {current.academicYear}</strong>
              <span>
                {new Date(current.termStart) > now
                  ? `Starts ${formatDate(current.termStart)}`
                  : now > new Date(current.termEnd)
                    ? `Ended ${formatDate(current.termEnd)}`
                    : `${daysLeft} days left`}
              </span>
            </div>

            <div className="terms-tile">
              <small>{next ? next.label : "Deadlines"}</small>
              <strong>{next ? formatDate(next.date) : "—"}</strong>
              <span>{next && new Date(next.date) < now ? "Already passed" : "Next deadline"}</span>
            </div>

            <div className="terms-tile">
              <small>All terms</small>
              <strong>{terms.length}</strong>
              <span>academic term{terms.length === 1 ? "" : "s"} created</span>
            </div>
          </div>
        );
      })()}

      <div className="template-tabs" role="tablist">
        <button type="button" role="tab" aria-selected={view === "list"} className={view === "list" ? "active" : ""} onClick={() => setView("list")}>
          All terms <span>{terms.length}</span>
        </button>
        <button type="button" role="tab" aria-selected={view === "form"} className={view === "form" ? "active" : ""} onClick={() => setView("form")}>
          {editingId ? "Editing term" : "Add term"}
        </button>
      </div>

      <div className="terms-layout terms-layout-one">
        {view === "form" && (
        <section className="courses-panel" ref={formRef}>
          <div className="section-heading">
            <h2>{editingId ? "Edit Term" : "Add Term"}</h2>
            <p>
              {editingId
                ? "Academic year and season can't be changed once a term exists — only its dates."
                : "Academic year must be in the form YYYY/YYYY, e.g. 2026/2027."}
            </p>
          </div>

          <form onSubmit={handleSubmit} className="term-form">
            <div className="field">
              <label>Academic Year</label>
              <input
                value={form.academicYear}
                onChange={(e) => setForm({ ...form, academicYear: e.target.value })}
                placeholder="2026/2027"
                pattern="\d{4}/\d{4}"
                disabled={!!editingId}
                required
              />
            </div>

            <div className="field">
              <label>Season</label>
              <select
                value={form.season}
                onChange={(e) => setForm({ ...form, season: e.target.value })}
                disabled={!!editingId}
              >
                {SEASONS.map((s) => (
                  <option key={s} value={s}>{s}</option>
                ))}
              </select>
            </div>

            {DATE_FIELDS.map(([field, label]) => (
              <div key={field} className="field">
                <label>{label}</label>
                <input
                  type="date"
                  value={form[field]}
                  onChange={(e) => setForm({ ...form, [field]: e.target.value })}
                  required
                />
              </div>
            ))}

            <div className="term-form-actions">
              <button type="submit" className="button primary">
                {editingId ? "Update Term" : "Create Term"}
              </button>

              {editingId && (
                <button type="button" className="button secondary" onClick={cancelEdit}>
                  Cancel
                </button>
              )}
            </div>
          </form>
        </section>
        )}

        {view === "list" && (
        <section className="courses-panel">
          <div className="section-heading">
            <h2>All Terms</h2>
            <p>{terms.length} academic term{terms.length === 1 ? "" : "s"}</p>
          </div>

          {terms.length === 0 ? (
            <p className="courses-message">No terms found.</p>
          ) : (
            <div className="term-cards">
              {/* earliest first, so the calendar reads from the first term to the last */}
              {[...terms]
                .sort((x, y) => new Date(x.termStart) - new Date(y.termStart))
                .map((term) => {
                  const now = Date.now();
                  const phase =
                    now < new Date(term.termStart) ? "Upcoming" : now > new Date(term.termEnd) ? "Ended" : "In progress";

                  return (
                    <article key={term._id} className={`term-card phase-${phase.toLowerCase().replace(" ", "-")}`}>
                      <header>
                        <h3>{term.season} {term.academicYear}</h3>
                        <span className="term-phase">{phase}</span>
                        <button type="button" className="button secondary" onClick={() => startEdit(term)}>
                          Edit
                        </button>
                      </header>

                      <dl>
                        <div>
                          <dt>Term period</dt>
                          <dd>{formatShortDate(term.termStart)} – {formatShortDate(term.termEnd)}</dd>
                        </div>
                        <div>
                          <dt>Teaching period</dt>
                          <dd>{formatShortDate(term.teachingStart)} – {formatShortDate(term.teachingEnd)}</dd>
                        </div>
                        <div>
                          <dt>Advising deadline</dt>
                          <dd>{formatShortDate(term.advisingDeadline)}</dd>
                        </div>
                        <div>
                          <dt>Swap deadline</dt>
                          <dd>{formatShortDate(term.swapDeadline)}</dd>
                        </div>
                      </dl>
                    </article>
                  );
                })}
            </div>
          )}
        </section>
        )}
      </div>
    </div>
  );
}