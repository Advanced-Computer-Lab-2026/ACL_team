import { useEffect, useState } from "react";
import ImprovementRequestCard from "../components/ImprovementRequestCard.jsx";
import { getAcademicImprovementInbox } from "../services/academicImprovementService.js";
import "../styles/academic-improvement.css";

function errorMessage(error) {
  return error?.response?.data?.error?.message || error?.message || "The requests could not be loaded.";
}

export default function AcademicImprovementInbox() {
  const [requests, setRequests] = useState(null);
  const [error, setError] = useState("");

  useEffect(() => {
    let active = true;
    getAcademicImprovementInbox()
      .then((result) => active && setRequests(result))
      .catch((err) => active && setError(errorMessage(err)));
    return () => { active = false; };
  }, []);

  return (
    <div className="ai-page">
      <header className="page-heading">
        <div>
          <p className="eyebrow">ADVISOR · STUDENT SUPPORT</p>
          <h1>Academic improvement requests</h1>
          <p className="page-description">Review requests submitted by students assigned to you, Select a request to review the student's details and build scenarios.</p>
        </div>
      </header>
      {error && <p className="error-message" role="alert">{error}</p>}
      {!requests && !error && <p className="ai-muted">Loading requests...</p>}
      {requests?.length === 0 && <p className="ai-panel ai-muted">No academic improvement requests have been sent to you.</p>}
      <div className="ai-inbox">
        {requests?.map((request) => (
          <ImprovementRequestCard key={request.id} request={request} to={`/academic-improvement/inbox/${request.id}`} />
        ))}
      </div>
    </div>
  );
}
