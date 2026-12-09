import { useEffect, useState } from "react";
import { Link } from "react-router-dom";

import ScenarioComparison from "../components/ScenarioComparison.jsx";
import { useToast } from "../components/feedbackContext.js";
import {
  getMyAcademicImprovementPlans,
  reviewAcademicImprovementPlan,
} from "../services/academicImprovementService.js";
import "../styles/academic-improvement.css";

function message(error) {
  return error?.response?.data?.error?.message || error?.message || "Your plans could not be loaded.";
}

export default function MyAcademicImprovementPlan() {
  const toast = useToast();
  const [plans, setPlans] = useState(null);
  const [notes, setNotes] = useState({});
  const [busy, setBusy] = useState("");
  const [error, setError] = useState("");

  useEffect(() => {
    let active = true;
    getMyAcademicImprovementPlans()
      .then((result) => active && setPlans(result))
      .catch((err) => active && setError(message(err)));
    return () => { active = false; };
  }, []);

  async function review(planId, decision) {
    setBusy(planId);
    setError("");
    try {
      const result = await reviewAcademicImprovementPlan(planId, decision, decision === "Change requested" ? notes[planId] ?? "" : "");
      setPlans((current) => current.map((plan) => plan.id === planId
        ? { ...plan, studentReview: result }
        : plan));
      setNotes((current) => ({ ...current, [planId]: "" }));
      toast.success(decision === "Acknowledged" ? "Plan acknowledged." : "Change request sent to your advisor.");
    } catch (err) {
      setError(message(err));
    } finally {
      setBusy("");
    }
  }

  return (
    <div className="ai-page">
      <header className="page-heading">
        <div>
          <p className="eyebrow">STUDENT · ACADEMIC IMPROVEMENT</p>
          <h1>My Improvement Plan</h1>
          <p className="page-description">Review your advisor’s recommendations, acknowledge the plan or request changes, and track results when new grades are recorded.</p>
        </div>
        <Link className="button secondary" to="/academic-improvement">Academic simulator</Link>
      </header>
      {error && <p className="error-message" role="alert">{error}</p>}
      {!plans && !error && <p className="ai-muted">Loading your plans...</p>}
      {plans?.length === 0 && (
        <section className="ai-panel ai-muted">
          <p>Your advisor has not published an improvement plan yet.</p>
          <Link to="/academic-improvement">Request academic support</Link>
        </section>
      )}
      <div className="ai-inbox">
        {plans?.map((plan) => {
          const content = plan.content;
          const selected = content.scenarios.find((scenario) => scenario.name === content.selectedScenarioName);
          const note = notes[plan.id] ?? "";
          return (
            <article className="ai-panel ai-inbox-card" key={plan.id}>
              <header className="ai-inbox-heading">
                <div>
                  <p className="eyebrow">PUBLISHED {new Date(plan.publishedAt).toLocaleDateString()}</p>
                  <h2>Version {content.version} · Target CGPA {content.targetCgpa.toFixed(2)}</h2>
                  <p>Review by {new Date(content.reviewDate).toLocaleDateString()}</p>
                </div>
                <span className="ai-status">{plan.studentReview.status}</span>
              </header>
              <p className="ai-assumption-note">
                Projection is an estimate based on your official current CGPA and the confirmed rule that all graded attempts count, including repeats. It is not a guarantee.
              </p>
              {selected && (
                <section className="ai-scenario-results">
                  <h3>Recommended scenario: {selected.name}</h3>
                  <p>{selected.termLabel} · {selected.plannedCreditHours} planned credits · scenario GPA {selected.plannedGpa.toFixed(2)} · projected CGPA {selected.projectedCgpa.toFixed(2)}</p>
                  <div className="ai-table-wrap">
                    <table className="ai-table">
                      <thead><tr><th>Course</th><th>Credits</th><th>Target grade</th></tr></thead>
                      <tbody>
                        {selected.courses.map((course) => <tr key={course.code}><td><strong>{course.code}</strong><span>{course.name}</span></td><td>{course.creditHours}</td><td>{course.targetGrade}</td></tr>)}
                      </tbody>
                    </table>
                  </div>
                </section>
              )}
              <ScenarioComparison
                baseline={{ cgpa: content.baselineCgpa }}
                target={content.targetCgpa}
                scenarios={content.scenarios}
                selectedName={content.selectedScenarioName}
              />
              {content.attentionCourses?.length > 0 && (
                <section className="ai-support-actions">
                  <h3>Courses needing attention</h3>
                  <div className="ai-chip-row">{content.attentionCourses.map((code) => <span className="ai-chip" key={code}>{code}</span>)}</div>
                </section>
              )}
              {plan.progress.resultsAvailable ? (
                <section className="ai-progress">
                  <h3>Progress from newly recorded results</h3>
                  <p>Current CGPA: {plan.progress.cgpa.actualCgpa?.toFixed(2) ?? "Not available"} · {plan.progress.cgpa.status}</p>
                  <div className="ai-table-wrap">
                    <table className="ai-table">
                      <thead><tr><th>Course</th><th>Target grade</th><th>Actual grade</th><th>Progress</th></tr></thead>
                      <tbody>
                        {plan.progress.courses.map((course) => <tr key={course.code}><td><strong>{course.code}</strong><span>{course.name}</span></td><td>{course.targetGrade}</td><td>{course.actualGrade ?? "—"}</td><td>{course.status}</td></tr>)}
                      </tbody>
                    </table>
                  </div>
                </section>
              ) : <p className="ai-muted">Progress will appear after new graded results are added to your official academic record.</p>}

              <section className="ai-support-actions">
                <h3>Recommended support actions</h3>
                <ul className="ai-repeated-list">
                  {content.supportActions.map((action, index) => <li key={`${action.description}-${index}`}>{action.category && <span className="ai-chip">{action.category}</span>} {action.description}{action.dueDate ? ` · Due ${new Date(action.dueDate).toLocaleDateString()}` : ""}</li>)}
                </ul>
              </section>

              {plan.studentReview.note && <p className="ai-request-concern">Your response: {plan.studentReview.note}</p>}
              <label className="ai-field">
                <span>Request changes (explain what you would like changed)</span>
                <textarea value={note} onChange={(event) => setNotes((current) => ({ ...current, [plan.id]: event.target.value }))} rows={3} minLength={10} maxLength={1000} />
                <small>{note.trim().length}/1000 characters · at least 10 to request changes</small>
              </label>
              <footer className="ai-form-footer">
                <span>Acknowledgement confirms you reviewed the plan; it is not a promise of results.</span>
                <div className="ai-button-row">
                  <button type="button" className="button secondary" disabled={busy === plan.id} onClick={() => review(plan.id, "Acknowledged")}>Acknowledge plan</button>
                  <button type="button" className="button primary" disabled={busy === plan.id || note.trim().length < 10} onClick={() => review(plan.id, "Change requested")}>{busy === plan.id ? "Sending..." : "Request changes"}</button>
                </div>
              </footer>
            </article>
          );
        })}
      </div>
    </div>
  );
}
