import { useEffect, useState } from "react";

import ImprovementRequestCard from "../components/ImprovementRequestCard.jsx";
import { getCoordinatorAcademicImprovementRequests } from "../services/academicImprovementService.js";
import "../styles/academic-improvement.css";

function errorMessage(error) {
  return error?.response?.data?.error?.message || error?.message || "The requests could not be loaded.";
}

/* Coordinator: every request with its plan status, laid out like the advisor's inbox. Opening one is read only. */
export default function AcademicImprovementCoordinatorOverview() {
  const [requests, setRequests] = useState(null);
  const [error, setError] = useState("");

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
          <p className="page-description">Every student request with its advisor and plan status. Open one to see the plan. Editing and publishing stay with advisors.</p>
        </div>
      </header>
      {error && <p className="error-message" role="alert">{error}</p>}
      {!requests && !error && <p className="ai-muted">Loading requests...</p>}
      {requests?.length === 0 && <p className="ai-panel ai-muted">No academic improvement requests have been submitted.</p>}
      <div className="ai-inbox">
        {requests?.map((request) => (
          <ImprovementRequestCard key={request.id} request={request} advisorName={request.advisor?.fullName} to={`/academic-improvement/coordinator/${request.id}`} />
        ))}
      </div>
    </div>
  );
}
