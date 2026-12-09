import { useEffect, useState } from "react";

import ImprovementRequestCard from "../components/ImprovementRequestCard.jsx";
import AcademicImprovementSnapshot from "../components/AcademicImprovementSnapshot.jsx";
import { getCoordinatorAcademicImprovementRequests } from "../services/academicImprovementService.js";
import "../styles/academic-improvement.css";

function errorMessage(error) {
  return error?.response?.data?.error?.message || error?.message || "The requests could not be loaded.";
}

export default function AcademicImprovementCoordinatorOverview() {
  const [requests, setRequests] = useState(null);
  const [error, setError] = useState("");
  const [open, setOpen] = useState(null);

  useEffect(() => {
    let active = true;
    getCoordinatorAcademicImprovementRequests()
      .then((result) => active && setRequests(result))
      .catch((err) => active && setError(errorMessage(err)));
    return () => { active = false; };
  }, []);

  return (
    <div className="ai-page">
      <header className="page-heading">
        <div>
          <p className="eyebrow">COORDINATOR · READ ONLY</p>
          <h1>Academic improvement overview</h1>
          <p className="page-description">Review all student requests, assigned advisors, and the academic snapshots captured at submission. Plan editing and publishing remain advisor-only.</p>
        </div>
      </header>
      {error && <p className="error-message" role="alert">{error}</p>}
      {!requests && !error && <p className="ai-muted">Loading requests...</p>}
      {requests?.length === 0 && <p className="ai-panel ai-muted">No academic improvement requests have been submitted.</p>}
      <div className="ai-inbox">
        {requests?.map((request) => (
          <ImprovementRequestCard key={request.id} request={request} advisorName={request.advisor?.fullName} onOpen={() => setOpen(request)} />
        ))}
      </div>
      {open && (
        <div className="ai-modal-backdrop" role="presentation" onClick={() => setOpen(null)}>
          <section className="ai-modal ai-panel" role="dialog" aria-modal="true" aria-label="Request details" onClick={(event) => event.stopPropagation()}>
            <header className="ai-inbox-heading">
              <div>
                <p className="eyebrow">{open.student?.studentId || "Student"}</p>
                <h2>{open.student?.fullName || "Student account"}</h2>
                <p>{open.student?.email} · Sent {new Date(open.submittedAt).toLocaleString()}</p>
              </div>
              <span className="ai-status">{open.status}</span>
            </header>
            <div className="ai-request-goal">
              <strong>Target CGPA: {open.targetCgpa.toFixed(2)}</strong>
              <span>Courses: {open.strugglingCourses.map((course) => course.name).join(", ")}</span>
              <p>{open.concerns}</p>
              <span>Assigned advisor: {open.advisor?.fullName || "No longer available"}{open.advisor?.email ? ` · ${open.advisor.email}` : ""}</span>
            </div>
            <AcademicImprovementSnapshot snapshot={open.academicSnapshot} transcriptPath={open.student?.studentId ? `/students/${encodeURIComponent(open.student.studentId)}?tab=transcript` : null} />
            <button type="button" className="button secondary" onClick={() => setOpen(null)}>Close</button>
          </section>
        </div>
      )}
    </div>
  );
}
