import { useCallback, useEffect, useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";
import { CircleAlert, RefreshCw, Search, X } from "lucide-react";

import { getPendingWork } from "../services/pendingWorkService.js";
import Pager, { usePaged } from "../components/Pager.jsx";

// Requirement 122: where every student is stuck and who has to act next. Read only.
function PendingWork() {
  const navigate = useNavigate();

  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  // Each filter narrows the table; they combine. "" means no filter.
  const [filters, setFilters] = useState({ type: "", request: "", advisor: "" });
  const [onlyWaiting, setOnlyWaiting] = useState(false);
  const [search, setSearch] = useState("");

  const load = useCallback(async () => {
    setLoading(true);
    setError("");

    try {
      setData(await getPendingWork());
    } catch (err) {
      setError(err.response?.data?.error?.message || "The pending-work dashboard could not be loaded.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const rows = useMemo(() => {
    if (!data) return [];

    const needle = search.trim().toLowerCase();

    return data.rows.filter(
      (row) =>
        (!filters.type || row.studentType === filters.type) &&
        (!filters.request || row.requestType === filters.request) &&
        (!filters.advisor || (row.studentType === "advising" && (row.advisor?.id ?? "none") === filters.advisor)) &&
        (!onlyWaiting || row.awaitingAction) &&
        (!needle ||
          `${row.fullName} ${row.studentId} ${row.workflowStatus} ${row.requestType} ${row.advisor?.fullName ?? ""}`
            .toLowerCase()
            .includes(needle))
    );
  }, [data, filters, onlyWaiting, search]);

  // A page at a time; a new filter or search starts again at page 1
  const paged = usePaged(rows, 10, rows);

  // The choices of each filter
  const options = useMemo(() => {
    if (!data) return { type: [], request: [], advisor: [] };

    const entry = (value, label) => ({ value, label });

    return {
      type: data.byStudentType.map((g) => entry(g.type, g.label, g)),
      request: data.byRequestType.map((g) => entry(g.requestType, g.requestType, g)),
      advisor: data.byAdvisor.map((g) => entry(g.advisor?.id ?? "none", g.advisor?.fullName ?? "No advisor assigned", g)),
    };
  }, [data]);

  const activeFilters = Object.values(filters).filter(Boolean).length;
  const setOne = (key, value) => setFilters((current) => ({ ...current, [key]: value }));
  const clearFilters = () => setFilters({ type: "", request: "", advisor: "" });

  return (
    <div className="pw-page">
      <div className="page-heading">
        <div>
          <p className="eyebrow">Coordinator{data?.term ? ` · ${data.term.label}` : ""}</p>
          <h1>Pending work</h1>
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

      {data && (
        <>
          {/* 1. Requirement 122: the requests awaiting action, and who has to act */}
          <div className="pw-summary">
            <strong>
              {data.totals.awaitingAction} of {data.totals.students} students are awaiting action
            </strong>
          </div>

          {/* 2. Requirement 122: grouped by student type, request type and Advisor: three filters that combine */}
          <div className="pw-filterbar">
            {[
              ["type", "Student type", "All student types"],
              ["request", "Request type", "All request types"],
              ["advisor", "Advisor", "All advisors"],
            ].map(([key, label, all]) => (
              <label key={key}>
                <span>{label}</span>
                <select value={filters[key]} onChange={(e) => setOne(key, e.target.value)}>
                  <option value="">{all}</option>
                  {options[key].map((option) => (
                    <option key={option.value} value={option.value}>
                      {option.label}
                    </option>
                  ))}
                </select>
              </label>
            ))}

            {activeFilters > 0 && (
              <button type="button" className="pw-filter" onClick={clearFilters}>
                Clear filters <X size={14} />
              </button>
            )}
          </div>

          {/* 3. Requirement 122: every student's workflow status, blocking step and request awaiting action */}
          <section className="pw-table-card">
            <div className="pw-section-head">
              <div>
                <h2>All students</h2>
                <p>
                  {rows.length} of {data.rows.length}
                </p>
              </div>
            </div>

            <div className="pw-tools">
              <div className="search-field">
                <Search size={18} />
                <input
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="Search by name, ID, status, request or advisor..."
                  aria-label="Search students"
                />
              </div>

              <button type="button" className={`pw-toggle ${onlyWaiting ? "on" : ""}`} aria-pressed={onlyWaiting} onClick={() => setOnlyWaiting((v) => !v)}>
                Only awaiting action
              </button>

            </div>

            <div className="pw-table">
              <table>
                <thead>
                  <tr>
                    <th>Student</th>
                    <th>Workflow status</th>
                    <th>Awaiting action</th>
                    <th>Advisor</th>
                  </tr>
                </thead>
                <tbody>
                  {paged.rows.map((row) => (
                    <tr
                      key={row.id}
                      onClick={() => navigate(`/students/${row.studentId}`)}
                      tabIndex={0}
                      onKeyDown={(e) => e.key === "Enter" && navigate(`/students/${row.studentId}`)}
                    >
                      <td>
                        <div className="student-cell">
                          <span className="student-avatar">{(row.fullName || "?").slice(0, 1)}</span>
                          <div>
                            <div className="student-name">{row.fullName}</div>
                            <div className="student-email">
                              {row.studentId} · {row.studentType === "advising" ? "Advising" : "Normal"}
                            </div>
                          </div>
                        </div>
                      </td>
                      <td>
                        <span className={`pw-chip ${row.awaitingAction ? "waiting" : "done"}`}>{row.workflowStatus}</span>
                      </td>
                      <td>
                        {row.awaitingAction ? (
                          <>
                            <strong className="pw-request">{row.requestType}</strong>
                            <small className="pw-step">
                              {[row.blockingStep, row.waitingOn && `waiting on ${row.waitingOn}`].filter(Boolean).join(" · ")}
                            </small>
                          </>
                        ) : (
                          <span className="pw-none">None</span>
                        )}
                      </td>
                      <td>{row.advisor?.fullName ?? "—"}</td>
                    </tr>
                  ))}

                  {rows.length === 0 && (
                    <tr>
                      <td colSpan={4} className="pw-empty">
                        No students match.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>

            <Pager paged={paged} noun="students" />
          </section>

        </>
      )}

      {!data && loading && <p className="pw-empty">Loading pending work...</p>}
    </div>
  );
}

export default PendingWork;
