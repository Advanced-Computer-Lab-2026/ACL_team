import { Fragment, useEffect, useMemo, useState } from "react";
import { useSearchParams } from "react-router-dom";
import {
  getMandatoryRemovalRequestsForCoordinator,
  decideMandatoryRemovalRequest,
  getAdvisors,
} from "../services/advisingService";
import { useConfirm, useToast } from "../components/feedbackContext.js";
import { useAuth } from "../context/useAuth.js";

/*
 * Requirements 65, 66, 67, 68, 69
 * Coordinator: list, search, filter and open mandatory-course removal requests,
 * then approve or reject a pending request with a response note.
 * Search and filters live in the URL, so a refresh keeps them.
 */

const FILTER_KEYS = ["advisorId", "status", "dateFrom", "dateTo"];

const STATUSES = [
  { value: "pending", label: "Pending" },
  { value: "approved", label: "Approved" },
  { value: "rejected", label: "Rejected" },
];

const REASON_TYPES = {
  incorrect_first_makeup: "Incorrect designation: first makeup",
  incorrect_second_makeup: "Incorrect designation: second makeup",
  deferral_over_157_hours: "Deferral: over 157 completed hours",
  deferral_restricted_pair: "Deferral: restricted CS / Math / Physics pair",
};

function statusLabel(value) {
  return STATUSES.find((s) => s.value === value)?.label || value || "—";
}

function errorMessage(err, fallback) {
  return err?.response?.data?.error?.message || err?.response?.data?.message || fallback;
}

