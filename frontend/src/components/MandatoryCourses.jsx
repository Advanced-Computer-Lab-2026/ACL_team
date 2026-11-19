import { useState } from "react";

/*
 * Requirement 63: choose which mandatory (failed / unattended) courses the
 * draft includes. They are selected before other courses and use up the
 * credit-hour allowance first. Courses without a published offering in the
 * term cannot be ticked. The selection must be saved once (even when nothing
 * can be ticked) before other courses can be added.
 */
function MandatoryCourses({ mandatory, allowance, editable, selectedAt, onSave }) {
  const savedIds = mandatory.candidates.filter((c) => c.selected).map((c) => c.courseId);
  const [chosen, setChosen] = useState(savedIds);
  const [saving, setSaving] = useState(false);

  const chosenHours = mandatory.candidates
    .filter((c) => chosen.includes(c.courseId))
    .reduce((sum, c) => sum + c.creditHours, 0);
  const changed =
    chosen.length !== savedIds.length || chosen.some((id) => !savedIds.includes(id));

  function toggle(courseId) {
    setChosen((current) =>
      current.includes(courseId) ? current.filter((id) => id !== courseId) : [...current, courseId]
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
      <h3>Mandatory courses</h3>
      <p className="acad-empty">
        Failed and unattended courses are selected first and use {chosenHours} of the{" "}
        {allowance.allowedHours} allowed hours.
        {chosenHours > allowance.allowedHours &&
          ` That is ${chosenHours - allowance.allowedHours} hour(s) over the allowance.`}
      </p>

      {mandatory.candidates.length === 0 ? (
        <p className="acad-empty">This student has no mandatory courses.</p>
      ) : (
        <div className="acad-table">
          <table>
            <thead>
              <tr>
                <th>Include</th>
                <th>Code</th>
                <th>Course</th>
                <th>Hours</th>
                <th>Reason</th>
                <th>Last result</th>
                <th>Offered this term</th>
              </tr>
            </thead>
            <tbody>
              {mandatory.candidates.map((c) => (
                <tr key={c.code}>
                  <td>
                    <input
                      type="checkbox"
                      aria-label={`Include ${c.code}`}
                      checked={chosen.includes(c.courseId)}
                      disabled={!editable || !c.offeredInTerm}
                      onChange={() => toggle(c.courseId)}
                    />
                  </td>
                  <td><strong>{c.code}</strong></td>
                  <td>{c.name}</td>
                  <td>{c.creditHours}</td>
                  <td>{c.reason}</td>
                  <td>{c.lastResult || "Never attended"}</td>
                  <td>{c.offeredInTerm ? "Yes" : c.unavailableReason || "No published offering"}</td>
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
