import { useCallback, useEffect, useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";
import { CircleAlert, CircleCheck, Clock3, Hourglass, RefreshCw, Search, Users, X } from "lucide-react";

import { getPendingWork } from "../services/pendingWorkService.js";
import Pager, { usePaged } from "../components/Pager.jsx";

const GROUPS = [
  { id: "type", label: "Student type" },
  { id: "request", label: "Request type" },
  { id: "advisor", label: "Advisor" },
];

const DAY = 24 * 60 * 60 * 1000;

const formatDate = (value) =>
  value
    ? new Date(value).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "Africa/Cairo" })
    : "—";

function Tile({ icon: Icon, tone, label, value, hint }) {
  return (
    <div className="pw-tile">
      <span className={tone}>
        <Icon size={22} />
      </span>

      <div>
        <small>{label}</small>
        <strong>{value}</strong>
        <em>{hint}</em>
      </div>
    </div>
  );
}

// Each group card is also a filter: pressing it highlights it and filters the table below
function GroupCard({ title, subtitle, total, awaiting, statuses, waitingOn, selected, onToggle }) {
  return (
    <button type="button" className={`pw-group${selected ? " selected" : ""}`} aria-pressed={selected} onClick={onToggle}>
      <header>
        <div>
          <h3>{title}</h3>
          {subtitle && <small>{subtitle}</small>}
        </div>

        <span className={`pw-badge ${awaiting ? "warn" : "ok"}`}>{awaiting ? `${awaiting} waiting` : "All clear"}</span>
      </header>

      <div className="pw-bar" aria-hidden="true">
        <i style={{ width: total ? `${((total - awaiting) / total) * 100}%` : "0%" }} />
      </div>

      <ul>
        {statuses.map((item) => (
          <li key={item.status}>
            <span className={`pw-dot ${item.awaiting ? "warn" : "ok"}`} />
            <span>{item.status}</span>
            <strong>{item.count}</strong>
          </li>
        ))}
      </ul>

      {waitingOn?.length > 0 && <footer>Waiting on {waitingOn.join(", ")}</footer>}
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

  // The longest anyone has been waiting
  const longestWait = useMemo(() => {
    if (!data) return null;

    const times = data.rows
      .filter((r) => r.awaitingAction && r.lastUpdateTime)
      .map((r) => new Date(r.lastUpdateTime).getTime());

    return times.length ? Math.max(0, Math.floor((Date.now() - Math.min(...times)) / DAY)) : null;
  }, [data]);

  // Every status across all students, ranked, with the share of the biggest one
  const workload = useMemo(() => {
    if (!data) return [];

    const counts = new Map();

    for (const row of data.rows) {
      const entry = counts.get(row.workflowStatus) ?? { count: 0, awaiting: row.awaitingAction };
      entry.count += 1;
      counts.set(row.workflowStatus, entry);
    }

    return [...counts.entries()]
      .map(([status, entry]) => ({ status, ...entry }))
      .sort((a, b) => b.count - a.count || a.status.localeCompare(b.status));
  }, [data]);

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
          <p className="page-description">Where every student is stuck, and who has to act next.</p>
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
          <section className="pw-workload pw-awaiting">
            <header>
              <div>
                <h2>
                  {data.totals.awaitingAction} of {data.totals.students} students have a request awaiting action
                </h2>
                <p>Press a role to list only the students waiting on it.</p>
              </div>

              {waitingByOwner.length > 0 && (
                <div className="pw-owners">
                  {waitingByOwner.map(([owner, count]) => {
                    const key = `owner:${owner}`;
                    const selected = filter?.key === key;

                    return (
                      <button
                        key={owner}
                        type="button"
                        aria-pressed={selected}
                        className={selected ? "selected" : ""}
                        onClick={() =>
                          setFilter(selected ? null : { key, label: `Waiting on ${owner}`, test: (r) => r.awaitingAction && r.waitingOn === owner })
                        }
                      >
                        Waiting on {owner} <strong>{count}</strong>
                      </button>
                    );
                  })}
                </div>
              )}
            </header>
          </section>

          {/* 2. Requirement 122: grouped by student type, request type and Advisor */}
          <section className="pw-section">
            <div className="pw-section-head">
              <div>
                <h2>Grouped by {GROUPS.find((g) => g.id === group)?.label.toLowerCase()}</h2>
                <p>Each card shows the workflow statuses in that group. Press a card to see only those students below.</p>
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
                <h2>Every student</h2>
                <p>
                  {rows.length} of {data.rows.length}
                  {filter ? ` · ${filter.label}` : ""} · students waiting longest come first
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
                    <th>Blocking step</th>
                    <th>Request awaiting action</th>
                    <th>Advisor</th>
                    <th>Last update</th>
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
                      <td className="pw-blocking">{row.awaitingAction && row.blockingStep ? row.blockingStep : "—"}</td>
                      <td>
                        {row.awaitingAction ? (
                          <>
                            <strong className="pw-request">{row.requestType}</strong>
                            {row.waitingOn && <small className="pw-step">Waiting on {row.waitingOn}</small>}
                          </>
                        ) : (
                          <span className="pw-none">None</span>
                        )}
                      </td>
                      <td>{row.advisor?.fullName ?? "—"}</td>
                      <td className="pw-muted">{formatDate(row.lastUpdateTime)}</td>
                    </tr>
                  ))}

                  {rows.length === 0 && (
                    <tr>
                      <td colSpan={6} className="pw-empty">
                        No students match.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>

            <Pager paged={paged} noun="students" />
          </section>

          {/* 4. Extra context, not required: folded away under the required information */}
          <details className="pw-more">
            <summary>
              <span>More insights</span>
              <small>Totals, longest wait and the full status breakdown</small>
            </summary>

            <div className="pw-tiles">
              <Tile icon={Users} tone="pw-ico" label="Students" value={data.totals.students} hint={`${data.totals.normal} normal · ${data.totals.advising} advising`} />
              <Tile icon={Clock3} tone="pw-ico" label="Awaiting action" value={data.totals.awaitingAction} hint="need an action" />
              <Tile icon={CircleCheck} tone="pw-ico" label="Up to date" value={data.totals.upToDate} hint="nothing pending" />
              <Tile
                icon={Hourglass}
                tone="pw-ico"
                label="Longest wait"
                value={longestWait === null ? "—" : `${longestWait} day${longestWait === 1 ? "" : "s"}`}
                hint="since the last update"
              />
            </div>

            <section className="pw-workload">
              <header>
                <div>
                  <h2>Status breakdown</h2>
                  <p>How the {data.totals.students} students are spread across the workflow.</p>
                </div>
              </header>

              <ul className="pw-ranks">
                {workload.map((item) => (
                  <li key={item.status} className={item.awaiting ? "waiting" : "done"}>
                    <span className="pw-rank-name">{item.status}</span>

                    <span className="pw-rank-track" aria-hidden="true">
                      <i style={{ width: `${(item.count / workload[0].count) * 100}%` }} />
                    </span>

                    <strong>{item.count}</strong>
                  </li>
                ))}
              </ul>
            </section>
          </details>
        </>
      )}

      {!data && loading && <p className="pw-empty">Loading pending work...</p>}
    </div>
  );
}

export default PendingWork;