function MandatoryRemovalRequests() {
  const { user } = useAuth();
  const confirm = useConfirm();
  const toast = useToast();
  const isCoordinator = user?.role === "coordinator";
  const [searchParams, setSearchParams] = useSearchParams();

  const query = searchParams.get("query") || "";
  const filters = useMemo(
    () => Object.fromEntries(FILTER_KEYS.map((key) => [key, searchParams.get(key) || ""])),
    [searchParams]
  );

  const [searchInput, setSearchInput] = useState(query);
  const [requests, setRequests] = useState([]);
  const [advisors, setAdvisors] = useState([]);
  const [expandedId, setExpandedId] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  // Requirement 69: response notes (one draft per request) and decision state
  const [notes, setNotes] = useState({});
  const [deciding, setDeciding] = useState(false);
  const [decisionError, setDecisionError] = useState("");
  const [reloadKey, setReloadKey] = useState(0);

  function updateParams(changes) {
    setSearchParams(
      (prev) => {
        const next = new URLSearchParams(prev);
        for (const [key, value] of Object.entries(changes)) {
          if (value) next.set(key, value);
          else next.delete(key);
        }
        return next;
      },
      { replace: true }
    );
  }

  // Advisors for the "Advisor" filter
  useEffect(() => {
    if (!isCoordinator) return;
    getAdvisors()
      .then((data) => setAdvisors(data.advisors || []))
      .catch(() => setAdvisors([]));
  }, [isCoordinator]);

  // Search waits until the user stops typing
  useEffect(() => {
    const timer = setTimeout(() => {
      if (searchInput.trim() !== query) updateParams({ query: searchInput.trim() });
    }, 300);
    return () => clearTimeout(timer);
  }, [searchInput]); // eslint-disable-line react-hooks/exhaustive-deps

  // Load whenever the search, filters or a decision change
  useEffect(() => {
    if (!isCoordinator) {
      setLoading(false);
      return;
    }

    let cancelled = false;

    async function load() {
      try {
        setLoading(true);
        setError("");
        const data = await getMandatoryRemovalRequestsForCoordinator(query, filters);
        if (!cancelled) setRequests(data.requests || []);
      } catch (err) {
        if (!cancelled) {
          setRequests([]);
          setError(errorMessage(err, "Failed to load removal requests. Please try again."));
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    }

    load();
    return () => {
      cancelled = true;
    };
  }, [searchParams, isCoordinator, reloadKey]); // eslint-disable-line react-hooks/exhaustive-deps

  function handleFilterChange(e) {
    updateParams({ [e.target.name]: e.target.value });
  }

  function clearFilters() {
    setSearchInput("");
    setSearchParams({}, { replace: true });
  }

  // Requirement 69: approve or reject with a response note
  async function handleDecision(request, decision) {
    const note = (notes[request._id] || "").trim();
    setDecisionError("");

    if (!note) {
      setDecisionError("Please write a response note before deciding.");
      return;
    }

    const studentName = request.student?.fullName || "this student";
    const approving = decision === "approved";

    const confirmed = await confirm({
      title: approving ? "Approve this removal?" : "Reject this removal?",
      message: approving
        ? `${request.courseCode} will be removed from ${studentName}'s mandatory courses and from any unprocessed draft schedule.`
        : `${request.courseCode} will stay a mandatory course for ${studentName}.`,
      confirmLabel: approving ? "Approve removal" : "Reject request",
      tone: approving ? undefined : "danger",
    });
    if (!confirmed) return;

    try {
      setDeciding(true);
      await decideMandatoryRemovalRequest(request._id, decision, note);
      toast.success(approving ? "Removal approved." : "Removal request rejected.");
      setNotes((prev) => {
        const next = { ...prev };
        delete next[request._id];
        return next;
      });
      setReloadKey((k) => k + 1);
    } catch (err) {
      setDecisionError(errorMessage(err, "Could not save the decision."));
    } finally {
      setDeciding(false);
    }
  }

  if (!isCoordinator) {
    return (
      <div className="page-container">
        <div className="page-header">
          <h1>Mandatory-Course Removal Requests</h1>
        </div>
        <p className="error-message">This page is only available to coordinators.</p>
      </div>
    );
  }

  const hasActiveFilters = Boolean(query) || FILTER_KEYS.some((key) => filters[key]);

  return (
    <div className="page-container">
      <div className="page-header">
        <h1>Mandatory-Course Removal Requests</h1>
        <p>Requests from advisors to remove a mandatory course from an advising student.</p>
      </div>

      <div className="filters-section">
        <div className="search-box">
          <input
            type="text"
            placeholder="Search by student ID (e.g. 64-12345), course code, or advisor name or GUC email..."
            value={searchInput}
            onChange={(e) => setSearchInput(e.target.value)}
          />
        </div>

        <div className="filter-grid">
          <select name="advisorId" value={filters.advisorId} onChange={handleFilterChange}>
            <option value="">All Advisors</option>
            {advisors.map((a) => (
              <option key={a._id} value={a._id}>
                {a.fullName}
              </option>
            ))}
          </select>

          <select name="status" value={filters.status} onChange={handleFilterChange}>
            <option value="">All Statuses</option>
            {STATUSES.map((s) => (
              <option key={s.value} value={s.value}>{s.label}</option>
            ))}
          </select>

          <label>
            Submitted from
            <input type="date" name="dateFrom" value={filters.dateFrom} onChange={handleFilterChange} />
          </label>

          <label>
            Submitted to
            <input type="date" name="dateTo" value={filters.dateTo} onChange={handleFilterChange} />
          </label>

          <button
            type="button"
            className="secondary-button"
            onClick={clearFilters}
            disabled={!hasActiveFilters}
          >
            Clear filters
          </button>
        </div>
      </div>

      {error ? (
        <p className="error-message">{error}</p>
      ) : (
        <div className="student-list-table">
          {!loading && (
            <p>
              Showing {requests.length} request{requests.length === 1 ? "" : "s"}
            </p>
          )}
          <table>
            <thead>
              <tr>
                <th>Student</th>
                <th>Course</th>
                <th>Reason Type</th>
                <th>Requesting Advisor</th>
                <th>Status</th>
                <th>Submitted</th>
                <th></th>
              </tr>
            </thead>
            <tbody>
              {loading ? (
                <tr>
                  <td colSpan="7" style={{ textAlign: "center" }}>Loading requests...</td>
                </tr>
              ) : requests.length === 0 ? (
                <tr>
                  <td colSpan="7" style={{ textAlign: "center" }}>
                    {hasActiveFilters
                      ? "No requests match your search or filters."
                      : "No mandatory-course removal requests yet."}
                  </td>
                </tr>
              ) : (
                requests.map((r) => (
                  <Fragment key={r._id}>
                    <tr>
                      <td>
                        {r.student?.fullName || "—"}
                        <br />
                        <small>{r.student?.studentId}</small>
                      </td>
                      <td>
                        {r.courseCode}
                        <br />
                        <small>{r.courseName}</small>
                      </td>
                      <td>{REASON_TYPES[r.reasonType] || r.reasonType}</td>
                      <td>{r.advisor?.fullName || "—"}</td>
                      <td>{statusLabel(r.status)}</td>
                      <td>{new Date(r.createdAt).toLocaleString()}</td>
                      <td>
                        <button
                          type="button"
                          className="secondary-button"
                          onClick={() => {
                            setDecisionError("");
                            setExpandedId(expandedId === r._id ? null : r._id);
                          }}
                        >
                          {expandedId === r._id ? "Hide" : "Details"}
                        </button>
                      </td>
                    </tr>

                    {/* Requirement 68: the details of the selected request */}
                    {expandedId === r._id && (
                      <tr>
                        <td colSpan="7">
                          <p>
                            <strong>Student:</strong> {r.student?.fullName} ({r.student?.studentId}) ·{" "}
                            {r.student?.major || "—"} · semester {r.student?.currentSemester ?? "—"} · GPA{" "}
                            {r.student?.gpa ?? "—"}
                          </p>
                          <p>
                            <strong>Course:</strong> {r.courseCode} – {r.courseName}
                          </p>
                          <p>
                            <strong>Requesting advisor:</strong> {r.advisor?.fullName} ({r.advisor?.email})
                          </p>
                          <p>
                            <strong>Reason type:</strong> {REASON_TYPES[r.reasonType] || r.reasonType}
                          </p>
                          {r.relatedCourseCode && (
                            <p>
                              <strong>Other course in the same term:</strong> {r.relatedCourseCode}
                            </p>
                          )}
                          <p>
                            <strong>Advisor's explanation:</strong> {r.reason}
                          </p>

                          {r.status !== "pending" && (
                            <p>
                              <strong>Decision:</strong> {statusLabel(r.status)}
                              {r.decidedBy?.fullName ? ` by ${r.decidedBy.fullName}` : ""}
                              {r.decidedAt ? ` on ${new Date(r.decidedAt).toLocaleString()}` : ""}
                              {r.decisionNote ? ` — ${r.decisionNote}` : ""}
                            </p>
                          )}

                          {/* Requirement 69: decision form, only while the request is pending */}
                          {r.status === "pending" && (
                            <div className="lookup-form" style={{ marginTop: "16px" }}>
                              <label htmlFor={`removal-note-${r._id}`}>Response note (required)</label>
                              <textarea
                                id={`removal-note-${r._id}`}
                                rows={3}
                                maxLength={1000}
                                value={notes[r._id] || ""}
                                onChange={(e) =>
                                  setNotes((prev) => ({ ...prev, [r._id]: e.target.value }))
                                }
                              />

                              {decisionError && (
                                <div className="assign-feedback error" style={{ marginTop: "8px" }}>
                                  {decisionError}
                                </div>
                              )}

                              <div className="lookup-row" style={{ marginTop: "12px" }}>
                                <button
                                  type="button"
                                  className="button primary"
                                  disabled={deciding}
                                  onClick={() => handleDecision(r, "approved")}
                                >
                                  Approve
                                </button>
                                <button
                                  type="button"
                                  className="button secondary"
                                  disabled={deciding}
                                  onClick={() => handleDecision(r, "rejected")}
                                >
                                  Reject
                                </button>
                              </div>
                            </div>
                          )}
                        </td>
                      </tr>
                    )}
                  </Fragment>
                ))
              )}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}

export default MandatoryRemovalRequests;
