import { Link } from "react-router-dom";

/** Compact request summary. Renders as a link (advisor) or button (coordinator). */
export default function ImprovementRequestCard({ request, to, onOpen, advisorName }) {
  const courses = request.strugglingCourses ?? [];
  const body = (
    <>
      <header className="ai-mini-head">
        <div>
          <strong>{request.student?.fullName || "Student account"}</strong>
          <small>{request.student?.studentId || "Student"}</small>
        </div>
        <span className="ai-status">{request.planStatus ?? request.status}</span>
      </header>
      <dl className="ai-mini-facts">
        <div><dt>Target CGPA</dt><dd>{request.targetCgpa.toFixed(2)}</dd></div>
        <div><dt>Current</dt><dd>{request.academicSnapshot?.student?.currentCgpa ?? "—"}</dd></div>
        <div><dt>Courses</dt><dd>{courses.length}</dd></div>
      </dl>
      <p className="ai-mini-courses">{courses.slice(0, 2).map((c) => c.name).join(", ")}{courses.length > 2 ? ` +${courses.length - 2} more` : ""}</p>
      <footer className="ai-mini-foot">
        <span>{advisorName ? `${advisorName} · ` : ""}{new Date(request.submittedAt).toLocaleDateString()}</span>
        <span className="ai-mini-cta">Open →</span>
      </footer>
    </>
  );
  return to
    ? <Link className="ai-mini-card" to={to}>{body}</Link>
    : <button type="button" className="ai-mini-card" onClick={onOpen}>{body}</button>;
}
