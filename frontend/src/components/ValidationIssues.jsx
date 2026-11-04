const ISSUE_LABELS = {
  NO_COURSES: "No courses",
  MANDATORY_NOT_SELECTED: "Mandatory selection",
  MISSING_MANDATORY: "Missing mandatory course",
  UNPUBLISHED_OFFERING: "Unpublished offering",
  UNMET_PREREQUISITE: "Prerequisite",
  MISSING_SLOT: "Missing slot",
  TIMETABLE_CLASH: "Timetable clash",
  SLOT_FULL: "Capacity",
  CREDIT_HOURS: "Credit hours",
  BACHELOR_COURSE_LIMIT: "Bachelor project",
};

/*
 * Requirement 79: every issue that must be fixed before the draft can be
 * processed. The draft is ready only when the list is empty.
 */
function ValidationIssues({ validation }) {
  return (
    <div className="validation-issues">
      <h3>
        Validation{" "}
        <span className={`status-badge ${validation.ready ? "active" : "inactive"}`}>
          {validation.ready ? "No issues" : `${validation.issues.length} issue(s)`}
        </span>
      </h3>
      {validation.ready ? (
        <p className="acad-empty">The draft passes every check and can move on to review.</p>
      ) : (
        <ul>
          {validation.issues.map((issue, index) => (
            <li key={`${issue.type}-${index}`}>
              <strong>{ISSUE_LABELS[issue.type] || issue.type}:</strong> {issue.message}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

export default ValidationIssues;
