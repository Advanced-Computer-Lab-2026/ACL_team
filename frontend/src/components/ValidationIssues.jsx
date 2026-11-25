import { useId, useState } from "react";
import { ArrowDown, ChevronDown, CircleAlert, ShieldCheck } from "lucide-react";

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
// What is checked: the same list whether or not there are issues
function CheckedRules({ ready }) {
  return (
    <GuideLink label="What is checked?" title="What is checked">
      {ready && <p>The draft can move on to review only when every one of these checks passes:</p>}
      <ul>
        {ISSUE_GUIDE.map(([name, rule]) => (
          <li key={name}>
            <strong>{name}:</strong> {rule}
          </li>
        ))}
      </ul>
    </GuideLink>
  );
}

/*
 * onShow(issue): optional. When given, every issue gets a "Show me" link that takes the reader to
 * its cause on the page (the course, the tab or the hours), instead of describing where it is.
 */
function ValidationIssues({ validation, onShow }) {
  const count = validation.issues.length;
  const [open, setOpen] = useState(false);
  const panelId = useId();

  // Ready: only the rules, opened under the link. With issues: the issues first, each one linked to its cause
  const guide = validation.ready ? (
    <CheckedRules ready />
  ) : (
    <button type="button" className="guide-link" aria-expanded={open} aria-controls={panelId} onClick={() => setOpen((v) => !v)}>
      {open ? "Hide the" : "View the"} {count === 1 ? "issue" : "issues"}
      <ChevronDown size={14} className="guide-chevron" aria-hidden="true" />
    </button>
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

      {/* The problems open under the heading; each one can jump to its cause */}
      {guide}

      {!validation.ready && open && (
        <div id={panelId} className="vi-panel guide-expand" role="region" aria-label="Validation issues">
          <ul className="vi-issues">
            {validation.issues.map((issue, index) => (
              <li key={`${issue.type}-${index}`}>
                <div>
                  <strong>{ISSUE_LABELS[issue.type] || issue.type}</strong>
                  <span>{issue.message}</span>
                </div>

                {onShow && (
                  <button type="button" className="vi-show" onClick={() => onShow(issue)}>
                    Show me <ArrowDown size={13} aria-hidden="true" />
                  </button>
                )}
              </li>
            ))}
          </ul>

          <CheckedRules />
        </div>
      )}
    </div>
  );
}

export default ValidationIssues;
