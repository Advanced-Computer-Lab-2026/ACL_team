import { useCallback, useEffect, useState } from "react";
import { Link, useParams } from "react-router-dom";
import { Check, Plus, Rocket } from "lucide-react";

import ScenarioLab from "../components/ScenarioLab.jsx";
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
    return {
      scenarios: saved.scenarios.map((s) => ({ name: s.name, termLabel: s.termLabel, courses: s.courses.map((c) => ({ code: c.code, targetGrade: c.targetGrade })) })),
      selected: saved.selectedScenarioName,
      steps: saved.supportActions.map((a) => ({ description: a.description, category: a.category ?? "Other", dueDate: day(a.dueDate) })),
      reviewDate: day(saved.reviewDate),
      target: saved.targetCgpa,
      note: saved.advisorNote ?? "",
    };
  }
  return { scenarios: data.planning?.scenarios ?? [], selected: "Target plan", steps: [], reviewDate: inDays(30), target: data.request.targetCgpa, note: "" };
}

/*
| Advisor: one working screen. The simulator starts from realistic, evidence-based scenarios (credit weight, failed courses
| first, never above what the student's record supports); the advisor adjusts, picks one, adds steps and publishes.
*/
export default function AcademicImprovementAdvisorDetail() {
  const { requestId } = useParams();
  const toast = useToast();
  const [data, setData] = useState(null);
  const [edit, setEdit] = useState(null);
  const [reason, setReason] = useState("");
  const [custom, setCustom] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const load = useCallback(async () => {
    try {
      const result = await getAdvisorAcademicImprovementRequest(requestId);
      setData(result);
      setEdit(initial(result));
      setError("");
    } catch (err) {
      setError(message(err, "The request could not be loaded."));
    }
  }, [requestId]);
  useEffect(() => { load(); }, [load]);

  if (!data && !error) return <div className="ai-page"><p className="ai-muted">Loading...</p></div>;
  if (!data) return <div className="ai-page"><p className="error-message" role="alert">{error}</p></div>;

  const { request, planning, overview, plan } = data;
  const snap = data.academicSnapshot;
  const hasPlan = Boolean(plan);
  const published = plan?.published?.content.version;
  const state = plan?.published ? (plan.studentReview?.status === "Change requested" ? "Changes requested" : `Published v${published}`) : plan?.draft ? "Draft" : "New request";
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
    if (hasPlan && reason.trim().length < 5) { setError("Say why the plan changes (at least 5 characters), so the earlier version still makes sense."); return; }
    if (Math.abs(edit.target - request.targetCgpa) > 1e-9 && edit.note.trim().length < 5) { setError("Add a short note explaining why you suggest a different target."); return; }
    if (!edit.steps.length) { setError("Add at least one step for the student."); return; }
    setBusy(true);
    setError("");
    try {
      await saveAcademicImprovementPlan(requestId, {
        scenarios: edit.scenarios,
        selectedScenarioName: edit.selected,
        attentionCourses: planning.courses.filter((c) => c.failedBefore).map((c) => c.code),
        supportActions: edit.steps.map((s) => ({ description: s.description, category: s.category, dueDate: s.dueDate || null })),
        reviewDate: edit.reviewDate,
        targetCgpa: edit.target,
        advisorNote: edit.note,
        changeReason: reason,
      });
      setData(await publishAcademicImprovementPlan(requestId));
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
          <p className="page-description">{request.student.studentId || request.student.email} · <span className="ai-status">{request.mode === "cumulative" ? "Accumulative CGPA: next courses" : "This semester"}</span> <span className="ai-status">{state}</span></p>
        </div>
        <div className="ai-button-row">
          <Link className="button secondary" to={`/students/${encodeURIComponent(request.student.studentId)}?tab=transcript`}>Transcript</Link>
          <Link className="button secondary" to="/academic-improvement/inbox">Requests</Link>
        </div>
      </header>

      {error && <p className="error-message" role="alert">{error}</p>}

      <ul className="sim-stats">
        <li><small>CGPA now</small><b>{snap.student.currentCgpa ?? "—"}</b><span>{overview.gpaTrend === "improving" ? "improving" : overview.gpaTrend === "declining" ? "declining" : "steady"} trend</span></li>
        <li><small>Student's target</small><b>{fmt(request.targetCgpa)}</b><span>{request.strugglingCourses.map((c) => c.code).join(", ")}</span></li>
        <li><small>Best realistic this term</small><b>{planning ? fmt(planning.bounds.minTarget) : "—"}</b><span>from the student's own record</span></li>
      </ul>

      <section className="ai-panel sim-card">
        <h2>Their words</h2>
        <p className="ai-request-concern">{request.concerns}</p>
        {plan?.studentReview?.status === "Change requested" && <p className="ai-warning">The student asked for changes: {plan.studentReview.note}</p>}
      </section>

      {!planning ? (
        <p className="ai-warning">This student needs an official CGPA and graded credits on record before scenarios can be built.</p>
      ) : planning.courses.length === 0 ? (
        <p className="ai-warning">No courses ahead to plan yet: nothing in progress and no failed course to retake.</p>
      ) : (
        <section className="ai-panel sim-card">
          <div className="sim-head">
            <div>
              <h2>Plan for the student's target</h2>
              <p>{request.mode === "cumulative" ? "These are the next courses the student chose." : "These are this term's courses and retakes."} The "Target plan" starts from the grades the student usually gets and lifts the heaviest, failed courses first, until the target is met. Only realistic grades are offered.</p>
            </div>
          </div>

          {planning.levers.length > 0 && (
            <ul className="sim-levers" aria-label="Biggest levers">
              {planning.levers.map((l, i) => (
                <li key={l.code}><span className="sim-rank">{i + 1}</span><div><b>{l.code}</b><small>{l.why} · {l.creditHours} credits</small></div><em>up to −{l.gain.toFixed(2)}</em></li>
              ))}
            </ul>
          )}

          <ScenarioLab
            planning={planning}
            baseline={data.baseline}
            target={edit.target}
            scenarios={edit.scenarios}
            onChange={(scenarios) => setEdit((e) => ({ ...e, scenarios }))}
            selectedName={edit.selected}
            onSelect={(name) => setEdit((e) => ({ ...e, selected: name }))}
            simulate={(body) => simulateAdvisorScenarios(requestId, body)}
            gradePoints={data.gradePoints}
          />
        </section>
      )}

      {planning?.courses.length > 0 && (
        <section className="ai-panel sim-card">
          <h2>Target and note</h2>
          {planning.bounds.minTarget > request.targetCgpa + 1e-9
            ? <p className="ai-warning">The student's target of {fmt(request.targetCgpa)} is more than this record supports for these courses. The best realistic is about {fmt(planning.bounds.minTarget)}.</p>
            : <p className="sim-sub">The plan works toward the student's target. Suggest a different one only if you think it is better, and say why.</p>}
          <div className="sim-two">
            <label className="sim-field"><span className="sim-label">Plan target CGPA</span><input type="number" step="0.05" min="0.7" max="5" value={edit.target} onChange={(e) => setEdit((x) => ({ ...x, target: Number(e.target.value) }))} /></label>
            {planning.bounds.minTarget > request.targetCgpa + 1e-9 && edit.target !== planning.bounds.minTarget && (
              <div className="sim-field"><span className="sim-label">Counter-offer</span><button type="button" className="button secondary" onClick={() => setEdit((x) => ({ ...x, target: planning.bounds.minTarget }))}>Suggest {fmt(planning.bounds.minTarget)} instead</button></div>
            )}
          </div>
          <label className="sim-field"><span className="sim-label">Note to the student {Math.abs(edit.target - request.targetCgpa) > 1e-9 ? "(required: why a different target)" : "(optional)"}</span><textarea rows={2} maxLength={1000} value={edit.note} onChange={(e) => setEdit((x) => ({ ...x, note: e.target.value }))} placeholder="For example: 3.40 is not realistic this term, so let us aim for 3.55 and review again." /></label>
        </section>
      )}

      {planning?.courses.length > 0 && (
        <section className="ai-panel sim-card">
          <h2>The plan</h2>
          <p className="sim-sub">Recommended: <b>{edit.selected}</b>. Pick the steps the student should take.</p>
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
          <div className="sim-two">
            <label className="sim-field"><span className="sim-label">Review date</span><input type="date" value={edit.reviewDate} min={inDays(1)} onChange={(e) => setEdit((x) => ({ ...x, reviewDate: e.target.value }))} /></label>
            {hasPlan && <label className="sim-field"><span className="sim-label">Why does the plan change?</span><input value={reason} maxLength={1000} onChange={(e) => setReason(e.target.value)} placeholder="Required for an update" /></label>}
          </div>
          <div className="sim-actions">
            <button type="button" className="button primary" disabled={busy} onClick={publish}><Rocket size={15} aria-hidden="true" /> {busy ? "Publishing..." : plan?.published ? "Publish update" : "Publish plan"}</button>
          </div>
        </section>
      )}

      <details className="ai-panel sim-fold">
        <summary>Student history <small>semester GPAs and what past students got in these courses</small></summary>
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
          <div>
            <h3>Past results in these courses</h3>
            <div className="ai-table-wrap">
              <table className="ai-table">
                <thead><tr><th>Course</th><th>Results</th><th>Fail</th><th>Repeat</th></tr></thead>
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
