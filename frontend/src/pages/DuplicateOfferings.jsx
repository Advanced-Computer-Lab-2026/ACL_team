import { useEffect, useMemo, useState } from "react";
import { Link, useLocation, useNavigate } from "react-router-dom";
import {
  ArrowLeft,
  ArrowRight,
  Ban,
  Check,
  ChevronDown,
  CircleAlert,
  Copy,
  Loader2,
  Search,
  Users,
  X,
} from "lucide-react";

import { useToast } from "../components/feedbackContext.js";
import { duplicateCourseOfferings } from "../services/courseOfferingService.js";
import { getTerms } from "../services/termsService.js";

const labelOf = (term) => `${term.season} ${term.academicYear}`;

const fmt = (value) =>
  new Date(value).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "Africa/Cairo" });

const STEPS = ["Choose terms", "Review", "Done"];

function TermCard({ role, title, hint, terms, value, onChange, disabled }) {
  const term = terms.find((t) => t._id === value);

  return (
    <section className={`dupx-card dupx-${role}`}>
      <span className="dupx-role">{title}</span>

      <select value={value} onChange={(e) => onChange(e.target.value)} disabled={disabled} aria-label={title}>
        <option value="">{hint}</option>
        {terms.map((t) => (
          <option key={t._id} value={t._id}>
            {labelOf(t)}
          </option>
        ))}
      </select>

      {term ? (
        <dl>
          <div>
            <dt>Term period</dt>
            <dd>
              {fmt(term.termStart)} – {fmt(term.termEnd)}
            </dd>
          </div>
          <div>
            <dt>Teaching</dt>
            <dd>
              {fmt(term.teachingStart)} – {fmt(term.teachingEnd)}
            </dd>
          </div>
        </dl>
      ) : (
        <p className="dupx-empty">{terms.length ? "Nothing selected yet." : "No term is available."}</p>
      )}
    </section>
  );
}

function Stepper({ step }) {
  return (
    <ol className="dupx-steps" aria-label="Progress">
      {STEPS.map((label, index) => (
        <li key={label} className={index < step ? "done" : index === step ? "now" : ""}>
          <span>{index < step ? <Check size={14} /> : index + 1}</span>
          {label}
        </li>
      ))}
    </ol>
  );
}

// "CSEN 901" -> "CSEN": offerings are grouped by their subject so a long list is a few short rows
const subjectOf = (course) => String(course || "").trim().split(/\s+/)[0] || "Other";

// The copied (or to be copied) offerings, one collapsed row per subject, with a search for a long list
function OfferingGroups({ items }) {
  const [query, setQuery] = useState("");
  const text = query.trim().toLowerCase();

  const groups = useMemo(() => {
    const shown = text
      ? items.filter((item) => `${item.course} ${(item.instructors || []).join(" ")}`.toLowerCase().includes(text))
      : items;
    const bySubject = new Map();

    for (const item of shown) {
      const key = subjectOf(item.course);
      bySubject.set(key, [...(bySubject.get(key) || []), item]);
    }

    return [...bySubject.entries()].sort(([a], [b]) => a.localeCompare(b));
  }, [items, text]);

  if (items.length === 0) return <p className="dupx-empty">Nothing to copy.</p>;

  return (
    <div className="dupx-listing">
      {items.length > 8 && (
        <label className="dupx-search">
          <Search size={16} aria-hidden="true" />
          <input
            type="search"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder="Search a course or instructor"
            aria-label="Search the offerings"
          />
        </label>
      )}

      <div className="dupx-groups">
        {groups.map(([subject, rows]) => {
          const groupCount = rows.reduce((sum, row) => sum + (row.slots || 0), 0);
          const clashes = rows.reduce((sum, row) => sum + (row.clashes || 0), 0);

          return (
            <details key={subject} className="dupx-group" open={Boolean(text)}>
              <summary>
                <strong>{subject}</strong>
                <span>
                  {rows.length} course{rows.length === 1 ? "" : "s"} · {groupCount} group{groupCount === 1 ? "" : "s"}
                </span>
                {clashes > 0 && <em className="dupx-chip skip">{clashes} clash{clashes === 1 ? "" : "es"}</em>}
                <ChevronDown size={18} aria-hidden="true" />
              </summary>

              <ul>
                {rows.map((item) => (
                  <li key={item.offeringId}>
                    <strong>{item.course}</strong>
                    <span>{item.instructors?.length ? item.instructors.join(", ") : "No instructor yet"}</span>
                    <small>
                      {item.slots} group{item.slots === 1 ? "" : "s"}
                      {item.clashes > 0 && <em className="dupx-clash">{item.clashes} clash{item.clashes === 1 ? "" : "es"}</em>}
                    </small>
                  </li>
                ))}
              </ul>
            </details>
          );
        })}

        {groups.length === 0 && <p className="dupx-empty">No offering matches "{query}".</p>}
      </div>
    </div>
  );
}

