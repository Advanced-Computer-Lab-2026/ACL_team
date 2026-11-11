import { useState } from "react";
import { requestMandatoryRemoval } from "../services/advisingService";

const REASONS = [
  { value: "incorrect_first_makeup", label: "Incorrect designation: first makeup" },
  { value: "incorrect_second_makeup", label: "Incorrect designation: second makeup" },
  { value: "deferral_over_157_hours", label: "Deferral: over 157 completed hours" },
  { value: "deferral_restricted_pair", label: "Deferral: restricted CS / Math / Physics pair" },
];

export default function RemovalRequestModal({
  studentId,       // the student's Mongo _id
  course,          // one item from mandatoryCandidates
  remaining,       // history.remaining, for the related-course dropdown
  onClose,
  onSubmitted,     // called after success, so the page can reload
}) {
  const [reasonType, setReasonType] = useState(REASONS[0].value);
  const [relatedCourseCode, setRelatedCourseCode] = useState("");
  const [reason, setReason] = useState("");
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);

  async function handleSubmit(e) {
    e.preventDefault();
    try {
      setSaving(true);
      setError("");
      await requestMandatoryRemoval(studentId, course.code, {
        reasonType,
        reason,
        relatedCourseCode:
          reasonType === "deferral_restricted_pair" ? relatedCourseCode : undefined,
      });
      onSubmitted();
    } catch (err) {
      setError(
        err.response?.data?.error?.message || "Could not submit the request."
      );
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <form
        className="courses-panel modal-card"
        onClick={(e) => e.stopPropagation()}
        onSubmit={handleSubmit}
      >
        <div className="section-heading">
          <h2>Request removal</h2>
          <p>{course.code} – {course.name}</p>
        </div>

        {error && <div className="assign-feedback error">{error}</div>}

        <div className="lookup-form">
          <label htmlFor="removal-reason-type">Reason type</label>
          <select
            id="removal-reason-type"
            value={reasonType}
            onChange={(e) => setReasonType(e.target.value)}
          >
            {REASONS.map((r) => (
              <option key={r.value} value={r.value}>{r.label}</option>
            ))}
          </select>

          {reasonType === "deferral_restricted_pair" && (
            <>
              <label htmlFor="removal-related" style={{ marginTop: "14px" }}>
                Other course in the same term
              </label>
              <select
                id="removal-related"
                value={relatedCourseCode}
                onChange={(e) => setRelatedCourseCode(e.target.value)}
                required
              >
                <option value="">Select a course</option>
                {remaining
                  .filter((c) => c.code !== course.code)
                  .map((c) => (
                    <option key={c.code} value={c.code}>
                      {c.code} – {c.name}
                    </option>
                  ))}
              </select>
            </>
          )}

          <label htmlFor="removal-reason" style={{ marginTop: "14px" }}>
            Explanation
          </label>
          <textarea
            id="removal-reason"
            rows={4}
            maxLength={1000}
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            required
          />

          <div className="lookup-row" style={{ marginTop: "14px" }}>
            <button type="submit" className="button primary" disabled={saving}>
              {saving ? "Submitting..." : "Submit request"}
            </button>
            <button type="button" className="button secondary" onClick={onClose}>
              Cancel
            </button>
          </div>
        </div>
      </form>
    </div>
  );
}