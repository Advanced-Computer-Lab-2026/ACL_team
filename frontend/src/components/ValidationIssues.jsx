import { CircleAlert, ShieldCheck } from "lucide-react";

import GuideLink from "./GuideLink.jsx";

const ISSUE_GUIDE = [
  ["No courses", "The draft has at least one course."],
  ["Mandatory selection", "The mandatory selection was saved, even when nothing could be ticked."],
  ["Missing mandatory course", "Every mandatory course that is offered this term is in the draft."],
  ["Unpublished offering", "Every chosen course has a published offering this term."],
  ["Prerequisite", "The student has passed the prerequisites of every chosen course."],
  ["Missing slot", "Every chosen course has its lecture, tutorial and lab groups assigned (step 2)."],
  ["Timetable clash", "No two chosen groups meet at the same time."],
  ["Capacity", "Every chosen group still has a free seat."],
  ["Credit hours", "The selected hours fit the allowance. Extra hours need approval and payment."],
  ["Bachelor project", "With the bachelor project, at most two core and two humanities courses go with it."],
];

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
 * processed. The draft is ready only when the list is empty. Mandatory
 * courses with no offering this term are shown separately as notes.
 */
function ValidationIssues({ validation }) {
  const count = validation.issues.length;

  const guide = (
    <GuideLink
      label={validation.ready ? "What is checked?" : `View the ${count === 1 ? "issue" : "issues"}`}
      title={validation.ready ? "What is checked" : "Validation"}
    >
      {!validation.ready && (
        <>
          <p>
            <strong>To fix before the draft can move on:</strong>
          </p>
          <ul className="issue-list">
            {validation.issues.map((issue, index) => (
              <li key={`${issue.type}-${index}`}>
                <strong>{ISSUE_LABELS[issue.type] || issue.type}:</strong> {issue.message}
              </li>
            ))}
          </ul>
          <p>
            <strong>What is checked:</strong>
          </p>
        </>
      )}

      {validation.ready && <p>The draft can move on to review only when every one of these checks passes:</p>}

      <ul>
        {ISSUE_GUIDE.map(([name, rule]) => (
          <li key={name}>
            <strong>{name}:</strong> {rule}
          </li>
        ))}
      </ul>
    </GuideLink>
  );

  return (
    <div className={`validation-issues${validation.ready ? "" : " has-issues"}`}>
      <span className="vi-icon" aria-hidden="true">
        {validation.ready ? <ShieldCheck size={22} /> : <CircleAlert size={22} />}
      </span>

      <h3>
        Validation{" "}
        <span className={`status-badge ${validation.ready ? "active" : "inactive"}`}>
          {validation.ready ? "No issues" : `${count} ${count === 1 ? "issue" : "issues"}`}
        </span>
      </h3>

      {/* The problems are not written on the page: the link opens them, and what is checked */}
      {guide}
    </div>
  );
}

export default ValidationIssues;
