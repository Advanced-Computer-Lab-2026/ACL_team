import { useState } from "react";

function formatDateTime(value) {
  return value ? new Date(value).toLocaleString() : "";
}

/*
 * Requirement 74: save the draft as it is (even when incomplete) with optional
 * notes, and continue editing it later. Saving never validates the draft.
 * A card: a heading, a roomy notes box, and a footer with who saved last and the buttons
 * (`children` are extra buttons, such as the next step, placed next to Save draft).
 */
function SaveDraftPanel({ draft, onSave, children }) {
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
    <div className="save-draft card">
      <label className="save-draft-title" htmlFor="draft-notes">
        Notes
        <small>For whoever continues this draft. Optional.</small>
      </label>

      <textarea
        id="draft-notes"
        rows={2}
        maxLength={2000}
        value={notes}
        onChange={(e) => setNotes(e.target.value)}
        disabled={!draft.editable}
        placeholder="Write anything the next person should know about this draft"
      />

      <div className="save-draft-foot">
        <small>
          {draft.savedAt ? `Saved by ${draft.savedBy?.fullName || "—"} on ${formatDateTime(draft.savedAt)}` : "Not saved yet"}
        </small>

        <div className="save-draft-actions">
          {draft.editable && (
            <button className="button secondary" onClick={save} disabled={saving}>
              {saving ? "Saving..." : "Save draft"}
            </button>
          )}
          {children}
        </div>
      </div>
    </div>
  );
}

export default SaveDraftPanel;
