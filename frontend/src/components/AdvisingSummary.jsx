import { useEffect, useState } from "react";
import { getStudentAdvisingOverview } from "../services/advisingService";

// "Ready for Student Review" -> "ready-for-student-review" (matches .status-badge colours)
function statusClass(status) {
  return String(status || "").toLowerCase().replace(/\s+/g, "-");
}

/*
 * Requirement 59 (Advisor / Coordinator / Administrator)
 * Advising reason, system-calculated credit-hour allowance, calculated
 * schedule status and bachelor-project eligibility of one advising student.
 */
function AdvisingSummary({ studentId }) {
  const [overview, setOverview] = useState(null);
  const [error, setError] = useState("");

  useEffect(() => {
    let cancelled = false;

    getStudentAdvisingOverview(studentId)
      .then((data) => {
        if (!cancelled) {
          setOverview(data);
          setError("");
        }
      })
      .catch((err) => {
        if (!cancelled) {
          setError(err?.response?.data?.error?.message || "Failed to load the advising summary.");
        }
      });

    return () => {
      cancelled = true;
    };
  }, [studentId]);

  if (error) return <p className="error-message">{error}</p>;
  if (!overview) return <p className="acad-empty acad-card">Loading advising summary...</p>;

  const { advisingReason, creditHourAllowance: hours, scheduleStatus, bachelorProject } = overview;

  return (
    <section className="acad-card advising-summary">
      <h2>Advising Summary</h2>

      <div className="advising-summary-grid">
        <div>
          <small>Advising reason</small>
          <strong>{advisingReason.label}</strong>
        </div>

        <div>
          <small>Credit-hour allowance</small>
          <strong>{hours.allowedHours} hours</strong>
          <span>
            {hours.onProbation
              ? `Probation: ${hours.standardHours} standard − ${hours.reductionHours} (25%). No increase allowed.`
              : `Standard allowance for semester ${overview.student.currentSemester ?? "—"}.`}
          </span>
        </div>

        <div>
          <small>Schedule status</small>
          <strong>
            <span className={`status-badge ${statusClass(scheduleStatus.status)}`}>
              {scheduleStatus.status}
            </span>
          </strong>
          {scheduleStatus.blockingStep && <span>Next: {scheduleStatus.blockingStep}</span>}
        </div>

        <div>
          <small>Bachelor project</small>
          <strong>
            <span className={`status-badge ${bachelorProject.eligible ? "active" : "inactive"}`}>
              {bachelorProject.eligible ? "Eligible" : "Not eligible"}
            </span>
          </strong>
          {bachelorProject.eligible && bachelorProject.failedCourses.length > 0 && (
            <span>
              Eligible with failed: {bachelorProject.failedCourses.map((c) => c.code).join(", ")}
            </span>
          )}
          {bachelorProject.reasons.map((reason) => (
            <span key={reason}>{reason}</span>
          ))}
        </div>
      </div>
    </section>
  );
}

export default AdvisingSummary;
