import { useEffect, useState } from "react";
import { ChevronDown } from "lucide-react";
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
function AdvisingSummary({ studentId, collapsible = false, defaultOpen = true, flat = false }) {
  const [overview, setOverview] = useState(null);
  const [error, setError] = useState("");
  // A collapsible summary is a dropdown: closed it shows one line, open it shows the four details
  const [open, setOpen] = useState(collapsible ? defaultOpen : true);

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

  const preview = [
    advisingReason.label,
    `${hours.allowedHours} h allowed`,
    scheduleStatus.status,
    bachelorProject.eligible ? "Project eligible" : "Project not eligible",
  ].join("  ·  ");

  return (
    <section className={flat ? "sd-section advising-summary flat" : "acad-card advising-summary"}>
      {collapsible ? (
        <button
          type="button"
          className="advising-summary-toggle"
          aria-expanded={open}
          aria-controls={`advising-summary-${studentId}`}
          onClick={() => setOpen((value) => !value)}
        >
          <span>
            <h2>Advising Summary</h2>
            {!open && <small>{preview}</small>}
          </span>

          <ChevronDown size={20} className={open ? "open" : ""} aria-hidden="true" />
        </button>
      ) : (
        <h2>Advising Summary</h2>
      )}

      {open && (
      <div className="advising-summary-grid" id={`advising-summary-${studentId}`}>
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
          {bachelorProject.reasons.length > 0 && (
            <details className="advising-summary-reasons">
              <summary>
                Why not eligible ({bachelorProject.reasons.length})
              </summary>

              {bachelorProject.reasons.map((reason) => (
                <span key={reason}>{reason}</span>
              ))}
            </details>
          )}
        </div>
      </div>
      )}
    </section>
  );
}

export default AdvisingSummary;
