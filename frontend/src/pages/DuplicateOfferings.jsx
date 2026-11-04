import { useEffect, useMemo, useState } from "react";
import { Link, useLocation, useNavigate } from "react-router-dom";
import {
  ArrowLeft,
  ArrowRight,
  Ban,
  Check,
  CircleAlert,
  Copy,
  Loader2,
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

    duplicateCourseOfferings(sourceId, targetId, { dryRun: true })
      .then((data) => !cancelled && setPreview(data))
      .catch((err) => !cancelled && setError(err.response?.data?.message || "The preview could not be loaded."))
      .finally(() => !cancelled && setPreviewing(false));

    return () => {
      cancelled = true;
    };
  }, [sourceId, targetId]);

  async function runCopy() {
    setRunning(true);
    setError("");

    try {
      const data = await duplicateCourseOfferings(sourceId, targetId);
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

        <Link to="/offerings" className="button secondary">
          <ArrowLeft size={16} /> Back to offerings
        </Link>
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
                </div>
              </header>

              <div className="dupx-table">
                <table>
                  <thead>
                    <tr>
                      <th>Course</th>
                      <th>Instructors</th>
                      <th>Groups</th>
                      <th>Result</th>
                    </tr>
                  </thead>
                  <tbody>
                    {preview.created.map((item) => (
                      <tr key={item.offeringId}>
                        <td>
                          <strong>{item.course}</strong>
                        </td>
                        <td>{item.instructors?.join(", ") || "—"}</td>
                        <td>{item.slots}</td>
                        <td>
                          <span className="dupx-chip ok">
                            <Check size={13} /> Will be copied
                          </span>
                        </td>
                      </tr>
                    ))}

                    {preview.skipped.map((item) => (
                      <tr key={item.course} className="is-skipped">
                        <td>
                          <strong>{item.course}</strong>
                        </td>
                        <td>—</td>
                        <td>—</td>
                        <td>
                          <span className="dupx-chip skip">
                            <Ban size={13} /> Skipped
                          </span>
                          <small>{item.reason}</small>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </section>
          )}

          {/* The bar only appears once there is something to confirm */}
          {preview && (
          <div className="dupx-actions">
            <button type="button" className="button secondary" onClick={() => navigate("/offerings")} disabled={running}>
              Cancel
            </button>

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
              <ul>
                {result.created.map((item) => (
                  <li key={item.offeringId}>
                    <strong>{item.course}</strong>
                    <span>
                      <Users size={13} /> {item.slots} groups
                    </span>
                  </li>
                ))}
                {result.created.length === 0 && <li className="dupx-empty">Nothing was copied.</li>}
              </ul>
            </section>

            {/* Problems only get a panel when there is one */}
            {result.skipped.length > 0 && (
              <section className="dupx-panel">
                <h2>Skipped ({result.skipped.length})</h2>
                <ul>
                  {result.skipped.map((item) => (
                    <li key={item.course}>
                      <strong>{item.course}</strong>
                      <span>{item.reason}</span>
                    </li>
                  ))}
                </ul>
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
