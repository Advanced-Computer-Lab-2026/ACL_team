import { useState } from "react";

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
    return (
      <div className="bachelor-project">
        <h3>Bachelor project</h3>
        <p className="acad-empty">Not eligible: {eligibility.reasons.join("; ")}</p>
      </div>
    );
  }

  return (
    <div className="bachelor-project">
      <h3>Bachelor project</h3>
      {project ? (
        <>
          <p>
            Included in <strong>{project.season}</strong>. At most two core and two humanities courses
            may go with it; their hours are extra hours that need approval and payment.
          </p>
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
