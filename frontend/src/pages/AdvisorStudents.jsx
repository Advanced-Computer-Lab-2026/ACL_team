import { useEffect, useMemo, useState } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import { getAdvisorStudents, getAdvisorOptions } from "../services/advisingService";
import { useAuth } from "../context/useAuth.js";
import { ChevronDown, Eye, Search, SearchX, SlidersHorizontal, X } from "lucide-react";
import StudentCell from "../components/StudentCell.jsx";
import Pager, { usePaged } from "../components/Pager.jsx";

/*
 * Requirements 50, 51, 52, 53
 * Advisor: list, search and filter ALL advising students, then open one.
 * Search and filters live in the URL, so "Back to students" restores them.
 */

const FILTER_KEYS = ["advisorId", "major", "advisingReason", "scheduleStatus", "pendingRequestType"];

const ADVISING_REASONS = [
  { value: "probation", label: "Probation" },
  { value: "failedCourses", label: "More than two failed courses" },
  { value: "unattendedCourses", label: "Unattended courses" },
  { value: "undeclaredMajor", label: "Undeclared CS/DMET major" },
  { value: "transfer", label: "Transfer" },
];

const SCHEDULE_STATUSES = [
  "Not Started",
  "Draft",
  "Ready for Student Review",
  "Change Request Pending",
  "Pending Approval",
  "Awaiting Payment Choice",
  "Deferred to Next Installment",
  "Ready to Process",
  "Processed",
  "Reopened",
];

const PENDING_REQUEST_TYPES = [
  "Slot change",
  "Mandatory-course removal",
  "Extra hours",
  "Exit exam",
  "None",
];


function reasonLabel(value) {
  return ADVISING_REASONS.find((r) => r.value === value)?.label || value || "—";
}

function statusClass(status) {
  return String(status || "").toLowerCase().replace(/\s+/g, "-").replace(/_/g, "-");
}

function errorMessage(err, fallback) {
  return (
    err?.response?.data?.error?.message ||
    err?.response?.data?.message ||
    fallback
  );
}