const SKIP_TITLES = {
  already: "Already in the target term",
  clash: "Would clash with the target term",
  season: "Not taught in this season",
};

const skipKind = (reason) =>
  /already has an offering/i.test(reason) ? "already" : /would clash/i.test(reason) ? "clash" : "season";

// The skipped courses, grouped by why they were left out instead of one line each
function SkippedGroups({ items }) {
  const byKind = {};

  for (const item of items) {
    const kind = skipKind(item.reason);
    byKind[kind] = [...(byKind[kind] || []), item];
  }

  return (
    <div className="dupx-groups">
      {Object.entries(byKind).map(([kind, rows]) => (
        <details key={kind} className="dupx-group">
          <summary>
            <strong>{SKIP_TITLES[kind]}</strong>
            <span>
              {rows.length} course{rows.length === 1 ? "" : "s"}
            </span>
            <ChevronDown size={18} aria-hidden="true" />
          </summary>

          {kind === "clash" ? (
            <ul>
              {rows.map((item) => (
                <li key={item.course} className="dupx-reason">
                  <strong>{item.course}</strong>
                  <span>{item.reason}</span>
                </li>
              ))}
            </ul>
          ) : (
            <div className="dupx-pills">
              {rows.map((item) => (
                <span key={item.course} className="dupx-pill">
                  {item.course}
                </span>
              ))}
            </div>
          )}
        </details>
      ))}
    </div>
  );
}

