import { useCallback, useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import { CircleAlert, RefreshCw, Search, X } from "lucide-react";

import { PlanStatus, errorText, formatDate } from "../components/GraduationPlanParts.jsx";
import { getSubmittedPlanFilters, getSubmittedPlans } from "../services/graduationPlanService.js";
import "../styles/graduation-plans.css";
import Pager, { usePaged } from "../components/Pager.jsx";

/*
| Member 7 - Coordinator: submitted graduation plans
|   Req 110  view submitted plans and their statuses (private drafts never appear)
|   Req 111  filter by status, Advisor and submission date
|   Req 112  search by student ID or Advisor name / GUC email
*/

const EMPTY_FILTERS = { status: "", advisorId: "", from: "", to: "" };
const STATUSES = ["", "Submitted", "Accepted"];

function GraduationPlanReview() {
  const navigate = useNavigate();

  const [filters, setFilters] = useState(EMPTY_FILTERS);
  const [search, setSearch] = useState("");
  const [query, setQuery] = useState("");
  const [advisors, setAdvisors] = useState([]);
  const [plans, setPlans] = useState(null);
  // A page at a time; a new filter starts again at page 1
  const paged = usePaged(plans ?? [], 10, plans);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  // Search after the user stops typing for a moment
  useEffect(() => {
    const timer = setTimeout(() => setQuery(search.trim()), 300);
    return () => clearTimeout(timer);
  }, [search]);

  useEffect(() => {
    getSubmittedPlanFilters()
      .then((options) => setAdvisors(options.advisors ?? []))
      .catch(() => setAdvisors([]));
  }, []);

  const load = useCallback(async () => {
    setLoading(true);
    setError("");

    try {
      setPlans(await getSubmittedPlans({ ...filters, q: query }));
    } catch (err) {
      setError(errorText(err, "The submitted plans could not be loaded."));
    } finally {
      setLoading(false);
    }
  }, [filters, query]);

  useEffect(() => {
    load();
  }, [load]);

  const set = (key, value) => setFilters((current) => ({ ...current, [key]: value }));
  const active = Object.values(filters).some(Boolean) || Boolean(search);
  const clear = () => {
    setFilters(EMPTY_FILTERS);
    setSearch("");
  };

  const open = (plan) => navigate(`/graduation-plans/review/${plan.id}`);

  return (
    <div className="gp-page">
      <div className="page-heading">
        <div>
          <p className="eyebrow">Coordinator</p>
          <h1>Graduation plans</h1>
          <p className="page-description">
            Plans submitted by advisors. Open one to accept or reject it. Advisors' private drafts are not shown.
          </p>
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

      <section className="gp-card">
        <div className="search-field">
          <Search size={18} />
          <input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search by student ID, or advisor name or GUC email..."
            aria-label="Search submitted plans"
          />
        </div>

        <div className="gp-filters">
          <label>
            Status
            <select value={filters.status} onChange={(e) => set("status", e.target.value)}>
              {STATUSES.map((status) => (
                <option key={status || "all"} value={status}>
                  {status || "All statuses"}
                </option>
              ))}
            </select>
          </label>

          <label>
            Advisor
            <select value={filters.advisorId} onChange={(e) => set("advisorId", e.target.value)}>
              <option value="">All advisors</option>
              {advisors.map((advisor) => (
                <option key={advisor.id} value={advisor.id}>
                  {advisor.fullName}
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
            <button type="button" className="button secondary" onClick={clear}>
              <X size={15} /> Clear
            </button>
          )}
        </div>

        <div className="gp-table">
          <table>
            <thead>
              <tr>
                <th>Student</th>
                <th>Advisor</th>
                <th>Status</th>
                <th>Courses</th>
                <th>Submitted</th>
              </tr>
            </thead>
            <tbody>
              {paged.rows.map((plan) => (
                <tr key={plan.id} tabIndex={0} onClick={() => open(plan)} onKeyDown={(e) => e.key === "Enter" && open(plan)}>
                  <td>
                    <strong>{plan.student?.fullName}</strong>
                    <div className="gp-muted">{plan.student?.studentId}</div>
                  </td>
                  <td>
                    {plan.advisor?.fullName}
                    <div className="gp-muted">{plan.advisor?.email}</div>
                  </td>
                  <td>
                    <PlanStatus status={plan.status} />
                  </td>
                  <td>{plan.courseCount}</td>
                  <td>{formatDate(plan.submittedAt)}</td>
                </tr>
              ))}

              {plans && plans.length === 0 && (
                <tr>
                  <td colSpan={5} className="gp-empty">
                    {active ? "No submitted plans match your search or filters." : "No graduation plans have been submitted yet."}
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>

        <Pager paged={paged} noun="plans" />
      </section>
    </div>
  );
}

export default GraduationPlanReview;
