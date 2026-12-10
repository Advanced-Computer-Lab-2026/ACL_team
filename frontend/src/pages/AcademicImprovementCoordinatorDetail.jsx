import { useEffect, useState } from "react";
import { Link, useParams } from "react-router-dom";

import { getCoordinatorAcademicImprovementRequest } from "../services/academicImprovementService.js";
import "../styles/academic-improvement.css";

const fmt = (n) => Number(n).toFixed(2);
const day = (value) => new Date(value).toLocaleDateString();

/*
| Coordinator: the same three-part layout as the advisor's page (request, plan, support), but read only.
| Nothing here can be edited or published, and drafts are never shown, only what the student can see.
*/
export default function AcademicImprovementCoordinatorDetail() {
  const { requestId } = useParams();
  const [data, setData] = useState(null);
  const [error, setError] = useState("");

  useEffect(() => {
    let active = true;
    getCoordinatorAcademicImprovementRequest(requestId)
      .then((r) => active && setData(r))
      .catch((err) => active && setError(err?.response?.data?.error?.message || "The request could not be loaded."));
    return () => { active = false; };
  }, [requestId]);

  if (!data && !error) return <div className="ai-page"><p className="ai-muted">Loading...</p></div>;
  if (!data) return <div className="ai-page"><p className="error-message" role="alert">{error}</p></div>;

  const { request, overview, plan } = data;
  const c = plan?.content;
  const chosen = c?.scenarios.find((s) => s.name === c.selectedScenarioName);
  const review = plan?.studentReview?.status ?? "Pending";
  const status = !plan ? "Awaiting plan" : review === "Change requested" ? "Changes requested" : review === "Acknowledged" ? "Acknowledged" : `Published v${c.version}`;
  const cumulative = request.mode === "cumulative";
  const meets = chosen && chosen.projectedCgpa <= c.targetCgpa + 1e-9;
  const done = plan?.steps.filter((s) => s.done).length ?? 0;

  return (
    <div className="ai-page sim-page">
      <header className="page-heading">
        <div>
          <p className="eyebrow">COORDINATOR · READ ONLY</p>
          <h1>{request.student?.fullName ?? "Student account"}</h1>
          <p className="page-description">{request.student?.studentId || request.student?.email} · <span className="ai-status">{cumulative ? "Cumulative CGPA" : "This semester"}</span> <span className="ai-status">{status}</span></p>
        </div>
        <div className="ai-button-row">
          {request.student?.studentId && <Link className="button secondary" to={`/students/${encodeURIComponent(request.student.studentId)}?tab=transcript`}>Transcript</Link>}
          <Link className="button secondary" to="/academic-improvement/coordinator">All requests</Link>
        </div>
      </header>

      <section className="ai-panel sim-card">
        <h2>1. The request</h2>
        <ul className="sim-facts">
          <li><small>CGPA now</small><b>{request.currentCgpa ?? "—"}</b></li>
          <li><small>Student's target</small><b>{fmt(request.targetCgpa)}</b></li>
          <li><small>Advisor</small><b className="sim-name">{request.advisor?.fullName ?? "Unavailable"}</b></li>
          <li><small>Sent</small><b className="sim-name">{day(request.submittedAt)}</b></li>
        </ul>
        <p className="sim-sub">Courses: {request.strugglingCourses.map((x) => x.code).join(", ")}</p>
        <p className="ai-request-concern">“{request.concerns}”</p>
      </section>

      <section className="ai-panel sim-card">
        <h2>2. The plan</h2>
        {!plan ? (
          <p className="ai-muted">{request.advisor?.fullName ?? "The advisor"} has not published a plan yet.</p>
        ) : (
          <>
            <div className={`plt-result${meets ? " ok" : ""}`}>
              <div><small>CGPA when planned</small><b>{fmt(c.baselineCgpa)}</b></div>
              <span className="plt-arrow" aria-hidden="true">→</span>
              <div><small>After this plan ({chosen.plannedCreditHours} credits)</small><b>{fmt(chosen.projectedCgpa)}</b></div>
              <p>
                {meets ? "Meets" : "Does not reach"} the plan target of {fmt(c.targetCgpa)}.
                <small>Plan "{chosen.name}" · published {day(plan.publishedAt)} · review by {day(c.reviewDate)}</small>
              </p>
            </div>
            {c.advisorNote && (
              <p className="sim-note">
                <b>Advisor's note:</b> {c.advisorNote}
                {c.requestedTargetCgpa != null && Math.abs(c.requestedTargetCgpa - c.targetCgpa) > 1e-9 && <> The student asked for {fmt(c.requestedTargetCgpa)}; the advisor suggests <b>{fmt(c.targetCgpa)}</b>.</>}
              </p>
            )}
            <ul className="plt-rows">
              {chosen.courses.map((course) => (
                <li key={course.code}>
                  <div className="plt-course"><strong>{course.code} <span>{course.name}</span></strong><small>{course.creditHours} credits</small></div>
                  <div className="plt-grades"><span className="ro-grade">{course.targetGrade}</span></div>
                </li>
              ))}
            </ul>
          </>
        )}
      </section>

      {plan && (
        <section className="ai-panel sim-card">
          <h2>3. Support and student response</h2>
          <ul className="ro-steps">
            {plan.steps.map((s, i) => <li key={`${s.text}${i}`} className={s.done ? "done" : ""}><span aria-hidden="true">{s.done ? "✓" : "○"}</span> {s.text}{s.own ? <em>student's own</em> : null}</li>)}
          </ul>
          <p className="sim-sub">{plan.steps.length ? `${done} of ${plan.steps.length} steps ticked by the student.` : "No steps."}</p>
          <p className="sim-note"><b>Student response:</b> {review === "Pending" ? "Not reviewed yet." : review}{plan.studentReview?.note ? ` · “${plan.studentReview.note}”` : ""}</p>
        </section>
      )}

      <details className="ai-panel sim-fold">
        <summary>Student history <small>semester GPAs</small></summary>
        <ul className="ai-bars">
          {overview.semesterGpas.map((t) => (
            <li key={`${t.academicYear}-${t.season}`}><span>{t.season} {t.academicYear}</span><span className="ai-bar"><i className="ai-bar-fill blue" style={{ width: `${Math.min(100, Math.max(0, ((5 - t.gpa) / 4.3) * 100))}%` }} /></span><b>{t.gpa.toFixed(2)}</b></li>
          ))}
          {!overview.semesterGpas.length && <li className="ai-muted">No graded semester history.</li>}
        </ul>
        <small className="ai-muted">A longer bar is a better (lower) GPA.</small>
      </details>

      {(plan?.versions.length ?? 0) > 0 && (
        <details className="ai-panel sim-fold">
          <summary>Version history ({plan.versions.length})</summary>
          <ul className="sim-list">
            {plan.versions.map((v) => <li key={v.version}><span>v{v.version} · {v.changeReason}</span><span>{day(v.savedAt)}</span></li>)}
          </ul>
        </details>
      )}
    </div>
  );
}
