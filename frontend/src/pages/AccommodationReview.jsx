import { useEffect, useState } from "react";

import { ArrangementCard, message } from "../components/accommodationBits.jsx";
import { getAccommodationQueue } from "../services/accommodationService.js";
import "../styles/course-projects.css";
import "../styles/documents.css";

/* Staff queue for special arrangements: Pending, Accepted, Rejected. Emergencies are listed with a clear tag. */
export default function AccommodationReview() {
  const [scope, setScope] = useState("pending");
  const [requests, setRequests] = useState(null);
  const [error, setError] = useState("");

  useEffect(() => {
    let alive = true;
    getAccommodationQueue(scope)
      .then((r) => alive && (setRequests(r), setError("")))
      .catch((err) => alive && setError(message(err, "The requests could not be loaded.")));
    return () => { alive = false; };
  }, [scope]);

  return (
    <div className="cp-page">
      <div className="page-heading">
        <div>
          <p className="eyebrow">STAFF · SPECIAL ARRANGEMENTS</p>
          <h1>Arrangement requests</h1>
          <p className="page-description">Students asking for arrangements for a medical reason. Emergencies can be granted straight away by the Coordinator.</p>
        </div>
      </div>

      {error && <p className="error-message" role="alert">{error}</p>}
      <div className="template-tabs" role="tablist">
        {[["pending", "Pending"], ["accepted", "Accepted"], ["rejected", "Rejected"]].map(([id, label]) => (
          <button key={id} type="button" role="tab" aria-selected={scope === id} className={scope === id ? "active" : ""} onClick={() => { setRequests(null); setScope(id); }}>{label}</button>
        ))}
      </div>

      {!requests && !error && <p className="cp-note">Loading...</p>}
      {requests?.length === 0 && <p className="cp-note">{{ pending: "Nothing is waiting for you right now.", accepted: "You have not accepted any request yet.", rejected: "You have not rejected any request yet." }[scope]}</p>}
      <div className="dc-certs">
        {requests?.map((r) => <ArrangementCard key={r.id} r={r} to={`/accommodations/${r.id}`} kicker={`${r.studentName} · ${r.studentId}`} />)}
      </div>
    </div>
  );
}
