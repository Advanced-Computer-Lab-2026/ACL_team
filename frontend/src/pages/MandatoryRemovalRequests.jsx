import { useEffect, useMemo, useState } from "react";
import { Eye, Search, SearchX, X } from "lucide-react";
import { Badge, DetailSection, Facts, RequestDetailPage, longDate, shortDate } from "../components/RequestDetailDialog.jsx";
import { useLocation, useNavigate, useParams, useSearchParams } from "react-router-dom";
import {
  getMandatoryRemovalRequestsForCoordinator,
  decideMandatoryRemovalRequest,
  getAdvisors,
} from "../services/advisingService";
import { useConfirm, useToast } from "../components/feedbackContext.js";
import { useAuth } from "../context/useAuth.js";
import Pager, { usePaged } from "../components/Pager.jsx";

/*
 * Requirements 65, 66, 67, 68, 69
 * Coordinator: list, search, filter and open mandatory-course removal requests,
 * then approve or reject a pending request with a response note.
 * Search and filters live in the URL, so a refresh keeps them.
 */

const FILTER_KEYS = ["advisorId", "status", "submittedOn"];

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

const STATUS_TONES = { pending: "warn", approved: "good", rejected: "bad" };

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
  // The details open as their own page at <list path>/<request id>; the list keeps its search and filters
  const { requestId } = useParams();
  const navigate = useNavigate();
  const location = useLocation();
  const listPath = requestId ? location.pathname.slice(0, location.pathname.lastIndexOf("/")) : location.pathname;
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  // Requirement 69: response notes (one draft per request) and decision state
  const [notes, setNotes] = useState({});
  const [deciding, setDeciding] = useState(false);
  const [decisionError, setDecisionError] = useState("");
  const [reloadKey, setReloadKey] = useState(0);
  // A page at a time; a new search or filter starts again at page 1
  const paged = usePaged(requests, 10, requests);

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
        // The details page looks the request up without the list's filters, so a decision never hides it
        const data = requestId ? await getMandatoryRemovalRequestsForCoordinator("", {}) : await getMandatoryRemovalRequestsForCoordinator(query, filters);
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
  }, [searchParams, isCoordinator, reloadKey, requestId]); // eslint-disable-line react-hooks/exhaustive-deps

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
      tone: approving ? "approve" : "danger",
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
      <div className="student-directory-page">
        <div className="student-directory-header">
          <div>
            <h1>Mandatory-Course Removal Requests</h1>
          </div>
        </div>
        <div className="student-directory-error">This page is only available to coordinators.</div>
      </div>
    );
  }

  const hasActiveFilters = Boolean(query) || FILTER_KEYS.some((key) => filters[key]);
  const selected = requests.find((r) => r._id === requestId) || null;

  function handleSearch(e) {
    e.preventDefault();
    if (searchInput.trim() !== query) updateParams({ query: searchInput.trim() });
  }

  return (
    <div className="student-directory-page">
      {!requestId && (
      <>
      <div className="student-directory-header">
        <div>
          <p className="eyebrow">COORDINATOR</p>
          <h1>Mandatory-Course Removal Requests</h1>
          <p>Requests from advisors to remove a mandatory course from an advising student.</p>
        </div>

        <div className="student-directory-count">
          {requests.length} request{requests.length === 1 ? "" : "s"}
        </div>
      </div>

      <form className="student-directory-filters" onSubmit={handleSearch}>
        <div className="search-row">
          <div className="search-field">
            <Search size={18} />
            <input
              type="text"
              placeholder="Search by student ID, course code, or advisor name or GUC email..."
              value={searchInput}
              onChange={(e) => setSearchInput(e.target.value)}
            />
          </div>

          <button type="submit">Search</button>

          {hasActiveFilters && (
            <button type="button" onClick={clearFilters} className="button secondary">
              <X size={16} /> Clear
            </button>
          )}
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

          <label className="rq-date-filter">
            <span>Submission date</span>
            <input type="date" name="submittedOn" value={filters.submittedOn} onChange={handleFilterChange} />
          </label>
        </div>
      </form>

      {error && <div className="student-directory-error">{error}</div>}

      {loading ? (
        <div className="student-directory-loading">Loading requests...</div>
      ) : !error && requests.length === 0 ? (
        <div className="student-directory-empty" role="status">
          <SearchX size={30} aria-hidden="true" />
          <strong>{hasActiveFilters ? "No requests match these filters" : "No mandatory-course removal requests yet"}</strong>
          {hasActiveFilters && <p>Try a different search, or clear the filters to see everything.</p>}
        </div>
      ) : (
        !error && (
          <>
            <div className="student-table-container">
              <table className="student-table">
                <thead>
                  <tr>
                    <th>Student</th>
                    <th>Course</th>
                    <th>Requesting advisor</th>
                    <th>Status</th>
                    <th>Submitted</th>
                    <th>
                      <span className="sr-only">Action</span>
                    </th>
                  </tr>
                </thead>

                <tbody>
                  {paged.rows.map((r) => (
                    <tr key={r._id}>
                      <td>
                        <div className="student-cell">
                          <span className="student-avatar">{(r.student?.fullName || "?").slice(0, 1)}</span>
                          <div>
                            <div className="student-name">{r.student?.fullName || "—"}</div>
                            <div className="student-email">{r.student?.studentId}</div>
                          </div>
                        </div>
                      </td>

                      <td>
                        <div>
                          <strong>{r.courseCode}</strong>
                          {r.courseName ? ` · ${r.courseName}` : ""}
                        </div>
                        <small>{REASON_TYPES[r.reasonType] || r.reasonType}</small>
                      </td>

                      <td>{r.advisor?.fullName || <span className="student-muted">—</span>}</td>

                      <td>
                        <Badge tone={STATUS_TONES[r.status] || "muted"}>{statusLabel(r.status)}</Badge>
                      </td>

                      <td>{shortDate(r.createdAt)}</td>

                      <td>
                        <button
                          type="button"
                          className="icon-action"
                          title="View details"
                          aria-label="View details"
                          onClick={() => {
                            setDecisionError("");
                            navigate(`${listPath}/${r._id}${location.search}`);
                          }}
                        >
                          <Eye size={16} aria-hidden="true" />
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            <Pager paged={paged} noun="requests" />
          </>
        )
      )}

      </>
      )}

      {/* The details page */}
      {requestId && (
        error ? (
          <div className="student-directory-error">{error}</div>
        ) : !selected ? (
          <div className="student-directory-loading">{loading ? "Loading the request..." : "This request could not be found."}</div>
        ) : (
        <RequestDetailPage
          title="Mandatory-course removal request"
          badge={<Badge tone={STATUS_TONES[selected.status] || "muted"}>{statusLabel(selected.status)}</Badge>}
        >
          <div className="rq-grid">
            <DetailSection title="Student">
              <Facts
                items={[
                  ["Name", selected.student?.fullName],
                  ["Student ID", selected.student?.studentId],
                  ["Major", selected.student?.major],
                  ["Semester", selected.student?.currentSemester],
                  ["GPA", selected.student?.gpa],
                ]}
              />
            </DetailSection>

            <DetailSection title="Request">
              <Facts
                items={[
                  ["Course", `${selected.courseCode}${selected.courseName ? ` – ${selected.courseName}` : ""}`],
                  ["Reason type", REASON_TYPES[selected.reasonType] || selected.reasonType],
                  ["Requesting advisor", selected.advisor?.fullName],
                  ["Advisor email", selected.advisor?.email],
                  ["Submitted", longDate(selected.createdAt)],
                ]}
              />
            </DetailSection>
          </div>

          <DetailSection title="Advisor's explanation" wide>
            <blockquote className="rq-quote">{selected.reason || "No explanation was given."}</blockquote>
          </DetailSection>

          {selected.status !== "pending" && (
            <DetailSection
              title="Decision"
              badge={<Badge tone={STATUS_TONES[selected.status] || "muted"}>{statusLabel(selected.status)}</Badge>}
              wide
            >
              <Facts
                items={[
                  ["Decided by", selected.decidedBy?.fullName],
                  ["Decided on", longDate(selected.decidedAt)],
                  ["Response note", selected.decisionNote],
                ]}
              />
            </DetailSection>
          )}

          {/* Requirement 69: decision form, only while the request is pending */}
          {selected.status === "pending" && (
            <DetailSection title="Your decision" wide>
              <div className="rq-decision">
                <label htmlFor={`removal-note-${selected._id}`}>Response note (required)</label>
                <textarea
                  id={`removal-note-${selected._id}`}
                  rows={3}
                  maxLength={1000}
                  placeholder="Explain your decision to the advisor"
                  value={notes[selected._id] || ""}
                  onChange={(e) => setNotes((prev) => ({ ...prev, [selected._id]: e.target.value }))}
                />

                {decisionError && <div className="assign-feedback error">{decisionError}</div>}

                <div className="rq-actions">
                  <button type="button" className="button approve" disabled={deciding} onClick={() => handleDecision(selected, "approved")}>
                    Approve
                  </button>
                  <button type="button" className="button reject" disabled={deciding} onClick={() => handleDecision(selected, "rejected")}>
                    Reject
                  </button>
                </div>
              </div>
            </DetailSection>
          )}
        </RequestDetailPage>
        )
      )}
    </div>
  );
}

export default MandatoryRemovalRequests;
