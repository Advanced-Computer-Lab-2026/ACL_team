import { useState } from "react";
import { ChevronDown } from "lucide-react";

import GuideLink from "./GuideLink.jsx";

/*
 * Requirement 60: add the bachelor project to an eligible student's draft and
 * choose Winter or Spring. Up to four other courses may go with it (at most two
 * core and two humanities); they all count as extra hours and follow the
 * extra-hours approval and payment flow.
 */
function BachelorProject({ draft, eligibility, onAdd, onRemove }) {
  const [season, setSeason] = useState("Winter");
  const [busy, setBusy] = useState(false);
  const project = draft.bachelorProject;

  async function run(action) {
    setBusy(true);
    try {
      await action();
    } finally {
      setBusy(false);
    }
  }

  if (!project && !eligibility.eligible) {
    // Each reason is a dropdown of the courses behind it, like the skipped courses on the copy-offerings page
    const groups = [
      { title: "English courses not complete", items: eligibility.missingEnglish },
      { title: "Semester 1-6 courses not complete", items: eligibility.otherMissing },
      { title: "More than two failed semester 1-6 courses", items: (eligibility.failedCourses || []).length > 2 ? eligibility.failedCourses : [] },
    ].filter((group) => group.items?.length);

    return (
      <div className="bachelor-project">
        <h3 className="dupx-subhead">Not eligible for the bachelor project</h3>

        <div className="dupx-groups">
          {groups.map((group) => (
            <details key={group.title} className="dupx-group">
              <summary>
                <strong>{group.title}</strong>
                <span>
                  {group.items.length} course{group.items.length === 1 ? "" : "s"}
                </span>
                <ChevronDown size={18} aria-hidden="true" />
              </summary>

              <div className="dupx-pills">
                {group.items.map((course) => (
                  <span key={course.code} className="dupx-pill" title={course.name}>
                    {course.code}
                  </span>
                ))}
              </div>
            </details>
          ))}

          {groups.length === 0 &&
            (eligibility.reasons || []).map((reason) => (
              <p key={reason} className="acad-empty">
                {reason}
              </p>
            ))}
        </div>
      </div>
    );
  }

  return (
    <div className="bachelor-project">
      <h3>Bachelor project</h3>
      {project ? (
        <>
          <p>
            Included in <strong>{project.season}</strong>.
          </p>
          <GuideLink
            label="Rules for the courses that go with it"
            title="Bachelor project rules"
            reasons={[
              ["How many", "Up to four other courses: at most two core and two humanities."],
              ["Extra hours", "Their hours all count as extra hours and follow the approval and payment flow."],
            ]}
          />
          {draft.editable && (
            <button className="button secondary" onClick={() => run(onRemove)} disabled={busy}>
              {busy ? "Removing..." : "Remove bachelor project"}
            </button>
          )}
        </>
      ) : (
        draft.editable && (
          <div className="transcript-controls">
            <label htmlFor="bachelor-season">Season</label>
            <select id="bachelor-season" value={season} onChange={(e) => setSeason(e.target.value)}>
              <option value="Winter">Winter</option>
              <option value="Spring">Spring</option>
            </select>
            <button className="button primary" onClick={() => run(() => onAdd(season))} disabled={busy}>
              {busy ? "Adding..." : "Add bachelor project"}
            </button>
          </div>
        )
      )}
    </div>
  );
}

export default BachelorProject;
