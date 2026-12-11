import { useCallback, useEffect, useState } from "react";
import { Link, useParams } from "react-router-dom";
import { Check, Plus, Rocket } from "lucide-react";

import PlanBuilder, { buildScenarios } from "../components/PlanBuilder.jsx";
import { useToast } from "../components/feedbackContext.js";
import {
  getAdvisorAcademicImprovementRequest,
  publishAcademicImprovementPlan,
  saveAcademicImprovementPlan,
  simulateAdvisorScenarios,
} from "../services/academicImprovementService.js";
import "../styles/academic-improvement.css";

const day = (value) => (value ? new Date(value).toISOString().slice(0, 10) : "");
const inDays = (n) => day(new Date(Date.now() + n * 86400000));
const message = (error, fallback) => error?.response?.data?.error?.message || error?.response?.data?.message || fallback;
const fmt = (n) => Number(n).toFixed(2);

function initial(data) {
  const saved = data.plan?.draft ?? data.plan?.published?.content;
  if (saved) {
    const chosen = saved.scenarios.find((x) => x.name === saved.selectedScenarioName) ?? saved.scenarios[0];
    return {
      plan: chosen.courses.map((c) => ({ code: c.code, targetGrade: c.targetGrade })),
      steps: saved.supportActions.map((a) => ({ description: a.description, category: a.category ?? "Other", dueDate: day(a.dueDate) })),
      reviewDate: day(saved.reviewDate),
      target: saved.targetCgpa,
      note: saved.advisorNote ?? "",
    };
  }
  // The advisor builds the plan: it starts empty
  return { plan: [], steps: [], reviewDate: inDays(30), target: data.request.targetCgpa, note: "" };
}

