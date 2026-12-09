import { useEffect, useState } from "react";
import { Link } from "react-router-dom";

import PlanMap from "../components/PlanMap.jsx";
import PlannerMindMap from "../components/PlannerMindMap.jsx";
import { useToast } from "../components/feedbackContext.js";
import { getMyAcademicImprovementPlans, getMyPlanner, reviewAcademicImprovementPlan, saveMyPlanSteps, saveMyPlanner } from "../services/academicImprovementService.js";
import "../styles/academic-improvement.css";

const message = (error, fallback = "Something went wrong.") => error?.response?.data?.error?.message || error?.message || fallback;
const STATE = { "Target met": "met", "Below target": "below" };

/*
| Student: the plan the advisor published, as a map. The target sits in the middle, the courses with their target grades
| on one side and the steps on the other. Steps tick off with a tap and the student can add their own.
*/
export default function MyAcademicImprovementPlan() {
  const toast = useToast();
  const [plans, setPlans] = useState(null);
  const [asking, setAsking] = useState("");
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState("");
  const [error, setError] = useState("");
  const [entries, setEntries] = useState([]);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    let active = true;
    getMyAcademicImprovementPlans().then((r) => active && setPlans(r)).catch((err) => active && setError(message(err, "Your plan could not be loaded.")));
    return () => { active = false; };
  }, []);

  useEffect(() => {
    let active = true;
    getMyPlanner().then((r) => active && setEntries(r)).catch(() => {});
    return () => { active = false; };
  }, []);

  async function savePlanner(next) {
    const before = entries;
    setEntries(next);
    setSaving(true);
    try {
      setEntries(await saveMyPlanner(next));
    } catch (err) {
      setEntries(before);
      setError(message(err, "Your planner could not be saved."));
    } finally {
      setSaving(false);
    }
  }

  async function saveSteps(plan, steps) {
    const before = plan.steps;
    setPlans((now) => now.map((p) => (p.id === plan.id ? { ...p, steps } : p)));
    setBusy(plan.id);
    try {
      const saved = await saveMyPlanSteps(plan.id, steps);
      setPlans((now) => now.map((p) => (p.id === plan.id ? { ...p, steps: saved } : p)));
    } catch (err) {
      setPlans((now) => now.map((p) => (p.id === plan.id ? { ...p, steps: before } : p)));
      setError(message(err));
    } finally {
      setBusy("");
    }
  }

  async function review(plan, decision) {
    setBusy(plan.id);
    setError("");
    try {
      const result = await reviewAcademicImprovementPlan(plan.id, decision, decision === "Change requested" ? note : "");
      setPlans((now) => now.map((p) => (p.id === plan.id ? { ...p, studentReview: result } : p)));
      setAsking("");
      setNote("");
      toast.success(decision === "Acknowledged" ? "Got it. Your advisor can see you reviewed the plan." : "Your request for changes was sent.");
    } catch (err) {
      setError(message(err));
    } finally {
      setBusy("");
    }
  }

  return (
    <div className="ai-page sim-page">
      <header className="page-heading">
        <div>
          <p className="eyebrow">STUDENT · ACADEMIC IMPROVEMENT</p>
          <h1>My plan and planner</h1>
          <p className="page-description">Grow your own map of goals, and follow the plan your advisor made for you.</p>
        </div>
        <Link className="button secondary" to="/academic-improvement">Improve my grades</Link>
      </header>
      {error && <p className="error-message" role="alert">{error}</p>}
      {!plans && !error && <p className="ai-muted">Loading...</p>}

      <section className="ai-panel sim-card">
        <div className="sim-head">
          <div>
            <h2>My planner</h2>
            <p>A private mind map of your goals and targets. Add a branch for anything you want to reach, and tap it when you do. Your advisor does not see it.</p>
          </div>
        </div>
        <PlannerMindMap
          title={plans?.[0] ? "My CGPA goal" : "My goals"}
          value={plans?.[0] ? plans[0].content.targetCgpa.toFixed(2) : "★"}
          entries={entries}
          onChange={savePlanner}
          busy={saving}
          ideas={[
            ...(plans?.[0]?.content.scenarios.find((s) => s.name === plans[0].content.selectedScenarioName)?.courses ?? []).slice(0, 2).map((l) => ({ goal: `Reach ${l.targetGrade} in ${l.code}`, target: l.targetGrade })),
            { goal: "Study a little every day", target: "1 hour" },
            { goal: "Meet my advisor", target: "monthly" },
            { goal: "Ask for tutoring when stuck", target: "" },
          ]}
        />
      </section>
      {plans?.length === 0 && (
        <section className="ai-panel sim-card sim-empty">
          <h2>No plan from your advisor yet</h2>
          <p>Ask your advisor for one and it will appear here.</p>
          <Link className="button primary" to="/academic-improvement">Ask my advisor</Link>
        </section>
      )}

      {plans?.map((plan) => {
        const c = plan.content;
        const picked = c.scenarios.find((s) => s.name === c.selectedScenarioName);
        const progress = new Map(plan.progress.courses.map((p) => [p.code, p]));
        const courses = (picked?.courses ?? []).map((line) => {
          const p = progress.get(line.code);
          return { code: line.code, name: line.name, grade: line.targetGrade, state: STATE[p?.status] ?? "waiting", note: p?.actualGrade ? `Got ${p.actualGrade}` : null };
        });
        const status = plan.studentReview.status;
        return (
          <article key={plan.id} className="ai-panel sim-card">
            <header className="sim-plan-head">
              <div>
                <h2>Version {c.version} · {c.selectedScenarioName}</h2>
                <p>Published {new Date(plan.publishedAt).toLocaleDateString()} · review by {new Date(c.reviewDate).toLocaleDateString()}</p>
              </div>
              <span className="ai-status">{status === "Pending" ? "Waiting for you" : status}</span>
            </header>

            {c.advisorNote && (
              <p className="sim-note">
                <b>Note from your advisor:</b> {c.advisorNote}
                {c.requestedTargetCgpa != null && Math.abs(c.requestedTargetCgpa - c.targetCgpa) > 1e-9 && <> You asked for {c.requestedTargetCgpa.toFixed(2)}; your advisor suggests <b>{c.targetCgpa.toFixed(2)}</b>.</>}
              </p>
            )}

            <PlanMap target={c.targetCgpa} current={c.baselineCgpa} courses={courses} steps={plan.steps} onSteps={(steps) => saveSteps(plan, steps)} busy={busy === plan.id} />

            {plan.progress.resultsAvailable && (
              <p className="sim-progress">Results are in: your CGPA is <b>{plan.progress.cgpa.actualCgpa?.toFixed(2) ?? "not available"}</b> · {plan.progress.cgpa.status}.</p>
            )}

            <details className="sim-more">
              <summary>How this was worked out</summary>
              <ul className="sim-list">
                {c.scenarios.map((s) => <li key={s.name}><span>{s.name}{s.name === c.selectedScenarioName ? " (chosen)" : ""}</span><span>projected CGPA {s.projectedCgpa.toFixed(2)}</span></li>)}
              </ul>
              <p className="ai-assumption-note">These are estimates from your official record, where every graded attempt counts. They are not promises.</p>
            </details>

            {plan.studentReview.note && <p className="ai-request-concern">You asked: {plan.studentReview.note}</p>}
            {asking === plan.id ? (
              <div className="sim-ask">
                <textarea rows={3} value={note} minLength={10} maxLength={1000} onChange={(e) => setNote(e.target.value)} placeholder="What would you like changed? (at least 10 characters)" aria-label="What would you like changed" />
                <div className="ai-button-row">
                  <button type="button" className="button secondary" onClick={() => setAsking("")}>Cancel</button>
                  <button type="button" className="button primary" disabled={busy === plan.id || note.trim().length < 10} onClick={() => review(plan, "Change requested")}>Send</button>
                </div>
              </div>
            ) : (
              <footer className="sim-actions">
                <button type="button" className="button secondary" onClick={() => setAsking(plan.id)}>Ask for changes</button>
                <button type="button" className="button primary" disabled={busy === plan.id || status === "Acknowledged"} onClick={() => review(plan, "Acknowledged")}>Got it</button>
              </footer>
            )}
          </article>
        );
      })}
    </div>
  );
}
