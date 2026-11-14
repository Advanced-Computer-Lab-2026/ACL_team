import { AlertTriangle, CheckCircle2, History } from "lucide-react";

// Member 7 - Pieces shared by the graduation plan pages (Reqs 103-114)

export const formatDate = (value) =>
  value
    ? new Date(value).toLocaleDateString("en-GB", {
        day: "numeric",
        month: "short",
        year: "numeric",
        timeZone: "Africa/Cairo",
      })
    : "—";

export const errorText = (err, fallback) => err?.response?.data?.message || fallback;

export function PlanStatus({ status }) {
  return <span className={`gp-status ${String(status).toLowerCase().replace(/\s.*/, "")}`}>{status}</span>;
}

// The plan's terms, each with its courses and total credit hours
export function PlanTerms({ terms }) {
  if (!terms?.length) return <p className="gp-empty">No courses are placed in this plan.</p>;

  return (
    <div className="gp-terms">
      {terms.map((term) => (
        <section key={term.termId} className="gp-term">
          <header>
            <h3>{term.label}</h3>
            <span className="gp-muted">
              {term.creditHours}
              {term.creditLimit != null ? ` / ${term.creditLimit}` : ""} credit hours
            </span>
          </header>

          <ul>
            {term.courses.map((course) => (
              <li key={course.code}>
                <strong>{course.code}</strong>
                <span>
                  {course.name}
                  {course.elective && <span className="gp-flag elective">Elective</span>}
                </span>
                <span className="gp-muted">{course.creditHours} h</span>
              </li>
            ))}
          </ul>
        </section>
      ))}
    </div>
  );
}

// Rule problems and courses not placed yet
export function PlanValidation({ validation }) {
  if (!validation) return null;

  const { issues, unassigned, electivesUnplaced = 0, exitExamCourseCode, readyToSubmit } = validation;

  if (readyToSubmit) {
    return (
      <div className="gp-check ok" role="status">
        <CheckCircle2 size={20} />
        <p>
          Every remaining course is placed and no rule is broken.
          {exitExamCourseCode ? ` ${exitExamCourseCode} is covered by an approved exit exam.` : ""}
        </p>
      </div>
    );
  }

  return (
    <div className="gp-check problems" role="status">
      <AlertTriangle size={20} />
      <div>
        <strong>Not ready to submit</strong>
        <ul>
          {unassigned.length > 0 && <li>Not placed yet: {unassigned.join(", ")}</li>}
          {electivesUnplaced > 0 && (
            <li>
              {electivesUnplaced} elective{electivesUnplaced === 1 ? "" : "s"} not placed yet
            </li>
          )}
          {issues.map((issue, index) => (
            <li key={`${issue.type}-${issue.courseCode ?? issue.termId}-${index}`}>{issue.message}</li>
          ))}
        </ul>
      </div>
    </div>
  );
}

const ACTION_TEXT = {
  Created: "Created",
  Updated: "Draft saved",
  Submitted: "Submitted to the coordinator",
  Accepted: "Accepted",
  Rejected: "Rejected and returned as a draft",
};

export function PlanHistory({ history }) {
  if (!history?.length) return null;

  return (
    <section className="gp-card">
      <h2>
        <History size={18} /> History
      </h2>
      <ol className="gp-history">
        {[...history].reverse().map((entry, index) => (
          <li key={`${entry.action}-${entry.at}-${index}`}>
            <div>
              <strong>{ACTION_TEXT[entry.action] ?? entry.action}</strong>
              <span className="gp-muted">
                {entry.by ? ` by ${entry.by.fullName}` : ""} · {formatDate(entry.at)}
              </span>
            </div>
            {entry.note && <p>{entry.note}</p>}
          </li>
        ))}
      </ol>
    </section>
  );
}

// The latest Coordinator decision and its note
export function PlanDecision({ plan }) {
  if (!plan?.decision) return null;

  return (
    <div className={`gp-decision ${plan.decision.toLowerCase()}`}>
      <small>
        {plan.decision} by {plan.decidedBy?.fullName ?? "the coordinator"} on {formatDate(plan.decidedAt)}
      </small>
      {plan.responseNote && <p>{plan.responseNote}</p>}
    </div>
  );
}
