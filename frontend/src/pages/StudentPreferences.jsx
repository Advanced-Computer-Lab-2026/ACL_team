// Req 58 - Advisor/Coordinator views an advising student's submitted preferences.
// Route: /students/:studentId/preferences. Reusable: <StudentPreferences studentId="..." embedded />
// Pass termId to show a specific term's preferences (defaults to the current term).
import { useEffect, useState } from "react";
import { Link, useParams } from "react-router-dom";
import { getCurrentTermId, getStudentPreferences } from "../services/preferencesApi";
import { TYPES, rankedTypes, valuesFor, formatDateTime } from "../utils/preferenceUtils";
import "../styles/preferences.css";

export default function StudentPreferences({ studentId: idProp, termId: termProp, embedded = false }) {
  const params = useParams();
  const studentId = idProp || params.studentId;
  const [state, setState] = useState({ status: "loading" });

  useEffect(() => {
    setState({ status: "loading" });
    (async () => {
      try {
        const termId = termProp || await getCurrentTermId();
        const data = await getStudentPreferences(termId, studentId);
        setState({ status: "ready", ...data });
      } catch (err) { setState({ status: "error", message: err.message }); }
    })();
  }, [studentId, termProp]);

  const prefs = state.preferences;
  const order = prefs ? rankedTypes(prefs) : [];

  return (
    <div>
      {!embedded && (
        <>
          <Link className="back-link" to="/student-preferences">← Back to student preferences</Link>
          <div className="page-heading">
            <div>
              <p className="eyebrow">ADVISING</p>
              <h1>Scheduling preferences</h1>
              {state.student && <p className="page-description">{state.student.fullName} ({state.student.studentId})</p>}
            </div>
          </div>
        </>
      )}

      <section className="courses-panel">
        {state.status === "loading" && <p className="courses-message">Loading preferences…</p>}
        {state.status === "error" && <p className="courses-message courses-error">{state.message}</p>}

        {state.status === "ready" && !prefs && (
          <div className="pref-empty">
            <strong>No preferences submitted</strong>
            <p>This student hasn't submitted any. You can still create their schedule.</p>
          </div>
        )}

        {state.status === "ready" && prefs && (
          <>
            <div className="pref-meta">
              <span>Last updated {formatDateTime(prefs.updatedAt)}</span>
              <span>Highest priority first</span>
            </div>

            {order.length > 0 ? (
              <ol className="pref-list readonly">
                {order.map((type, i) => (
                  <li key={type}>
                    <span className="pref-rank">{i + 1}</span>
                    <span className="pref-text"><strong>{TYPES[type]}</strong><span>{valuesFor(type, prefs).join(", ")}</span></span>
                  </li>
                ))}
              </ol>
            ) : (
              <p className="courses-message">The student left the priority list empty.</p>
            )}

            {prefs.note && (
              <blockquote className="pref-note"><span>Student's note</span>{prefs.note}</blockquote>
            )}

            <p className="pref-reminder">
              Satisfy these where feasible. Mandatory courses, prerequisites, capacity, clashes and
              credit-hour limits still apply.
            </p>
          </>
        )}
      </section>
    </div>
  );
}