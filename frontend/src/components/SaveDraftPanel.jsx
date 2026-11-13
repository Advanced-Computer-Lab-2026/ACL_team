import { useState } from "react";

function formatDateTime(value) {
  return value ? new Date(value).toLocaleString() : "";
}

/*
 * Requirement 74: save the draft as it is (even when incomplete) with optional
 * notes, and continue editing it later. Saving never validates the draft.
 */
function SaveDraftPanel({ draft, onSave }) {
  const [notes, setNotes] = useState(draft.notes);
  const [saving, setSaving] = useState(false);

  async function save() {
    setSaving(true);
    try {
      await onSave(notes);
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="save-draft">
      <h3>Save draft</h3>
      <label htmlFor="draft-notes">Notes for whoever continues this draft</label>
      <textarea
        id="draft-notes"
        rows={3}
        maxLength={2000}
        value={notes}
        onChange={(e) => setNotes(e.target.value)}
        disabled={!draft.editable}
      />
      {draft.editable && (
        <button className="button primary" onClick={save} disabled={saving}>
          {saving ? "Saving..." : "Save draft"}
        </button>
      )}
      <p className="acad-empty">
        {draft.savedAt
          ? `Saved by ${draft.savedBy?.fullName || "—"} on ${formatDateTime(draft.savedAt)}. `
          : ""}
        The draft does not need to be complete; you can come back and continue editing.
      </p>
    </div>
  );
}

export default SaveDraftPanel;
