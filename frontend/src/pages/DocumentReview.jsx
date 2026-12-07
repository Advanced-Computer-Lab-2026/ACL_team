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
const formatDate = (iso) => new Date(iso).toLocaleString("en-GB", { day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" });
const DECISION = { approved: "Approved", rejected: "Rejected", moreInfo: "More information asked" };

function DocumentReview() {
  const [scope, setScope] = useState("waiting");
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
        {[["waiting", "Waiting for me"], ["decided", "Decided by me"]].map(([id, label]) => (
          <button key={id} type="button" role="tab" aria-selected={scope === id} className={scope === id ? "active" : ""} onClick={() => { setRequests(null); setScope(id); }}>
            {label}
          </button>
        ))}
      </div>

      {!requests && !error && <p className="cp-note">Loading...</p>}
      {requests?.length === 0 && <p className="cp-note">{scope === "waiting" ? "Nothing is waiting for you right now." : "You have not decided on any request yet."}</p>}

      <div className="cp-grid">
        {requests?.map((r) => (
          <Link key={r.id} to={`/documents/review/${r.id}`} className="cp-card dc-card open dc-link" aria-label={`Open the request of ${r.studentName}`}>
            <header>
              <h3>{r.typeName}</h3>
              <span className="cp-code">{scope === "decided" ? DECISION[r.myDecision] ?? r.status : r.status === "MoreInfoNeeded" ? "Waiting for student" : "Needs your decision"}</span>
            </header>
            <p className="cp-desc">
              <b>{r.studentName}</b> · {r.studentId}
            </p>
            {r.purpose && <p className="dc-help">For: {r.purpose}</p>}
            <small className="dc-verifier">
              {r.requestId} · {formatDate(scope === "decided" && r.decidedAt ? r.decidedAt : r.submittedAt)}
            </small>
            <span className="dc-go">
              {scope === "waiting" ? "Review" : "View"} <ChevronRight size={15} aria-hidden="true" />
            </span>
          </Link>
        ))}
      </div>
    </div>
  );
}

export default DocumentReview;
