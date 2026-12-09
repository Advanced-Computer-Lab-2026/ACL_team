import { useCallback, useEffect, useMemo, useState } from "react";
import { Link, useParams } from "react-router-dom";

import ScenarioEditor from "../components/ScenarioEditor.jsx";
import ScenarioComparison from "../components/ScenarioComparison.jsx";
import useScenarioPreview from "../hooks/useScenarioPreview.js";
import {
  getAdvisorAcademicImprovementRequest,
  publishAcademicImprovementPlan,
  simulateAdvisorScenarios,
  saveAcademicImprovementPlan,
} from "../services/academicImprovementService.js";
import { useToast } from "../components/feedbackContext.js";
import "../styles/academic-improvement.css";

const CATEGORIES = ["Tutoring", "Advising meeting", "Course load", "Study skills", "Other"];
const formatDate = (value) => value ? new Date(value).toISOString().slice(0, 10) : "";
const defaultReviewDate = () => {
  const date = new Date();
  date.setDate(date.getDate() + 30);
  return formatDate(date);
};

function message(error, fallback) {
  return error?.response?.data?.error?.message || error?.response?.data?.message || fallback;
}

function emptyScenarios(data) {
  const available = new Map(data.academicSnapshot.courseOptions.map((course) => [course.code, course]));
  const studentCourses = data.request.strugglingCourses.filter((course) => available.has(course.code));
  const courses = studentCourses.slice(0, 3).map((course) => ({ code: course.code, targetGrade: "C" }));
  return [
    { name: "Conservative", termLabel: "Next term", courses: courses.map((course) => ({ ...course, targetGrade: "C" })) },
    { name: "Ambitious", termLabel: "Next term", courses: courses.map((course) => ({ ...course, targetGrade: "B" })) },
  ];
}

function initialEditor(data) {
  const saved = data.plan?.draft ?? data.plan?.published?.content;
  return saved
    ? {
        scenarios: saved.scenarios.map((scenario) => ({
          name: scenario.name,
          termLabel: scenario.termLabel,
          courses: scenario.courses.map((course) => ({ code: course.code, targetGrade: course.targetGrade })),
        })),
        selectedScenarioName: saved.selectedScenarioName,
        attentionCourses: saved.attentionCourses ?? [],
        supportActions: saved.supportActions.map((action) => ({
          description: action.description,
          category: action.category ?? "Other",
          dueDate: formatDate(action.dueDate),
        })),
        reviewDate: formatDate(saved.reviewDate),
      }
    : {
        scenarios: emptyScenarios(data),
        selectedScenarioName: "Ambitious",
        attentionCourses: data.request.strugglingCourses.map((c) => c.code).filter((code) => data.academicSnapshot.courseOptions.some((o) => o.code === code)),
        supportActions: [{ description: "Meet with your advisor to review progress.", category: "Advising meeting", dueDate: defaultReviewDate() }],
        reviewDate: defaultReviewDate(),
      };
}

const TABS = [
  ["overview", "1 · Overview"],
  ["scenarios", "2 · Scenarios"],
  ["plan", "3 · Plan & publish"],
];

const pct = (part, total) => (total ? Math.round((part / total) * 100) : 0);

function Bar({ value, tone = "blue" }) {
  return <span className="ai-bar"><i className={`ai-bar-fill ${tone}`} style={{ width: `${Math.min(100, Math.max(0, value))}%` }} /></span>;
}

function Kpi({ label, value, hint, children }) {
  return (
    <div className="ai-kpi">
      <span>{label}</span>
      <strong>{value}</strong>
      {children}
      {hint && <small>{hint}</small>}
    </div>
  );
}

