import { useCallback, useEffect, useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";
import { CircleAlert, RefreshCw, Search, X } from "lucide-react";

import { getPendingWork } from "../services/pendingWorkService.js";
import Pager, { usePaged } from "../components/Pager.jsx";

const GROUPS = [
  { id: "type", label: "Student type" },
  { id: "request", label: "Request type" },
  { id: "advisor", label: "Advisor" },
];

// Each group card is also a filter: pressing it highlights it and filters the table below
function GroupCard({ title, total, awaiting, selected, onToggle }) {
  return (
    <button type="button" className={`pw-group pw-group-mini${selected ? " selected" : ""}`} aria-pressed={selected} onClick={onToggle}>
      <strong>{title}</strong>
      <span>
        {total} {total === 1 ? "student" : "students"}
      </span>
      <em className={awaiting ? "warn" : "ok"}>{awaiting ? `${awaiting} waiting` : "All clear"}</em>
    </button>
  );
}

// Requirement 122: where every student is stuck and who has to act next. Read only.
function PendingWork() {
  const navigate = useNavigate();

  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  const [group, setGroup] = useState("type");
  const [filter, setFilter] = useState(null); // { key, label, test(row) }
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
        (!filter || filter.test(row)) &&
        (!onlyWaiting || row.awaitingAction) &&
        (!needle ||
          `${row.fullName} ${row.studentId} ${row.workflowStatus} ${row.requestType} ${row.advisor?.fullName ?? ""}`
            .toLowerCase()
            .includes(needle))
    );
  }, [data, filter, onlyWaiting, search]);

  // A page at a time; a new filter or search starts again at page 1
  const paged = usePaged(rows, 10, rows);

  const waitingByOwner = useMemo(() => {
    if (!data) return [];

    const counts = new Map();

    for (const row of data.rows) {
      if (row.awaitingAction && row.waitingOn) counts.set(row.waitingOn, (counts.get(row.waitingOn) ?? 0) + 1);
    }

    return [...counts.entries()].sort((a, b) => b[1] - a[1]);
  }, [data]);

  const cards = useMemo(() => {
    if (!data) return [];

    if (group === "type") {
      return data.byStudentType.map((g) => ({
        key: `type:${g.type}`,
        title: g.label,
        subtitle: `${g.total} student${g.total === 1 ? "" : "s"}`,
        total: g.total,
        awaiting: g.awaiting,
        statuses: g.statuses,
        test: (r) => r.studentType === g.type,
      }));
    }

    if (group === "request") {
      return data.byRequestType.map((g) => ({
        key: `request:${g.requestType}`,
        title: g.requestType,
        subtitle: `${g.total} student${g.total === 1 ? "" : "s"}`,
        total: g.total,
        awaiting: g.awaiting,
        statuses: g.statuses,
        waitingOn: g.waitingOn,
        test: (r) => r.requestType === g.requestType,
      }));
    }

    return data.byAdvisor.map((g) => ({
      key: `advisor:${g.advisor?.id ?? "none"}`,
      title: g.advisor?.fullName ?? "No advisor assigned",
      subtitle: g.advisor?.email ?? `${g.total} advising student${g.total === 1 ? "" : "s"}`,
      total: g.total,
      awaiting: g.awaiting,
      statuses: g.statuses,
      test: (r) => r.studentType === "advising" && (r.advisor?.id ?? "none") === (g.advisor?.id ?? "none"),
    }));
  }, [data, group]);

  function toggleCard(card) {
    // Pressing the selected card again clears the filter
    setFilter((current) => (current?.key === card.key ? null : { key: card.key, label: card.title, test: card.test }));
  }

  function chooseGroup(id) {
    setGroup(id);
    setFilter(null);
  }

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

            {waitingByOwner.map(([owner, count]) => {
              const key = `owner:${owner}`;
              const selected = filter?.key === key;

              return (
                <button
                  key={owner}
                  type="button"
                  aria-pressed={selected}
                  className={`pw-owner${selected ? " selected" : ""}`}
                  onClick={() => setFilter(selected ? null : { key, label: `Waiting on ${owner}`, test: (r) => r.awaitingAction && r.waitingOn === owner })}
                >
                  {owner} <b>{count}</b>
                </button>
              );
            })}
          </div>

          {/* 2. Requirement 122: grouped by student type, request type and Advisor */}
          <section className="pw-section">
            <div className="pw-section-head">
              <div>
                <h2>Group by</h2>
              </div>

              <div className="acad-switch" role="tablist" aria-label="Group by">
                {GROUPS.map((item) => (
                  <button
                    key={item.id}
                    type="button"
                    role="tab"
                    aria-selected={group === item.id}
                    className={group === item.id ? "active" : ""}
                    onClick={() => chooseGroup(item.id)}
                  >
                    {item.label}
                  </button>
                ))}
              </div>
            </div>

            <div className="pw-groups">
              {cards.map((card) => (
                <GroupCard key={card.key} {...card} selected={filter?.key === card.key} onToggle={() => toggleCard(card)} />
              ))}

              {cards.length === 0 && <p className="pw-empty">Nothing to group yet.</p>}
            </div>
          </section>

          {/* 3. Requirement 122: every student's workflow status, blocking step and request awaiting action */}
          <section className="pw-table-card">
            <div className="pw-section-head">
              <div>
                <h2>All students</h2>
                <p>
                  {rows.length} of {data.rows.length}
                  {filter ? ` · ${filter.label}` : ""}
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

              {filter && (
                <button type="button" className="pw-filter" onClick={() => setFilter(null)}>
                  {filter.label} <X size={14} />
                </button>
              )}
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
