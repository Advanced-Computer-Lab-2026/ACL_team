import { useCallback, useEffect, useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";
import { CircleAlert, Eye, RefreshCw, Search } from "lucide-react";

import { PlanStatus, errorText, formatDate } from "../components/GraduationPlanParts.jsx";
import StudentCell from "../components/StudentCell.jsx";
import { getAdvisorStudents } from "../services/advisingService.js";
import { getMyGraduationPlans } from "../services/graduationPlanService.js";
import "../styles/graduation-plans.css";
import Pager, { usePaged } from "../components/Pager.jsx";

/*
| Member 7 - Advisor's graduation plans
|   Req 110  my plans and their statuses (my private drafts included)
|   Req 103  start a plan for one of my assigned advising students
*/

const STATUS_FILTERS = ["All", "Draft", "Submitted", "Accepted"];

function GraduationPlans() {
  const navigate = useNavigate();

  const [tab, setTab] = useState("plans");
  const [plans, setPlans] = useState([]);
  const [students, setStudents] = useState([]);
  const [statusFilter, setStatusFilter] = useState("All");
  const [search, setSearch] = useState("");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  const load = useCallback(async () => {
    setLoading(true);
    setError("");

    try {
      const [myPlans, assigned] = await Promise.all([
        getMyGraduationPlans(),
        getAdvisorStudents("", { advisorId: "me" }),
      ]);

      setPlans(myPlans);
      setStudents(assigned.students ?? []);
    } catch (err) {
      setError(errorText(err, "Your graduation plans could not be loaded."));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const counts = useMemo(() => {
    const result = { All: plans.length };
    for (const plan of plans) result[plan.status] = (result[plan.status] ?? 0) + 1;
    return result;
  }, [plans]);

  const shownPlans = statusFilter === "All" ? plans : plans.filter((plan) => plan.status === statusFilter);

  const planByStudent = useMemo(() => new Map(plans.map((plan) => [plan.student?.id, plan])), [plans]);

  const shownStudents = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return students;
    return students.filter((s) =>
      [s.fullName, s.studentId, s.email].some((value) => String(value ?? "").toLowerCase().includes(q))
    );
  }, [students, search]);

  // A page at a time; changing the status tab or the search starts again at page 1
  const pagedPlans = usePaged(shownPlans, 10, statusFilter);
  const pagedStudents = usePaged(shownStudents, 10, search);

  const openEditor = (studentId) => navigate(`/graduation-plans/students/${studentId}`);

  return (
    <div className="gp-page">
      <div className="page-heading">
        <div>
          <p className="eyebrow">Advisor</p>
          <h1>Graduation plans</h1>
          <p className="page-description">
            Place every remaining course of your assigned students in the next Winter, Spring or Summer term. Drafts
            stay private to you until you submit them.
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

      <div className="template-tabs" role="tablist">
        <button type="button" role="tab" aria-selected={tab === "plans"} className={tab === "plans" ? "active" : ""} onClick={() => setTab("plans")}>
          My plans <span>{plans.length}</span>
        </button>
        <button type="button" role="tab" aria-selected={tab === "students"} className={tab === "students" ? "active" : ""} onClick={() => setTab("students")}>
          My assigned students <span>{students.length}</span>
        </button>
      </div>

      {tab === "plans" && (
        <section className="gp-card">
          <div className="acad-switch" role="tablist" aria-label="Filter by status">
            {STATUS_FILTERS.map((name) => (
              <button
                key={name}
                type="button"
                role="tab"
                aria-selected={statusFilter === name}
                className={statusFilter === name ? "active" : ""}
                onClick={() => setStatusFilter(name)}
              >
                {name} <span>{counts[name] ?? 0}</span>
              </button>
            ))}
          </div>

          <div className="gp-table">
            <table>
              <thead>
                <tr>
                  <th>Student</th>
                  <th>Status</th>
                  <th>Courses placed</th>
                  <th>Submitted</th>
                  <th>Last change</th>
                </tr>
              </thead>
              <tbody>
                {pagedPlans.rows.map((plan) => (
                  <tr
                    key={plan.id}
                    tabIndex={0}
                    onClick={() => openEditor(plan.student?.id)}
                    onKeyDown={(e) => e.key === "Enter" && openEditor(plan.student?.id)}
                  >
                    <td>
                      <StudentCell student={plan.student} />
                    </td>
                    <td>
                      <PlanStatus status={plan.status} />
                      {plan.status === "Draft" && plan.decision === "Rejected" && (
                        <div className="gp-muted">Returned by the coordinator</div>
                      )}
                    </td>
                    <td>{plan.courseCount}</td>
                    <td>{formatDate(plan.submittedAt)}</td>
                    <td>{formatDate(plan.updatedAt)}</td>
                  </tr>
                ))}

                {shownPlans.length === 0 && (
                  <tr>
                    <td colSpan={5} className="gp-empty">
                      {plans.length === 0
                        ? "You have not created any graduation plan yet. Start one from My assigned students."
                        : `No ${statusFilter.toLowerCase()} plans.`}
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>

          <Pager paged={pagedPlans} noun="plans" />
        </section>
      )}

      {tab === "students" && (
        <section className="gp-card">
          <div className="search-field">
            <Search size={18} />
            <input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search by student ID, name or email..."
              aria-label="Search assigned students"
            />
          </div>

          <div className="gp-table">
            <table>
              <thead>
                <tr>
                  <th>Student</th>
                  <th>Standing</th>
                  <th>Plan</th>
                  <th />
                </tr>
              </thead>
              <tbody>
                {pagedStudents.rows.map((student) => {
                  const plan = planByStudent.get(String(student._id));

                  return (
                    <tr key={student._id}>
                      <td>
                        <StudentCell student={student} />
                      </td>
                      <td>{student.academicStanding ?? "—"}</td>
                      <td>{plan ? <PlanStatus status={plan.status} /> : <span className="gp-muted">No plan yet</span>}</td>
                      <td className="gp-row-action">
                        {plan ? (
                          <button
                            type="button"
                            className="icon-action"
                            title="Open the graduation plan"
                            aria-label={`Open the graduation plan of ${student.fullName}`}
                            onClick={() => openEditor(student._id)}
                          >
                            <Eye size={16} aria-hidden="true" />
                          </button>
                        ) : (
                          <button type="button" className="button secondary" onClick={() => openEditor(student._id)}>
                            Create plan
                          </button>
                        )}
                      </td>
                    </tr>
                  );
                })}

                {shownStudents.length === 0 && (
                  <tr>
                    <td colSpan={4} className="gp-empty">
                      {students.length === 0 ? "You have no assigned advising students." : "No student matches your search."}
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>

          <Pager paged={pagedStudents} noun="students" />
        </section>
      )}
    </div>
  );
}

export default GraduationPlans;
