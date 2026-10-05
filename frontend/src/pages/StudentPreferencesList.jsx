// Advisor / Coordinator: students and whether they submitted scheduling preferences (Req 58)
import { useEffect, useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";
import { getCurrentTermId, getPreferencesOverview } from "../services/preferencesApi.js";
import { formatDateTime } from "../utils/preferenceUtils.js";
import "../styles/preferences.css";

const FILTERS = [["all", "All"], ["submitted", "Submitted"], ["pending", "Not submitted"]];

export default function StudentPreferencesList() {
  const navigate = useNavigate();
  const [students, setStudents] = useState([]);
  const [status, setStatus] = useState("loading");
  const [error, setError] = useState("");
  const [filter, setFilter] = useState("all");
  const [query, setQuery] = useState("");

  useEffect(() => {
    (async () => {
      try {
        const termId = await getCurrentTermId();
        setStudents(await getPreferencesOverview(termId));
        setStatus("ready");
      } catch (err) {
        setError(err.message);
        setStatus("error");
      }
    })();
  }, []);

  const visible = useMemo(() => {
    const q = query.trim().toLowerCase();
    return students.filter((s) => {
      if (filter === "submitted" && !s.submitted) return false;
      if (filter === "pending" && s.submitted) return false;
      return !q || s.fullName?.toLowerCase().includes(q) || String(s.studentId || "").toLowerCase().includes(q);
    });
  }, [students, filter, query]);

  const submittedCount = students.filter((s) => s.submitted).length;

  return (
    <div>
      <div className="page-heading">
        <div>
          <p className="eyebrow">ADVISING</p>
          <h1>Student preferences</h1>
          <p className="page-description">
            {status === "ready" ? `${submittedCount} of ${students.length} students have submitted preferences.` : "Scheduling preferences submitted by advising students."}
          </p>
        </div>
      </div>

      <section className="courses-panel">
        <div className="sp-toolbar">
          <div className="notif-tabs" role="tablist" aria-label="Filter students">
            {FILTERS.map(([value, label]) => (
              <button key={value} type="button" role="tab" aria-selected={filter === value}
                className={filter === value ? "active" : ""} onClick={() => setFilter(value)}>
                {label}
              </button>
            ))}
          </div>
          <input type="search" aria-label="Search students" placeholder="Search name or student ID"
            value={query} onChange={(e) => setQuery(e.target.value)} />
        </div>

        {status === "loading" && <p className="courses-message">Loading students…</p>}
        {status === "error" && <p className="courses-message courses-error" role="alert">{error}</p>}

        {status === "ready" && visible.length === 0 && (
          <p className="pref-empty">
            {students.length === 0 ? "No advising students are assigned to you yet." : "No students match your filters."}
          </p>
        )}

        {status === "ready" && visible.length > 0 && (
          <div className="courses-table-wrap">
            <table className="courses-table">
              <thead>
                <tr><th>Student</th><th>Student ID</th><th>Status</th><th>Last updated</th><th><span className="sr-only">Action</span></th></tr>
              </thead>
              <tbody>
                {visible.map((s) => (
                  <tr key={s.id}>
                    <td>{s.fullName}</td>
                    <td>{s.studentId || "—"}</td>
                    <td><span className={`sp-badge ${s.submitted ? "done" : "pending"}`}>{s.submitted ? "Submitted" : "Not submitted"}</span></td>
                    <td>{s.updatedAt ? formatDateTime(s.updatedAt) : "—"}</td>
                    <td>
                      <button type="button" className="button secondary" disabled={!s.submitted}
                        onClick={() => navigate(`/students/${s.id}/preferences`)}>
                        View preferences
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}