// Req 24: copy an earlier term's offerings into a term that has not started yet.
// A preview shows what will be copied or skipped before anything is written.
function DuplicateOfferings() {
  const navigate = useNavigate();
  const location = useLocation();
  const toast = useToast();

  const [terms, setTerms] = useState([]);
  const [loadingTerms, setLoadingTerms] = useState(true);
  const [targetId, setTargetId] = useState(location.state?.termId ?? "");
  const [sourceId, setSourceId] = useState("");
  const [preview, setPreview] = useState(null);
  // On by default: a course that would clash with the target term is left out, with the reason
  const [avoidClashes, setAvoidClashes] = useState(true);
  const [previewing, setPreviewing] = useState(false);
  const [running, setRunning] = useState(false);
  const [error, setError] = useState("");
  const [result, setResult] = useState(null);

  useEffect(() => {
    getTerms()
      .then((data) => setTerms(Array.isArray(data) ? data : data?.terms || []))
      .catch(() => setError("The academic terms could not be loaded."))
      .finally(() => setLoadingTerms(false));
  }, []);

  const now = Date.now();
  const startOf = (term) => new Date(term.termStart).getTime();
  const source = terms.find((t) => t._id === sourceId);

  // Either box can be chosen first: each one only offers terms that fit the other
  const upcoming = useMemo(
    () => terms.filter((t) => startOf(t) > now).sort((a, b) => startOf(a) - startOf(b)),
    [terms, now]
  );
  const targets = useMemo(
    () => (source ? upcoming.filter((t) => startOf(t) > startOf(source)) : upcoming),
    [upcoming, source]
  );
  const target = terms.find((t) => t._id === targetId);
  const sources = useMemo(() => {
    const latestTarget = target ? startOf(target) : upcoming.length ? startOf(upcoming[upcoming.length - 1]) : -Infinity;

    return terms.filter((t) => startOf(t) < latestTarget).sort((a, b) => startOf(b) - startOf(a));
  }, [terms, target, upcoming]);

  // The target chosen on the offerings page is only kept if it can still be copied into
  useEffect(() => {
    if (!loadingTerms && targetId && !targets.some((t) => t._id === targetId)) setTargetId("");
  }, [loadingTerms, targets, targetId]);

  // Show what would happen as soon as both terms are chosen
  useEffect(() => {
    setPreview(null);
    setError("");

    if (!sourceId || !targetId) return undefined;

    let cancelled = false;
    setPreviewing(true);

    duplicateCourseOfferings(sourceId, targetId, { dryRun: true, onConflict: avoidClashes ? "skip" : "flag" })
      .then((data) => !cancelled && setPreview(data))
      .catch((err) => !cancelled && setError(err.response?.data?.message || "The preview could not be loaded."))
      .finally(() => !cancelled && setPreviewing(false));

    return () => {
      cancelled = true;
    };
  }, [sourceId, targetId, avoidClashes]);

  async function runCopy() {
    setRunning(true);
    setError("");

    try {
      const data = await duplicateCourseOfferings(sourceId, targetId, { onConflict: avoidClashes ? "skip" : "flag" });
      setResult(data);
      toast.success(data.message, "Offerings copied");
    } catch (err) {
      const message = err.response?.data?.message || "The offerings could not be copied.";
      setError(message);
      toast.error(message, "Could not copy");
    } finally {
      setRunning(false);
    }
  }

  const step = result ? 2 : preview ? 1 : 0;
  // Everything the earlier term had is already in the target (or cannot be copied): there is nothing to confirm
  const nothingToCopy = Boolean(preview) && preview.created.length === 0 && preview.skipped.length > 0;
  const allAlready = nothingToCopy && preview.skipped.every((item) => skipKind(item.reason) === "already");

  return (
    <div className="dupx-page">
      <div className="page-heading">
        <div>
          <p className="eyebrow">Course offerings</p>
          <h1>Copy offerings to a new term</h1>
          <p className="page-description">
            Start an upcoming term from an earlier one.
          </p>
        </div>

      </div>

      <Stepper step={step} />

      {error && (
        <div className="error-card" role="alert">
          <CircleAlert size={20} />
          <div>
            <strong>Something needs your attention</strong>
            <span>{error}</span>
          </div>
        </div>
      )}

      {!result && (
        <>
          <div className="dupx-layout">
          <div className="dupx-side">
          <div className="dupx-pick">
            <TermCard
              role="from"
              title="Copy from"
              hint={sources.length ? "Select an earlier term" : "No earlier term"}
              terms={sources}
              value={sourceId}
              onChange={(id) => {
                setSourceId(id);
                const picked = terms.find((t) => t._id === id);

                if (picked && target && startOf(target) <= startOf(picked)) setTargetId("");
              }}
            />

            <span className="dupx-arrow" aria-hidden="true">
              <ArrowRight size={26} />
            </span>

            <TermCard
              role="to"
              title="Copy into"
              hint={loadingTerms ? "Loading terms..." : targets.length ? "Select an upcoming term" : "No upcoming term"}
              terms={targets}
              value={targetId}
              onChange={(id) => {
                setTargetId(id);
                const picked = terms.find((t) => t._id === id);

                if (picked && source && startOf(picked) <= startOf(source)) setSourceId("");
              }}
            />
          </div>

          {!targets.length && !loadingTerms && (
            <p className="dupx-hint">
              Create an upcoming term first in <Link to="/terms">Academic Terms</Link>. Offerings can only be copied
              into a term that has not started.
            </p>
          )}

          </div>

          <div className="dupx-main">
          {/* Rules are not listed up front: skips and refusals explain themselves when they happen */}
          {!preview && !previewing && (
            <section className="dupx-placeholder dupx-placeholder-calm">
              <span className="dupx-placeholder-icon">
                <Copy size={26} />
              </span>
              <h2>Pick two terms to get started</h2>
              <p>You will see what will be copied before anything changes.</p>
            </section>
          )}

          {previewing && (
            <p className="dupx-loading">
              <Loader2 size={18} className="spin" /> Checking what can be copied...
            </p>
          )}

          {preview && (
            <section className="dupx-review">
              {nothingToCopy ? (
                <>
                  <header>
                    <h2>Review</h2>
                  </header>

                  <div className="dupx-nothing">
                    <div>
                      <h3>Nothing to copy</h3>
                      <p>
                        {allAlready
                          ? `All ${preview.skipped.length} offerings of ${preview.source?.label ?? "the earlier term"} are already in ${preview.target.label}.`
                          : `None of the offerings of ${preview.source?.label ?? "the earlier term"} can be copied into ${preview.target.label}.`}
                      </p>
                    </div>
                  </div>

                  <h3 className="dupx-subhead">{allAlready ? "The courses" : "Why they were left out"}</h3>
                  <SkippedGroups items={preview.skipped} />
                </>
              ) : (
                <>
                  <header>
                    <h2>Review</h2>

                    <div className="dupx-tiles">
                      <div className="tone-green">
                        <strong>{preview.created.length}</strong>
                        <span>will be copied</span>
                      </div>
                      {preview.skipped.length > 0 && (
                        <div className="tone-orange">
                          <strong>{preview.skipped.length}</strong>
                          <span>will be skipped</span>
                        </div>
                      )}
                      {preview.conflictCount > 0 && (
                        <div className="tone-orange">
                          <strong>{preview.conflictCount}</strong>
                          <span>clashes to review</span>
                        </div>
                      )}
                    </div>
                  </header>

                  <label className="dupx-option">
                    <input type="checkbox" checked={avoidClashes} onChange={(event) => setAvoidClashes(event.target.checked)} disabled={running} />
                    <span>
                      <strong>Skip courses that would clash</strong>
                      <small>
                        A course whose room, instructor or students overlap an offering already in {preview.target.label} is left out, and the reason
                        is shown. Untick it to copy everything and review the clashes afterwards.
                      </small>
                    </span>
                  </label>

                  <h3 className="dupx-subhead">Will be copied ({preview.created.length})</h3>
                  <OfferingGroups items={preview.created} />

                  {preview.skipped.length > 0 && (
                    <>
                      <h3 className="dupx-subhead">Will be skipped ({preview.skipped.length})</h3>
                      <SkippedGroups items={preview.skipped} />
                    </>
                  )}
                </>
              )}
            </section>
          )}

          {/* The bar only appears once there is something to confirm */}
          {preview && (
          <div className="dupx-actions">
            <button type="button" className="button secondary" onClick={() => navigate("/offerings")} disabled={running}>
              {nothingToCopy ? "Back to course offerings" : "Cancel"}
            </button>

            {!nothingToCopy && (
            <button
              type="button"
              className="button primary"
              onClick={runCopy}
              disabled={running || !preview || preview.created.length === 0}
            >
              <Copy size={16} />
              {running
                ? "Copying..."
                : preview?.created.length
                  ? `Copy ${preview.created.length} offering${preview.created.length === 1 ? "" : "s"} into ${preview.target.label}`
                  : "Nothing to copy"}
            </button>
            )}
          </div>
          )}
          </div>
          </div>
        </>
      )}

      {result && (
        <>
          <section className="dupx-done">
            <span className="dupx-done-icon">
              <Check size={30} />
            </span>

            <div>
              <h2>Offerings copied</h2>
              <p>{result.message}</p>
            </div>

            <div className="dupx-tiles">
              <div className="tone-green">
                <strong>{result.created.length}</strong>
                <span>copied</span>
              </div>
              {result.skipped.length > 0 && (
                <div className="tone-orange">
                  <strong>{result.skipped.length}</strong>
                  <span>skipped</span>
                </div>
              )}
              {result.conflictCount > 0 && (
                <div className="tone-red">
                  <strong>{result.conflictCount}</strong>
                  <span>clashes</span>
                </div>
              )}
            </div>
          </section>

          <div className="dupx-columns">
            <section className="dupx-panel">
              <h2>Copied ({result.created.length})</h2>
              <OfferingGroups items={result.created} />
            </section>

            {/* Problems only get a panel when there is one */}
            {result.skipped.length > 0 && (
              <section className="dupx-panel">
                <h2>Skipped ({result.skipped.length})</h2>
                <SkippedGroups items={result.skipped} />
              </section>
            )}

            {result.conflictCount > 0 && (
              <section className="dupx-panel dupx-clashes">
                <h2>
                  <CircleAlert size={18} /> Clashes to review ({result.conflictCount})
                </h2>
                <ul>
                  {result.conflicts.map((c, index) => (
                    <li key={index}>
                      <strong>
                        {c.a.course} / {c.b.course}
                      </strong>
                      <span>
                        {c.kind}: {c.detail} · {c.a.day} {c.a.startTime}
                      </span>
                    </li>
                  ))}
                </ul>
              </section>
            )}
          </div>

          <p className="dupx-hint">
            Review the copies and publish them before scheduling uses them.
          </p>

          <div className="dupx-actions">
            <button
              type="button"
              className="button secondary"
              onClick={() => {
                setResult(null);
                setSourceId("");
                setPreview(null);
              }}
            >
              <X size={16} /> Copy another term
            </button>

            <button
              type="button"
              className="button primary"
              onClick={() => navigate("/offerings", { state: { termId: result.target.id } })}
            >
              Review in Course Offerings <ArrowRight size={16} />
            </button>
          </div>
        </>
      )}
    </div>
  );
}

export default DuplicateOfferings;
