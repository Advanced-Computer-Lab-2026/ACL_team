import { Link } from "react-router-dom";

function hoursLabel(hours) {
  if (hours.minimum === null || hours.maximum === null) {
    return `${hours.requiredCourses} required-course hours`;
  }
  if (hours.minimum === hours.maximum) return `${hours.minimum} hours`;
  return `${hours.minimum}–${hours.maximum} hours`;
}

/**
 * Summary figures only. Grades live in the student's transcript, so this links
 * there instead of duplicating it.
 */
export default function AcademicImprovementSnapshot({ snapshot, transcriptPath = null }) {
  if (!snapshot) return null;
  const hours = snapshot.remainingCreditHours;

  return (
    <section className="ai-snapshot" aria-label="Academic history snapshot">
      <div className="ai-stats">
        <div><span>Current CGPA</span><strong>{snapshot.student.currentCgpa ?? "—"}</strong><small>GUC scale: lower is better</small></div>
        <div><span>Completed credits</span><strong>{snapshot.completedHours}</strong><small>Credits earned</small></div>
        <div><span>Remaining credits</span><strong>{hoursLabel(hours)}</strong><small>{hours.electiveSlots} elective slot{hours.electiveSlots === 1 ? "" : "s"} remain</small></div>
        <div><span>Academic attempts</span><strong>{snapshot.attempts.length}</strong><small>{snapshot.failedCourses.length} failed · {snapshot.repeatedCourses.length} repeated</small></div>
      </div>
      <div className="ai-snapshot-footer">
        <p className="ai-captured">Data retrieved {new Date(snapshot.capturedAt).toLocaleString()}.</p>
        {transcriptPath && (
          <Link className="button secondary" to={transcriptPath}>View full transcript →</Link>
        )}
      </div>
    </section>
  );
}
