import { useCallback, useEffect, useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";
import { CircleAlert, Eye, RefreshCw, Search, X } from "lucide-react";

import { useAuth } from "../context/useAuth.js";
import { getStaffSlotChangeFilters, getStaffSlotChangeRequests } from "../services/staffSlotChangeService.js";
import Pager, { usePaged } from "../components/Pager.jsx";
import StudentCell from "../components/StudentCell.jsx";

const STATUSES = ["All", "Pending", "Approved", "Rejected", "Withdrawn"];

const EMPTY = { q: "", status: "", advisorId: "", courseId: "", from: "", to: "" };

const formatDate = (value) =>
  value
    ? new Date(value).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "Africa/Cairo" })
    : "—";

// Requirements 43-46: an Advisor's or Coordinator's list of slot-change requests
function StaffSlotChanges() {
  const { user } = useAuth();
  const navigate = useNavigate();
  const coordinator = user?.role === "coordinator";

  const [filters, setFilters] = useState(EMPTY);
  const [search, setSearch] = useState("");
  const [options, setOptions] = useState({ courses: [], advisors: [], withoutAdvisor: false });
  const [data, setData] = useState(null);
  // A page at a time; a new filter starts again at page 1
  const paged = usePaged(data?.requests ?? [], 10, data?.requests);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  const load = useCallback(async () => {
    setLoading(true);
    setError("");

    try {
      setData(await getStaffSlotChangeRequests(filters));
    } catch (err) {
      setError(err.response?.data?.message || "The requests could not be loaded.");
    } finally {
      setLoading(false);
    }
  }, [filters]);

  useEffect(() => {
    load();
  }, [load]);

  useEffect(() => {
    getStaffSlotChangeFilters()
      .then(setOptions)
      .catch(() => {});
  }, []);

  // The search box waits for a pause in typing
  useEffect(() => {
    const timer = setTimeout(() => setFilters((current) => (current.q === search ? current : { ...current, q: search })), 300);

    return () => clearTimeout(timer);
  }, [search]);

  const set = (name, value) => setFilters((current) => ({ ...current, [name]: value }));

  const active = useMemo(() => Object.entries(filters).some(([name, value]) => name !== "status" && value !== ""), [filters]);

  function clear() {
    setSearch("");
    setFilters((current) => ({ ...EMPTY, status: current.status }));
  }

  const counts = data?.counts ?? {};

  return (
    <div className="ss-page">
      <div className="page-heading">
        <div>
          <p className="eyebrow">{coordinator ? "Coordinator · all advising students" : "Advisor · your advising students"}</p>
          <h1>Slot-change requests</h1>
          <p className="page-description">Requests from advising students to change one lecture, tutorial or lab slot.</p>
        </div>

        <button type="button" className="button secondary" onClick={load} disabled={loading}>
          <RefreshCw size={16} className={loading ? "spin" : ""} /> Refresh
        </button>
      </div>

      {error && (
        <div className="error-card" role="alert">
          <CircleAlert size={20} />
          <div>
            <strong>Something went wrong</strong>
            <span>{error}</span>
          </div>
          <button type="button" className="button secondary" onClick={load}>
            Try again
          </button>
        </div>
      )}

      <section className="ss-tools">
        <div className="ss-tools-row">
          <div className="search-field">
            <Search size={18} />
            <input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search by student ID, student name or course code..."
              aria-label="Search requests"
            />
          </div>

          <div className="acad-switch" role="tablist" aria-label="Filter by status">
            {STATUSES.map((name) => {
              const value = name === "All" ? "" : name;

              return (
                <button
                  key={name}
                  type="button"
                  role="tab"
                  aria-selected={filters.status === value}
                  className={filters.status === value ? "active" : ""}
                  onClick={() => set("status", value)}
                >
                  {name} <span>{counts[name] ?? 0}</span>
                </button>
              );
            })}
          </div>
        </div>

        <div className="ss-tools-row ss-filters">
          {coordinator && (
            <label>
              Advisor
              <select value={filters.advisorId} onChange={(e) => set("advisorId", e.target.value)}>
                <option value="">All advisors</option>
                {options.advisors.map((advisor) => (
                  <option key={advisor.id} value={advisor.id}>
                    {advisor.fullName}
                  </option>
                ))}
                {options.withoutAdvisor && <option value="none">No advisor</option>}
              </select>
            </label>
          )}

          <label>
            Course
            <select value={filters.courseId} onChange={(e) => set("courseId", e.target.value)}>
              <option value="">All courses</option>
              {options.courses.map((course) => (
                <option key={course.id} value={course.id}>
                  {course.code} · {course.name}
                </option>
              ))}
            </select>
          </label>

          <label>
            Submitted from
            <input type="date" value={filters.from} max={filters.to || undefined} onChange={(e) => set("from", e.target.value)} />
          </label>

          <label>
            Submitted to
            <input type="date" value={filters.to} min={filters.from || undefined} onChange={(e) => set("to", e.target.value)} />
          </label>

          {active && (
            <button type="button" className="ss-clear" onClick={clear}>
              <X size={15} /> Clear filters
            </button>
          )}
        </div>
      </section>

      <section className="ss-results">
        <div className="student-table-container">
          <table className="student-table">
            <thead>
              <tr>
                <th>Student</th>
                <th>Course</th>
                <th>Current slot</th>
                <th>Status</th>
                <th className="actions-col">
                  <span className="sr-only">Actions</span>
                </th>
              </tr>
            </thead>

            <tbody>
              {paged.rows.map((request) => (
                <tr
                  key={request.id}
                  tabIndex={0}
                  onClick={() => navigate(`/slot-change-requests/${request.id}`)}
                  onKeyDown={(e) => e.key === "Enter" && navigate(`/slot-change-requests/${request.id}`)}
                >
                  <td>
                    <StudentCell student={request.student} />
                    {coordinator && request.advisor && <small className="student-date">Advisor: {request.advisor.fullName}</small>}
                  </td>

                  <td>
                    <strong>{request.course?.code}</strong> <span className="pw-chip neutral">{request.slotType}</span>
                    <div className="student-email">{request.course?.name}</div>
                  </td>

                  <td>
                    {request.currentSlot ? (
                      <>
                        {request.currentSlot.day} {request.currentSlot.startTime}
                        <div className="student-email">
                          Group {request.currentSlot.groupNumber} · {request.currentSlot.room}
                        </div>
                      </>
                    ) : (
                      "—"
                    )}
                  </td>

                  <td>
                    <span className={`sc-status ${request.status.toLowerCase()}`}>{request.status}</span>
                    <small className="student-date">Submitted {formatDate(request.submittedAt)}</small>
                  </td>

                  <td className="actions-col">
                    <button
                      type="button"
                      className="icon-action"
                      title="View request"
                      aria-label={`View the request of ${request.student?.fullName}`}
                      onClick={(e) => {
                        e.stopPropagation();
                        navigate(`/slot-change-requests/${request.id}`);
                      }}
                    >
                      <Eye size={16} aria-hidden="true" />
                    </button>
                  </td>
                </tr>
              ))}

              {data && data.requests.length === 0 && (
                <tr>
                  <td colSpan={5} className="pw-empty">
                    {counts.All === 0 && !active && !filters.status
                      ? "No slot-change requests have been sent yet."
                      : "No requests match your search or filters."}
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>

        <Pager paged={paged} noun="requests" />
      </section>

      {!data && loading && <p className="pw-empty">Loading requests...</p>}
    </div>
  );
}

export default StaffSlotChanges;