function AdvisorStudents() {
  const navigate = useNavigate();
  const { user } = useAuth();
  const isAdvisor = user?.role === "advisor";
  const [searchParams, setSearchParams] = useSearchParams();

  const query = searchParams.get("query") || "";
  const filters = useMemo(
    () => Object.fromEntries(FILTER_KEYS.map((key) => [key, searchParams.get(key) || ""])),
    [searchParams]
  );

  const [searchInput, setSearchInput] = useState(query);
  const [students, setStudents] = useState([]);
  const [advisors, setAdvisors] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [showMore, setShowMore] = useState(false);
  // A page at a time; a new search or filter starts again at page 1
  const paged = usePaged(students, 10, students);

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
    if (!isAdvisor) return;
    getAdvisorOptions()
      .then((data) => setAdvisors(data.advisors || []))
      .catch(() => setAdvisors([]));
  }, [isAdvisor]);

  // Search waits until the user stops typing for a moment
  useEffect(() => {
    const timer = setTimeout(() => {
      if (searchInput.trim() !== query) updateParams({ query: searchInput.trim() });
    }, 300);
    return () => clearTimeout(timer);
  }, [searchInput]); // eslint-disable-line react-hooks/exhaustive-deps

  // Load students whenever the search or filters in the URL change
  useEffect(() => {
    if (!isAdvisor) {
      setLoading(false);
      return;
    }

    let cancelled = false;

    async function load() {
      try {
        setLoading(true);
        setError("");
        const data = await getAdvisorStudents(query, filters);
        if (!cancelled) setStudents(data.students || []);
      } catch (err) {
        if (!cancelled) {
          setStudents([]);
          setError(errorMessage(err, "Failed to load advising students. Please try again."));
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    }

    load();
    return () => {
      cancelled = true;
    };
  }, [searchParams, isAdvisor]); // eslint-disable-line react-hooks/exhaustive-deps

  function handleFilterChange(e) {
    updateParams({ [e.target.name]: e.target.value });
  }

  function clearFilters() {
    setSearchInput("");
    setSearchParams({}, { replace: true });
  }

  function openStudent(student) {
    const current = searchParams.toString();
    navigate(`/students/${student.studentId}`, {
      state: { backTo: `/advisor/students${current ? `?${current}` : ""}` },
    });
  }

  // Only advisors may use this page (Requirements 50-53)
  if (!isAdvisor) {
    return (
      <div className="page-container">
        <div className="page-heading">
          <div>
            <h1>Advising Students</h1>
          </div>
        </div>
        <p className="error-message">This page is only available to advisors.</p>
      </div>
    );
  }

  const hasActiveFilters = Boolean(query) || FILTER_KEYS.some((key) => filters[key]);

  return (
    <div className="student-directory-page">
      <div className="student-directory-header">
        <div>
          <p className="eyebrow">ADVISOR</p>
          <h1>Advising Students</h1>
          <p>All advising students, including students assigned to other advisors.</p>
        </div>

        {!loading && !error && (
          <div className="student-directory-count">
            {students.length} student{students.length === 1 ? "" : "s"}
          </div>
        )}
      </div>

      <form
        className="student-directory-filters"
        onSubmit={(event) => {
          event.preventDefault();
          updateParams({ query: searchInput.trim() });
        }}
      >
        <div className="search-row">
          <div className="search-field">
            <Search size={18} />
            <input
              type="text"
              value={searchInput}
              onChange={(e) => setSearchInput(e.target.value)}
              placeholder="Search by student ID, name, or GUC email..."
            />
          </div>

          <button type="submit">Search</button>

          <button type="button" onClick={() => setShowMore((value) => !value)} className="button secondary" aria-expanded={showMore}>
            <SlidersHorizontal size={16} />
            {showMore ? "Fewer filters" : "More filters"}
            <ChevronDown size={16} className={showMore ? "flip" : ""} />
          </button>

          {hasActiveFilters && (
            <button type="button" onClick={clearFilters} className="button secondary">
              <X size={16} /> Clear
            </button>
          )}
        </div>

        <div className="filter-grid">
          <select name="advisorId" value={filters.advisorId} onChange={handleFilterChange}>
            <option value="">All Advisors</option>
            <option value="me">Me – my assigned students</option>
            {advisors.map((a) => (
              <option key={a._id} value={a._id}>
                {a.fullName}
              </option>
            ))}
          </select>

          <select name="major" value={filters.major} onChange={handleFilterChange}>
            <option value="">All Majors</option>
            <option value="CS">Computer Science</option>
            <option value="DMET">DMET</option>
          </select>

          {showMore && (
            <>
              <select name="advisingReason" value={filters.advisingReason} onChange={handleFilterChange}>
                <option value="">All Advising Reasons</option>
                {ADVISING_REASONS.map((r) => (
                  <option key={r.value} value={r.value}>
                    {r.label}
                  </option>
                ))}
              </select>

              <select name="scheduleStatus" value={filters.scheduleStatus} onChange={handleFilterChange}>
                <option value="">All Schedule Statuses</option>
                {SCHEDULE_STATUSES.map((s) => (
                  <option key={s} value={s}>
                    {s}
                  </option>
                ))}
              </select>

              <select name="pendingRequestType" value={filters.pendingRequestType} onChange={handleFilterChange}>
                <option value="">All Pending Requests</option>
                {PENDING_REQUEST_TYPES.map((t) => (
                  <option key={t} value={t}>
                    {t}
                  </option>
                ))}
              </select>
            </>
          )}
        </div>
      </form>

      {error && <div className="student-directory-error">{error}</div>}

      {loading ? (
        <div className="student-directory-loading">Loading students...</div>
      ) : !error && students.length === 0 ? (
        <div className="student-directory-empty" role="status">
          <SearchX size={30} aria-hidden="true" />
          <strong>{hasActiveFilters ? "No advising students match these filters" : "No advising students found"}</strong>
          {hasActiveFilters && <p>Try a different search, or clear the filters to see everyone.</p>}
        </div>
      ) : (
        !error && (
          <div className="student-table-container">
            <table className="student-table">
              <thead>
                <tr>
                  <th>Student</th>
                  <th>Advising reason</th>
                  <th>Advisor</th>
                  <th>Workflow</th>
                  <th>
                    <span className="sr-only">Actions</span>
                  </th>
                </tr>
              </thead>

              <tbody>
                {paged.rows.map((student) => (
                  <tr key={student._id}>
                    <td>
                      <StudentCell student={student} showEmail />
                    </td>

                    <td>{reasonLabel(student.advisingReason)}</td>

                    <td>
                      {student.assignedAdvisor ? (
                        <div>
                          <div>{student.assignedAdvisor.fullName}</div>
                          {student.assignedAdvisor.email && <small>{student.assignedAdvisor.email}</small>}
                        </div>
                      ) : (
                        <span className="student-muted">Unassigned</span>
                      )}
                    </td>

                    <td>
                      <span className={`status-badge ${statusClass(student.workflowStatus)}`}>{student.workflowStatus || "—"}</span>
                      {student.blockingStep && <small className="student-step">Next: {student.blockingStep}</small>}
                      {student.lastUpdateTime && (
                        <small className="student-date">
                          Updated{" "}
                          {new Date(student.lastUpdateTime).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" })}
                        </small>
                      )}
                    </td>

                    <td>
                      <div className="row-actions">
                        <button
                          type="button"
                          className="icon-action"
                          title="View details"
                          aria-label={`View details of ${student.fullName}`}
                          onClick={() => openStudent(student)}
                        >
                          <Eye size={16} aria-hidden="true" />
                        </button>
                        <button type="button" className="button secondary" onClick={() => navigate(`/advising-schedules/${student.studentId}`)}>
                          Build schedule
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )
      )}

      {!loading && !error && <Pager paged={paged} noun="students" />}
    </div>
  );
}

export default AdvisorStudents;