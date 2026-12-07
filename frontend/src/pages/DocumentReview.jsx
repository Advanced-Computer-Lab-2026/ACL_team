import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { ChevronRight } from "lucide-react";

import { getReviewQueue } from "../services/documentService.js";
import "../styles/course-projects.css";
import "../styles/documents.css";

/*
| Official documents, the reviewer's queue (Milestone 3, feature 4, step 4).
| An advisor sees the requests of the students they advise; the Coordinator sees every request waiting for them.
| Each request is a whole clickable card that opens the full review page.
*/

const message = (err, fallback) => err?.response?.data?.error?.message || err?.response?.data?.message || fallback;
const formatDate = (iso) => new Date(iso).toLocaleString("en-GB", { day: "numeric", month: "short", year: "numeric" });

function DocumentReview() {
  const [scope, setScope] = useState("pending");
  const [requests, setRequests] = useState(null);
  const [error, setError] = useState("");

  useEffect(() => {
    let alive = true;
    getReviewQueue(scope)
      .then((r) => alive && (setRequests(r), setError("")))
      .catch((err) => alive && setError(message(err, "The requests could not be loaded.")));
    return () => {
      alive = false;
    };
  }, [scope]);

  return (
    <div className="cp-page">
      <div className="page-heading">
        <div>
          <p className="eyebrow">STAFF · OFFICIAL DOCUMENTS</p>
          <h1>Document requests</h1>
          <p className="page-description">Students' requests for official documents that need your approval. Open one to see the student's record and decide.</p>
        </div>
      </div>

      {error && (
        <p className="error-message" role="alert">
          {error}
        </p>
      )}

      <div className="template-tabs" role="tablist">
        {[["pending", "Pending"], ["accepted", "Accepted"], ["rejected", "Rejected"]].map(([id, label]) => (
          <button key={id} type="button" role="tab" aria-selected={scope === id} className={scope === id ? "active" : ""} onClick={() => { setRequests(null); setScope(id); }}>
            {label}
          </button>
        ))}
      </div>

      {!requests && !error && <p className="cp-note">Loading...</p>}
      {requests?.length === 0 && <p className="cp-note">{{ pending: "Nothing is waiting for you right now.", accepted: "You have not accepted any request yet.", rejected: "You have not rejected any request yet." }[scope]}</p>}

      <div className="cp-grid">
        {requests?.map((r) => (
          <Link key={r.id} to={`/documents/review/${r.id}`} className={`cp-card dc-card dc-link ${scope === "rejected" ? "stopped" : "open"}`} aria-label={`Open the request of ${r.studentName}`}>
            <header>
              <h3>{r.typeName}</h3>
              <span className={`dc-state ${scope === "accepted" ? "ok" : scope === "rejected" ? "bad" : "wait"}`}>
                {scope === "accepted" ? "Accepted" : scope === "rejected" ? "Rejected" : r.status === "MoreInfoNeeded" ? "Waiting for student" : "Pending"}
              </span>
            </header>
            <p className="cp-desc">
              <b>{r.studentName}</b> · {r.studentId}
            </p>
            <small className="dc-verifier">{formatDate(scope === "pending" ? r.submittedAt : r.decidedAt ?? r.submittedAt)}</small>
          </Link>
        ))}
      </div>
    </div>
  );
}

export default DocumentReview;
