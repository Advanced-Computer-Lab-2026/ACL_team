import { useEffect, useMemo, useState } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import { getAdvisorStudents, getAdvisorOptions } from "../services/advisingService";
import { useAuth } from "../context/useAuth.js";
import ExplainedButton from "../components/ExplainedButton.jsx";
import "../styles/advisor-students.css";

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
    navigate(`/students/${student._id}/advising`, {
      state: { backTo: `/advisor/students${current ? `?${current}` : ""}` },
    });
  }

  // Only advisors may use this page (Requirements 50-53)
  if (!isAdvisor) {
    return (
      <div className="page-container">
        <div className="page-header">
          <h1>Advising Students</h1>
        </div>
        <p className="error-message">This page is only available to advisors.</p>
      </div>
    );
  }

  const hasActiveFilters = Boolean(query) || FILTER_KEYS.some((key) => filters[key]);

  return (
    <div className="page-container advisor-students-page">
      <div className="page-header">
        <h1>Advising Students</h1>
        <p>All advising students, including students assigned to other advisors.</p>
      </div>

      <div className="filters-section">
        <div className="search-box">
          <input
            type="text"
            placeholder="Search by student ID (e.g. 64-12345), full name or GUC email..."
            value={searchInput}
            onChange={(e) => setSearchInput(e.target.value)}
          />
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
            <option value="CS">CS</option>
            <option value="DMET">DMET</option>
          </select>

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

          <select
            name="pendingRequestType"
            value={filters.pendingRequestType}
            onChange={handleFilterChange}
          >
            <option value="">All Pending Requests</option>
            {PENDING_REQUEST_TYPES.map((t) => (
              <option key={t} value={t}>
                {t}
              </option>
            ))}
          </select>

          <ExplainedButton
            className="secondary-button"
            onClick={clearFilters}
            disabledReason={hasActiveFilters ? null : "No search or filter is applied, so there is nothing to clear."}
            warningTitle="Nothing to clear"
          >
            Clear filters
          </ExplainedButton>
        </div>
      </div>

      {error ? (
        <p className="error-message">{error}</p>
      ) : (
        <div className="student-list-table">
          {!loading && (
            <p>
              Showing {students.length} advising student{students.length === 1 ? "" : "s"}
            </p>
          )}
          <table>
            <thead>
              <tr>
                <th>Student ID</th>
                <th>Full Name</th>
                <th>GUC Email</th>
                <th>Major</th>
                <th>Semester</th>
                <th>Advising Reason</th>
                <th>Assigned Advisor</th>
                <th>Workflow Status</th>
                <th>Blocking Step</th>
                <th>Last Update</th>
                <th className="actions-cell">Actions</th>
              </tr>
            </thead>
            <tbody>
              {loading ? (
                <tr>
                  <td colSpan="11" style={{ textAlign: "center" }}>
                    Loading students...
                  </td>
                </tr>
              ) : students.length === 0 ? (
                <tr>
                  <td colSpan="11" style={{ textAlign: "center" }}>
                    {hasActiveFilters
                      ? "No advising students match your search or filters."
                      : "No advising students found."}
                  </td>
                </tr>
              ) : (
                students.map((student) => (
                  <tr key={student._id}>
                    <td>{student.studentId}</td>
                    <td>{student.fullName}</td>
                    <td>{student.email}</td>
                    <td>{student.major || "—"}</td>
                    <td>{student.currentSemester ?? "—"}</td>
                    <td>{reasonLabel(student.advisingReason)}</td>
                    <td>{student.assignedAdvisor?.fullName || "Unassigned"}</td>
                    <td>{student.workflowStatus || "—"}</td>
                    <td>{student.blockingStep || "—"}</td>
                    <td>
                      {student.lastUpdateTime
                        ? new Date(student.lastUpdateTime).toLocaleString()
                        : "—"}
                    </td>
                    <td className="actions-cell">
                      <div className="row-actions">
                        <button
                          type="button"
                          className="secondary-button"
                          onClick={() => openStudent(student)}
                        >
                          View Details
                        </button>
                        <button
                          type="button"
                          className="secondary-button"
                          onClick={() => navigate(`/advising-schedules/${student.studentId}`)}
                        >
                          Build schedule
                        </button>
                      </div>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}

export default AdvisorStudents;