/*
| Advisor: one short page in three steps. 1) the request, 2) build the plan yourself: pick courses (each shows its weight) and
| a grade for each, with a live prediction against the student's target, 3) support steps and publish.
*/
export default function AcademicImprovementAdvisorDetail() {
  const { requestId } = useParams();
  const toast = useToast();
  const [data, setData] = useState(null);
  const [edit, setEdit] = useState(null);
  const [reason, setReason] = useState("");
  const [custom, setCustom] = useState("");
  const [otherTarget, setOtherTarget] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const load = useCallback(async () => {
    try {
      const result = await getAdvisorAcademicImprovementRequest(requestId);
      setData(result);
      setEdit(initial(result));
      setOtherTarget(false);
      setError("");
    } catch (err) {
      setError(message(err, "The request could not be loaded."));
    }
  }, [requestId]);
  useEffect(() => { load(); }, [load]);

  if (!data && !error) return <div className="ai-page"><p className="ai-muted">Loading...</p></div>;
  if (!data) return <div className="ai-page"><p className="error-message" role="alert">{error}</p></div>;

  const { request, planning, plan } = data;
  const snap = data.academicSnapshot;
  const overview = data.overview;
  const cumulative = request.mode === "cumulative";
  const hasPlan = Boolean(plan);
  const state = plan?.published ? (plan.studentReview?.status === "Change requested" ? "Changes requested" : `Published v${plan.published.content.version}`) : plan?.draft ? "Draft" : "New request";
  const hasCourses = planning?.courses.length > 0;
  const tooHigh = planning && planning.bounds.minTarget > request.targetCgpa + 1e-9;
  const changed = edit && Math.abs(edit.target - request.targetCgpa) > 1e-9;
  const hardest = planning?.levers[0];
  const tutorText = hardest ? `Book a peer tutor for ${hardest.code}` : null;
  const checkText = "Meet the advisor once a month to review progress";
  const has = (text) => edit.steps.some((s) => s.description === text);
  const toggle = (description, category) => setEdit((e) => ({ ...e, steps: has(description) ? e.steps.filter((s) => s.description !== description) : [...e.steps, { description, category, dueDate: e.reviewDate }] }));
  const addCustom = () => {
    const text = custom.trim();
    if (!text || has(text)) return;
    setEdit((e) => ({ ...e, steps: [...e.steps, { description: text, category: "Other", dueDate: e.reviewDate }] }));
    setCustom("");
  };

  async function publish() {
    if (hasPlan && reason.trim().length < 5) { setError("Say why the plan changes (at least 5 characters)."); return; }
    if (changed && edit.note.trim().length < 5) { setError("Add a short note explaining why you suggest a different target."); return; }
    if (!edit.plan.length) { setError("Add at least one course to the plan."); return; }
    if (!edit.steps.length) { setError("Add at least one step for the student."); return; }
    setBusy(true);
    setError("");
    try {
      await saveAcademicImprovementPlan(requestId, {
        scenarios: buildScenarios(edit.plan, planning, cumulative ? "Next courses" : "This term"),
        selectedScenarioName: "Plan A",
        attentionCourses: planning.courses.filter((c) => c.failedBefore).map((c) => c.code),
        supportActions: edit.steps.map((s) => ({ description: s.description, category: s.category, dueDate: s.dueDate || null })),
        reviewDate: edit.reviewDate,
        targetCgpa: edit.target,
        advisorNote: edit.note,
        changeReason: reason,
      });
      await publishAcademicImprovementPlan(requestId);
      setReason("");
      toast.success("Plan published. The student can see it now.");
      await load();
    } catch (err) {
      setError(message(err, "The plan could not be published."));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="ai-page sim-page">
      <header className="page-heading">
        <div>
          <p className="eyebrow">ADVISOR · ACADEMIC IMPROVEMENT</p>
          <h1>{request.student.fullName}</h1>
          <p className="page-description">{request.student.studentId || request.student.email} · <span className="ai-status">{cumulative ? "Cumulative CGPA" : "This semester"}</span> <span className="ai-status">{state}</span></p>
        </div>
        <div className="ai-button-row">
          <Link className="button secondary" to={`/students/${encodeURIComponent(request.student.studentId)}?tab=transcript`}>Transcript</Link>
          <Link className="button secondary" to="/academic-improvement/inbox">Requests</Link>
        </div>
      </header>

      {error && <p className="error-message" role="alert">{error}</p>}

      <section className="ai-panel sim-card">
        <h2><span className="sim-num">1</span>The request</h2>
        <ul className="sim-facts">
          <li><small>CGPA now</small><b>{snap.student.currentCgpa ?? "—"}</b></li>
          <li><small>Student's target</small><b>{fmt(request.targetCgpa)}</b></li>
          <li><small>Best realistic</small><b>{planning ? fmt(planning.bounds.minTarget) : "—"}</b></li>
        </ul>
        {request.strugglingCourses?.length > 0 && (
          <div className="sim-field">
            <span className="sim-label">{cumulative ? "Next courses proposed for the student" : "Courses the student needs help with"}</span>
            <ul className="ai-chip-row ai-request-courses">
              {request.strugglingCourses.map((c) => {
                const retake = planning?.courses.find((p) => p.code === c.code)?.failedBefore;
                return (
                  <li key={c.code} className="ai-chip">
                    {c.code}{c.name && c.name !== c.code ? ` · ${c.name}` : ""}{retake ? " · retake" : ""}
                  </li>
                );
              })}
            </ul>
          </div>
        )}
        <p className="ai-request-concern">“{request.concerns}”</p>
        {plan?.studentReview?.status === "Change requested" && <p className="ai-warning">The student asked for changes: {plan.studentReview.note}</p>}
      </section>

      {!planning ? (
        <p className="ai-warning">This student needs an official CGPA and graded credits on record before a plan can be built.</p>
      ) : !hasCourses ? (
        <p className="ai-warning">No courses to plan yet: nothing in progress and no failed course to retake.</p>
      ) : (
        <>
          <section className="ai-panel sim-card">
            <div className="sim-head">
              <h2><span className="sim-num">2</span>Build the plan</h2>
              <p>
                {cumulative ? "Choose the next courses for the student." : "Choose this term's courses and retakes."} Each course shows its weight: credit hours, project, and how far it can move the CGPA. Add courses, then pick the grade the student should aim for in each.
              </p>
            </div>
            {tooHigh && <p className="ai-warning">The target of {fmt(request.targetCgpa)} is better than this record supports (lower is better). The best realistic is about {fmt(planning.bounds.minTarget)}.</p>}
            <PlanBuilder planning={planning} baseline={data.baseline} target={edit.target} plan={edit.plan} onPlan={(next) => setEdit((e) => ({ ...e, plan: next }))} simulate={(body) => simulateAdvisorScenarios(requestId, body)} termLabel={cumulative ? "Next courses" : "This term"} />
            {!otherTarget && !tooHigh && !changed ? (
              <button type="button" className="sim-link" onClick={() => setOtherTarget(true)}>Suggest a different target</button>
            ) : (
              <div className="sim-two">
                <label className="sim-field"><span className="sim-label">Plan target CGPA</span><input type="number" step="0.01" min="0.7" max={data.baseline?.cgpa ?? 5} value={edit.target} onChange={(e) => setEdit((x) => ({ ...x, target: Number(e.target.value) }))} /></label>
                {tooHigh && edit.target !== planning.bounds.minTarget && (
                  <div className="sim-field"><span className="sim-label">Counter-offer</span><button type="button" className="button secondary" onClick={() => setEdit((x) => ({ ...x, target: planning.bounds.minTarget }))}>Suggest {fmt(planning.bounds.minTarget)} instead</button></div>
                )}
              </div>
            )}
          </section>

          <section className="ai-panel sim-card">
            <h2><span className="sim-num">3</span>Support and publish</h2>
            <div className="sim-chips">
              {tutorText && <button type="button" className={has(tutorText) ? "on" : ""} aria-pressed={has(tutorText)} onClick={() => toggle(tutorText, "Tutoring")}>{has(tutorText) ? <Check size={14} aria-hidden="true" /> : <Plus size={14} aria-hidden="true" />} Peer tutoring for {hardest.code}</button>}
              <button type="button" className={has(checkText) ? "on" : ""} aria-pressed={has(checkText)} onClick={() => toggle(checkText, "Advising meeting")}>{has(checkText) ? <Check size={14} aria-hidden="true" /> : <Plus size={14} aria-hidden="true" />} Monthly check-in</button>
              {edit.steps.filter((s) => s.description !== tutorText && s.description !== checkText).map((s) => (
                <button key={s.description} type="button" className="on" aria-pressed="true" onClick={() => toggle(s.description, s.category)}><Check size={14} aria-hidden="true" /> {s.description}</button>
              ))}
            </div>
            <div className="sim-inline">
              <input value={custom} maxLength={120} onChange={(e) => setCustom(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); addCustom(); } }} placeholder="Add your own step" aria-label="Add your own step" />
              <button type="button" className="button secondary" disabled={!custom.trim()} onClick={addCustom}>Add</button>
            </div>
            <div className="sim-meta">
              <label className="sim-field"><span className="sim-label">Note to the student {changed ? "(required: why a different target)" : "(optional)"}</span><input value={edit.note} maxLength={1000} onChange={(e) => setEdit((x) => ({ ...x, note: e.target.value }))} placeholder="For example: 3.40 is too high this term, so let us aim for 3.55." /></label>
              <label className="sim-field"><span className="sim-label">Review date</span><input type="date" value={edit.reviewDate} min={inDays(1)} onChange={(e) => setEdit((x) => ({ ...x, reviewDate: e.target.value }))} /></label>
              {hasPlan && <label className="sim-field sim-meta-wide"><span className="sim-label">Why does the plan change?</span><input value={reason} maxLength={1000} onChange={(e) => setReason(e.target.value)} placeholder="Required for an update" /></label>}
            </div>
            <div className="sim-actions">
              <button type="button" className="button primary" disabled={busy} onClick={publish}><Rocket size={15} aria-hidden="true" /> {busy ? "Publishing..." : plan?.published ? "Publish update" : "Publish plan"}</button>
            </div>
          </section>
        </>
      )}

      <details className="ai-panel sim-fold">
        <summary>Student history <small>semester GPAs and past results</small></summary>
        <div className="ai-dash-grid">
          <div>
            <h3>Semester GPA</h3>
            <ul className="ai-bars">
              {overview.semesterGpas.map((t) => (
                <li key={`${t.academicYear}-${t.season}`}><span>{t.season} {t.academicYear}</span><span className="ai-bar"><i className="ai-bar-fill blue" style={{ width: `${Math.min(100, Math.max(0, ((5 - t.gpa) / 4.3) * 100))}%` }} /></span><b>{t.gpa.toFixed(2)}</b></li>
              ))}
              {!overview.semesterGpas.length && <li className="ai-muted">No graded semester history.</li>}
            </ul>
            <small className="ai-muted">A longer bar is a better (lower) GPA. {overview.interpretation}</small>
          </div>
        </div>
      </details>

      {(plan?.versions?.length ?? 0) > 0 && (
        <details className="ai-panel sim-fold">
          <summary>Version history ({plan.versions.length})</summary>
          <ul className="sim-list">
            {plan.versions.map((v) => <li key={v.version}><span>v{v.version} · {v.changeReason}</span><span>{new Date(v.savedAt).toLocaleDateString()}</span></li>)}
          </ul>
        </details>
      )}
    </div>
  );
}
