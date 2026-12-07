import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { Plus } from "lucide-react";

import { ArrangementCard, message } from "../components/accommodationBits.jsx";
import { getMyAccommodations } from "../services/accommodationService.js";
import "../styles/course-projects.css";
import "../styles/documents.css";

/* A student's special arrangements (accessibility feature, step 2): the list, with a way to ask for new ones. */
export default function Accommodations() {
  const [requests, setRequests] = useState(null);
  const [error, setError] = useState("");

  useEffect(() => {
    getMyAccommodations().then(setRequests).catch((err) => setError(message(err, "Your requests could not be loaded.")));
  }, []);

  return (
    <div className="cp-page">
      <div className="page-heading">
        <div>
          <p className="eyebrow">STUDENT · SPECIAL ARRANGEMENTS</p>
          <h1>Special arrangements</h1>
          <p className="page-description">If a medical reason makes stairs, long walks or tight breaks hard for you, ask for arrangements. Your advisor and the Coordinator will take them into account when placing your classes and exams.</p>
        </div>
        <div className="dc-card-actions" style={{ border: 0, padding: 0, margin: 0 }}>
          <Link to="/accessibility/schedule" className="button secondary">Check my walking times</Link>
          <Link to="/accommodations/new" className="button primary"><Plus size={16} aria-hidden="true" /> New request</Link>
        </div>
      </div>

      {error && <p className="error-message" role="alert">{error}</p>}
      {!requests && !error && <p className="cp-note">Loading...</p>}
      {requests?.length === 0 && <p className="cp-note">You have not made a request yet.</p>}
      <div className="dc-certs">
        {requests?.map((r) => <ArrangementCard key={r.id} r={r} to={`/accommodations/${r.id}`} />)}
      </div>
    </div>
  );
}
