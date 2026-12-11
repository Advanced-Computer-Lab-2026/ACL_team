import { useCallback, useEffect, useMemo, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { ArrowLeft, ChevronRight, CircleAlert, RefreshCw, Search } from "lucide-react";

import Pager, { usePaged } from "../components/Pager.jsx";
import { errorText } from "../components/GraduationPlanParts.jsx";
import TutoringAssignments from "../components/TutoringAssignments.jsx";
import { getAdvisorTutoringStudents } from "../services/peerTutoringService.js";

/*
| Sprint 3 - Peer tutoring, flow step 4, from the Advisor's sidebar ("Assign tutors").
| Step 1: choose one of your students (those who need tutoring come first).
| Step 2: assign tutoring in a course and follow the progress (the same form as
| Student details > Tutoring). The chosen student is kept in the URL (?student=).
*/

const FILTERS = [
  { id: "needs", label: "Need tutoring" },
  { id: "open", label: "Have tutoring" },
  { id: "all", label: "All my students" },
];

function StudentRow({ student, onChoose }) {
  const withTutors = student.needs.filter((n) => n.tutors > 0);
  return (
    <li>
      <button type="button" className="pt-pick" onClick={() => onChoose(student.id)}>
        <span className="pt-pick-name">
          <strong>{student.fullName}</strong>
          <span className="gp-muted">
            {student.studentId}
            {typeof student.gpa === "number" ? ` · GPA ${student.gpa.toFixed(2)}` : ""}
          </span>
        </span>
        <span className="pt-pick-courses">
          {withTutors.map((n) => (
            <span key={n.code} className={`pt-chip${student.openAssignments.includes(n.code) ? " assigned" : ""}`} title={`${n.reason} · ${n.tutors} ${n.tutors === 1 ? "tutor" : "tutors"}`}>
              {n.code}
              {student.openAssignments.includes(n.code) ? " · assigned" : ""}
            </span>
          ))}
          {student.openAssignments
            .filter((code) => !withTutors.some((n) => n.code === code))
            .map((code) => (
              <span key={code} className="pt-chip assigned">
                {code} · assigned
              </span>
            ))}
          {!withTutors.length && !student.openAssignments.length && (
            <span className="gp-muted">{student.needs.length ? "No tutors yet for the failed courses" : "No failed courses"}</span>
          )}
        </span>
        <ChevronRight size={18} className="pt-pick-arrow" aria-hidden="true" />
      </button>
    </li>
  );
}

function AssignTutors() {
  const [searchParams, setSearchParams] = useSearchParams();
  const chosenId = searchParams.get("student");

  const [students, setStudents] = useState([]);
  const [filter, setFilter] = useState("needs");
  const [search, setSearch] = useState("");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  const load = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      setStudents(await getAdvisorTutoringStudents());
    } catch (err) {
      setError(errorText(err, "Your students could not be loaded."));
    } finally {
      setLoading(false);
    }
  }, []);

  // Reload when coming back to the list, so a new assignment shows on the student's row
  useEffect(() => {
    if (!chosenId) load();
  }, [chosenId, load]);

  const counts = useMemo(
    () => ({
      needs: students.filter((s) => s.assignable > 0).length,
      open: students.filter((s) => s.openAssignments.length > 0).length,
      all: students.length,
    }),
    [students]
  );

  const shown = useMemo(() => {
    const q = search.trim().toLowerCase();
    return students.filter((s) => {
      if (filter === "needs" && !s.assignable) return false;
      if (filter === "open" && !s.openAssignments.length) return false;
      if (!q) return true;
      return [s.fullName, s.studentId, s.email, ...s.needs.map((n) => n.code)].some((v) => String(v ?? "").toLowerCase().includes(q));
    });
  }, [students, filter, search]);

  const paged = usePaged(shown, 10, shown);
  const chosen = students.find((s) => s.id === chosenId);

  // Step 2: the chosen student
  if (chosenId) {
    return (
      <div className="gp-page">
        <button type="button" className="gp-back pt-back" onClick={() => setSearchParams({})}>
          <ArrowLeft size={16} /> Choose another student
        </button>
        <div className="page-heading">
          <div>
            <p className="eyebrow">Advisor · Assign tutors</p>
            <h1>{chosen ? chosen.fullName : "Assign tutoring"}</h1>
            <p className="page-description">
              {chosen ? `${chosen.studentId} · ${chosen.email}. ` : ""}
              Choose the course and how many sessions to attend. The student picks the tutor and books the times; you
              follow the progress here.
            </p>
          </div>
        </div>
        {chosen?.needs.length > 0 && (
          <section className="gp-card pt-needs">
            <h2>Courses {chosen.fullName.split(" ")[0]} needs help in</h2>
            <ul className="pt-needs-list">
              {chosen.needs.map((n) => (
                <li key={n.code}>
                  <strong>{n.code}</strong>
                  <span className="gp-muted">
                    {n.reason} · {n.tutors ? `${n.tutors} ${n.tutors === 1 ? "tutor" : "tutors"}` : "no tutors yet"}
                  </span>
                </li>
              ))}
            </ul>
          </section>
        )}
        <TutoringAssignments studentId={chosenId} />
      </div>
    );
  }

  // Step 1: choose the student
  return (
    <div className="gp-page">
      <div className="page-heading">
        <div>
          <p className="eyebrow">Advisor · Peer tutoring</p>
          <h1>Assign tutors</h1>
          <p className="page-description">
            Choose a student for tutoring. Students who failed a course that has approved peer tutors come first.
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
        <h2>Choose student for tutoring</h2>
        <div className="search-field">
          <Search size={18} />
          <input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search by name, student ID, e-mail or course code..."
            aria-label="Search your students"
          />
        </div>
        <div className="acad-switch" role="tablist" aria-label="Which students">
          {FILTERS.map((f) => (
            <button key={f.id} type="button" role="tab" aria-selected={filter === f.id} className={filter === f.id ? "active" : ""} onClick={() => setFilter(f.id)}>
              {f.label} <span>{counts[f.id]}</span>
            </button>
          ))}
        </div>

        {loading && !students.length ? (
          <p className="gp-muted">Loading your students...</p>
        ) : shown.length ? (
          <ul className="pt-pick-list">
            {paged.rows.map((s) => (
              <StudentRow key={s.id} student={s} onChoose={(id) => setSearchParams({ student: id })} />
            ))}
          </ul>
        ) : (
          <p className="gp-empty">
            {!students.length
              ? "You have no students assigned to you."
              : filter === "needs" && !search
                ? "None of your students needs tutoring in a course that has tutors right now."
                : "No students match your search or filter."}
          </p>
        )}
        <Pager paged={paged} noun="students" />
      </section>
    </div>
  );
}

export default AssignTutors;