export default function AcademicImprovementAdvisorDetail() {
  const { requestId } = useParams();
  const toast = useToast();
  const [data, setData] = useState(null);
  const [editor, setEditor] = useState(null);
  const [changeReason, setChangeReason] = useState("");
  const [tab, setTab] = useState("overview");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const load = useCallback(async () => {
    try {
      const result = await getAdvisorAcademicImprovementRequest(requestId);
      setData(result);
      setEditor(initialEditor(result));
      setError("");
    } catch (err) {
      setError(message(err, "The request could not be loaded."));
    }
  }, [requestId]);

  useEffect(() => { load(); }, [load]);

  const courseOptions = data?.academicSnapshot.courseOptions ?? [];
  const hasDraft = Boolean(data?.plan?.draft);
  const hasPlan = Boolean(data?.plan);
  const preview = useScenarioPreview(
    useCallback((body) => simulateAdvisorScenarios(requestId, body), [requestId]),
    editor?.scenarios ?? [],
    Boolean(editor)
  );
  const canPublish = hasDraft && data.plan?.published?.content.version !== data.plan.draft.version;

  const stats = useMemo(() => {
    if (!data) return null;
    const snap = data.academicSnapshot;
    const remaining = snap.remainingCreditHours.minimum ?? snap.remainingCreditHours.requiredCourses;
    const total = snap.completedHours + remaining;
    const graded = snap.attempts.filter((a) => a.grade);
    const families = ["A", "B", "C", "D", "F"].map((letter) => ({
      letter,
      count: graded.filter((a) => a.grade.startsWith(letter)).length,
    }));
    return {
      remaining,
      progress: pct(snap.completedHours, total),
      total,
      families,
      graded: graded.length,
      breakdown: [
        ["Completed", snap.completedCourses.length, "green"],
        ["In progress", snap.currentCourses.length, "blue"],
        ["Remaining", snap.remainingCourses.length, "muted"],
        ["Failed", snap.failedCourses.length, "red"],
      ],
    };
  }, [data]);

  async function saveDraft() {
    if (hasPlan && changeReason.trim().length < 5) {
      setTab("plan");
      setError("Explain the plan update (at least 5 characters) before saving a revision.");
      return;
    }
    setBusy(true);
    setError("");
    try {
      const result = await saveAcademicImprovementPlan(requestId, {
        ...editor,
        changeReason,
        supportActions: editor.supportActions.map((action) => ({
          description: action.description,
          category: action.category,
          dueDate: action.dueDate || null,
        })),
      });
      setData(result);
      setEditor(initialEditor(result));
      setChangeReason("");
      toast.success("Draft saved.");
    } catch (err) {
      setError(message(err, "The plan draft could not be saved."));
    } finally {
      setBusy(false);
    }
  }

  async function publish() {
    setBusy(true);
    setError("");
    try {
      setData(await publishAcademicImprovementPlan(requestId));
      toast.success("Improvement plan published to the student.");
    } catch (err) {
      setError(message(err, "The plan could not be published."));
    } finally {
      setBusy(false);
    }
  }

  if (!data && !error) return <div className="ai-page"><p className="ai-muted">Loading request...</p></div>;
  if (!data) return <div className="ai-page"><p className="error-message" role="alert">{error}</p></div>;

  const request = data.request;
  const snap = data.academicSnapshot;
  const versions = data.plan?.versions ?? [];
  const setAction = (index, patch) => setEditor((c) => ({ ...c, supportActions: c.supportActions.map((a, i) => (i === index ? { ...a, ...patch } : a)) }));
  const planState = data.plan?.published
    ? data.plan.studentReview?.status === "Change requested" ? "Changes requested" : `Published v${data.plan.published.content.version}`
    : hasDraft ? "Draft saved" : request.status;

  return (
    <div className="ai-page">
      <header className="page-heading">
        <div>
          <p className="eyebrow">ADVISOR · ACADEMIC IMPROVEMENT</p>
          <h1>{request.student.fullName}</h1>
          <p className="page-description">{request.student.studentId || request.student.email} · <span className="ai-status">{planState}</span></p>
        </div>
        <div className="ai-button-row">
          <Link className="button secondary" to={`/students/${encodeURIComponent(request.student.studentId)}?tab=transcript`}>View transcript</Link>
          <Link className="button secondary" to="/academic-improvement/inbox">← Requests</Link>
        </div>
      </header>

      <section className="ai-kpis" aria-label="Academic summary">
        <Kpi label="Current CGPA" value={snap.student.currentCgpa ?? "—"} hint="Lower is better" />
        <Kpi label="Target CGPA" value={request.targetCgpa.toFixed(2)} hint={snap.student.currentCgpa != null ? `${(snap.student.currentCgpa - request.targetCgpa).toFixed(2)} to improve` : null} />
        <Kpi label="Credit progress" value={`${snap.completedHours} / ${stats.total}`} hint={`${stats.progress}% complete`}><Bar value={stats.progress} tone="green" /></Kpi>
        <Kpi label="Attempts" value={snap.attempts.length} hint={`${snap.failedCourses.length} failed · ${snap.repeatedCourses.length} repeated`} />
        <Kpi label="CGPA trend" value={data.overview.gpaTrend.replaceAll("_", " ")} hint="From semester GPAs" />
      </section>

      {error && <p className="error-message" role="alert">{error}</p>}

      <nav className="sd-tabs" role="tablist" aria-label="Request steps">
        {TABS.map(([id, label]) => (
          <button key={id} type="button" role="tab" aria-selected={tab === id} className={`sd-tab${tab === id ? " on" : ""}`} onClick={() => setTab(id)}>{label}</button>
        ))}
      </nav>

      {tab === "overview" && (
        <>
          <section className="ai-panel">
            <div className="ai-panel-heading"><div><h2>Student request</h2><p>Submitted {new Date(request.submittedAt).toLocaleDateString()}</p></div></div>
            <p className="ai-request-concern">{request.concerns}</p>
            <div className="ai-chip-row">{request.strugglingCourses.map((c) => <span className="ai-chip" key={c.code}>{c.name}</span>)}</div>
            {data.plan?.studentReview?.status === "Change requested" && (
              <p className="ai-warning">The student requested changes: {data.plan.studentReview.note}</p>
            )}
          </section>

          <div className="ai-dash-grid">
            <section className="ai-panel">
              <h2>Course status</h2>
              <ul className="ai-bars">
                {stats.breakdown.map(([label, count, tone]) => (
                  <li key={label}><span>{label}</span><Bar value={pct(count, stats.breakdown.reduce((n, b) => n + b[1], 0))} tone={tone} /><b>{count}</b></li>
                ))}
              </ul>
            </section>
            <section className="ai-panel">
              <h2>Grade distribution</h2>
              <ul className="ai-bars">
                {stats.families.map(({ letter, count }) => (
                  <li key={letter}><span>{letter} grades</span><Bar value={pct(count, stats.graded)} tone={letter === "F" ? "red" : letter === "A" ? "green" : "blue"} /><b>{pct(count, stats.graded)}%</b></li>
                ))}
              </ul>
            </section>
          </div>

          <div className="ai-dash-grid">
            <section className="ai-panel">
              <h2>Semester GPA</h2>
              <p className="ai-muted">{data.overview.interpretation}</p>
              <ul className="ai-bars">
                {data.overview.semesterGpas.map((term) => (
                  <li key={`${term.academicYear}-${term.season}`}><span>{term.season} {term.academicYear}</span><Bar value={((5 - term.gpa) / 4.3) * 100} tone={term.gpa <= (snap.student.currentCgpa ?? 5) ? "green" : "red"} /><b>{term.gpa.toFixed(2)}</b></li>
                ))}
                {!data.overview.semesterGpas.length && <li className="ai-muted">No graded semester history.</li>}
              </ul>
              <small className="ai-muted">Longer bar = better (lower) GPA.</small>
            </section>
            <section className="ai-panel">
              <h2>Course history indicators</h2>
              <p className="ai-muted">Past outcomes for the requested courses. Context for your review, not a difficulty label.</p>
              <div className="ai-table-wrap">
                <table className="ai-table">
                  <thead><tr><th>Course</th><th>Sample</th><th>Fail</th><th>Repeat</th></tr></thead>
                  <tbody>
                    {data.workloadIndicators.slice(0, 8).map((i) => (
                      <tr key={i.code} title={i.sampleNote}>
                        <td><strong>{i.code}</strong><span>{i.period ? `${i.period.from}–${i.period.to}` : "No data"}</span></td>
                        <td>{i.sampleSize}</td>
                        <td>{i.sufficientSample && i.failureRate !== null ? `${Math.round(i.failureRate * 100)}%` : "—"}</td>
                        <td>{i.sufficientSample && i.repeatRate !== null ? `${Math.round(i.repeatRate * 100)}%` : "—"}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </section>
          </div>
          <div className="ai-nav-row"><button type="button" className="button primary" onClick={() => setTab("scenarios")}>Build scenarios →</button></div>
        </>
      )}

      {tab === "scenarios" && (
        <section className="ai-panel ai-form">
          <div className="ai-panel-heading">
            <div><h2>What-if scenarios</h2><p>Set target grades per course. Projections update as you edit; tick “Recommended” on the one to put in the plan.</p></div>
          </div>
          <ScenarioEditor
            scenarios={editor.scenarios}
            courseOptions={courseOptions}
            gradePoints={data.gradePoints}
            selectedName={editor.selectedScenarioName}
            onSelect={(name) => setEditor((c) => ({ ...c, selectedScenarioName: name }))}
            onChange={(scenarios, renamed) => setEditor((c) => ({
              ...c,
              scenarios,
              selectedScenarioName: renamed ?? (scenarios.some((x) => x.name === c.selectedScenarioName) ? c.selectedScenarioName : scenarios[0]?.name),
            }))}
          />
          <ScenarioComparison
            baseline={preview.result?.baseline ?? (hasDraft ? { cgpa: data.plan.draft.baselineCgpa } : null)}
            target={request.targetCgpa}
            scenarios={preview.result?.scenarios ?? data.plan?.draft?.scenarios ?? []}
            selectedName={editor.selectedScenarioName}
            loading={preview.loading}
            error={preview.error}
          />
          <div className="ai-nav-row">
            <button type="button" className="button secondary" onClick={() => setTab("overview")}>← Overview</button>
            <button type="button" className="button primary" onClick={() => setTab("plan")}>Plan & publish →</button>
          </div>
        </section>
      )}

      {tab === "plan" && (
        <section className="ai-panel ai-form">
          <div className="ai-panel-heading">
            <div><h2>Improvement plan</h2><p>Recommended scenario: <strong>{editor.selectedScenarioName}</strong>. Save a draft, then publish it to the student.</p></div>
          </div>
          <fieldset className="ai-fieldset">
            <legend>Courses needing attention</legend>
            <div className="ai-course-options">
              {courseOptions.map((course) => (
                <label className="ai-course-option" key={course.code}>
                  <input type="checkbox" checked={editor.attentionCourses.includes(course.code)} onChange={() => setEditor((c) => ({ ...c, attentionCourses: c.attentionCourses.includes(course.code) ? c.attentionCourses.filter((x) => x !== course.code) : [...c.attentionCourses, course.code] }))} />
                  <span><strong>{course.code}</strong>{course.name}</span>
                </label>
              ))}
            </div>
          </fieldset>
          <fieldset className="ai-fieldset">
            <legend>Support actions</legend>
            {editor.supportActions.map((action, index) => (
              <div className="ai-action-row" key={index}>
                <label className="ai-field"><span>Action</span><input value={action.description} maxLength={300} onChange={(e) => setAction(index, { description: e.target.value })} /></label>
                <label className="ai-field"><span>Category</span><select value={action.category} onChange={(e) => setAction(index, { category: e.target.value })}>{CATEGORIES.map((c) => <option key={c}>{c}</option>)}</select></label>
                <label className="ai-field"><span>Due</span><input type="date" value={action.dueDate} onChange={(e) => setAction(index, { dueDate: e.target.value })} /></label>
                {editor.supportActions.length > 1 && <button type="button" className="button quiet" aria-label="Remove action" onClick={() => setEditor((c) => ({ ...c, supportActions: c.supportActions.filter((_, i) => i !== index) }))}>✕</button>}
              </div>
            ))}
            <button type="button" className="button secondary" disabled={editor.supportActions.length >= 10} onClick={() => setEditor((c) => ({ ...c, supportActions: [...c.supportActions, { description: "", category: "Tutoring", dueDate: "" }] }))}>+ Add action</button>
          </fieldset>
          <div className="ai-dash-grid">
            <label className="ai-field"><span>Plan review date</span><input type="date" value={editor.reviewDate} onChange={(e) => setEditor((c) => ({ ...c, reviewDate: e.target.value }))} required /></label>
            <label className="ai-field"><span>Reason for change {hasPlan ? "(required)" : "(optional)"}</span><input value={changeReason} maxLength={1000} onChange={(e) => setChangeReason(e.target.value)} placeholder={hasPlan ? "Why are you revising the plan?" : "Initial draft"} /></label>
          </div>
          {versions.length > 0 && (
            <details className="ai-attempt-details">
              <summary>Version history ({versions.length})</summary>
              <ul className="ai-repeated-list">
                {versions.map((v) => <li key={v.version}>v{v.version} · {v.changeReason} · {new Date(v.savedAt).toLocaleString()}</li>)}
              </ul>
            </details>
          )}
        </section>
      )}

      {tab !== "overview" && (
        <footer className="ai-actionbar">
          <span>{hasDraft ? `Draft v${data.plan.draft.version}${data.plan.published ? ` · published v${data.plan.published.content.version}` : " · not published"}` : "No draft saved yet"}</span>
          <div className="ai-button-row">
            <button type="button" className="button secondary" disabled={busy} onClick={saveDraft}>{busy ? "Saving..." : "Save draft"}</button>
            <button type="button" className="button primary" disabled={busy || !canPublish} onClick={publish}>{data.plan?.published ? "Publish update" : "Publish to student"}</button>
          </div>
        </footer>
      )}
    </div>
  );
}
