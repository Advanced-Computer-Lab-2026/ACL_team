import { useState } from "react";

/*
 * Requirement 63: choose which mandatory (failed / unattended) courses the
 * draft includes. They are selected before other courses and use up the
 * credit-hour allowance first. A course without a published offering in the
 * term cannot be ticked: clicking it says why. The selection must be saved once
 * (even when nothing can be ticked) before other courses can be added.
 */
function MandatoryCourses({ mandatory, allowance, editable, selectedAt, termLabel, onSave, onUnavailable }) {
  const savedIds = mandatory.candidates.filter((c) => c.selected).map((c) => c.courseId);
  const [chosen, setChosen] = useState(savedIds);
  const [saving, setSaving] = useState(false);
  const [notice, setNotice] = useState("");

  const chosenHours = mandatory.candidates
    .filter((c) => chosen.includes(c.courseId))
    .reduce((sum, c) => sum + c.creditHours, 0);
  const changed =
    chosen.length !== savedIds.length || chosen.some((id) => !savedIds.includes(id));

  function toggle(course) {
    // A course that is not given in this term cannot be chosen: say why instead of doing nothing
    if (!course.offeredInTerm) {
      const message = `${course.code} cannot be selected: ${(course.unavailableReason || "no published offering this term").toLowerCase()}${
        termLabel ? ` (${termLabel})` : ""
      }.`;
      setNotice(message);
      onUnavailable?.(message);
      return;
    }

    setNotice("");
    setChosen((current) =>
      current.includes(course.courseId) ? current.filter((id) => id !== course.courseId) : [...current, course.courseId]
    );
  }

  async function save() {
    setSaving(true);
    try {
      await onSave(chosen);
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="mandatory-select">
      {chosenHours > allowance.allowedHours && (
        <p className="error-message" role="alert">
          The chosen courses are {chosenHours - allowance.allowedHours} hour(s) over the {allowance.allowedHours} allowed hours.
        </p>
      )}

      {notice && (
        <p className="error-message" role="alert">
          {notice}
        </p>
      )}

      {mandatory.candidates.length === 0 ? (
        <p className="acad-empty">This student has no mandatory courses.</p>
      ) : (
        <div className="acad-table cc-table">
          <table>
            <thead>
              <tr>
                <th>Course</th>
                <th>Hours</th>
                <th>Reason</th>
                <th>This term</th>
              </tr>
            </thead>
            <tbody>
              {mandatory.candidates.map((c) => (
                <tr
                  key={c.code}
                  data-course-code={c.code}
                  className={c.offeredInTerm ? "" : "is-unavailable"}
                  onClick={editable && !c.offeredInTerm ? () => toggle(c) : undefined}
                >
                  <td>
                    <label className="cc-course">
                      <input
                        type="checkbox"
                        aria-label={`Include ${c.code}`}
                        checked={chosen.includes(c.courseId)}
                        disabled={!editable}
                        onChange={() => toggle(c)}
                      />
                      <span>
                        <strong>{c.code}</strong>
                        <small>{c.name}</small>
                      </span>
                    </label>
                  </td>
                  <td>{c.creditHours}</td>
                  <td>
                    {c.reason}
                    <small className="cc-sub">{c.lastResult || "Never attended"}</small>
                  </td>
                  <td>
                    {c.offeredInTerm ? (
                      <span className="cc-chip ok">Offered</span>
                    ) : (
                      <span className="cc-chip no" title={c.unavailableReason || "No published offering"}>
                        Not offered
                      </span>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {editable && (
        <button className="button primary" onClick={save} disabled={saving || (!changed && Boolean(selectedAt))}>
          {saving ? "Saving..." : "Save mandatory selection"}
        </button>
      )}
    </div>
  );
}

export default MandatoryCourses;
