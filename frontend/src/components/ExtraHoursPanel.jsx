import { useEffect, useState } from "react";
import ExtraHoursHistory, { ExtraHoursStatus } from "./ExtraHoursHistory.jsx";
import { Link } from "react-router-dom";
import { Info, Lock } from "lucide-react";
import { useConfirm, useToast } from "./feedbackContext.js";
import {
  requestExtraHours,
  updateExtraHoursRequest,
  getStudentExtraHoursRequests,
  withdrawExtraHoursRequest,
} from "../services/advisingService";
import { useAuth } from "../context/useAuth.js";

const REPEATED_PRICE = 1000; // EGP per hour, preview only
const NEW_PRICE = 800;
const DECISION_LABELS = {
  pending: "Pending",
  approved: "Approved",
  rejected: "Rejected",
  withdrawn: "Withdrawn",
};

// A reason the request form is unavailable: what it is, why, and a link to the fix when there is one
function Notice({ title, children, to, linkLabel }) {
  return (
    <div className="xh-notice" role="status">
      <Lock size={26} aria-hidden="true" />
      <strong>{title}</strong>
      <p>{children}</p>
      {to && (
        <Link className="button secondary" to={to}>
          {linkLabel}
        </Link>
      )}
    </div>
  );
}

function errorMessage(err, fallback) {
  return err?.response?.data?.error?.message || err?.response?.data?.message || fallback;
}

export default function ExtraHoursPanel({ studentId, history, canRequest }) {
  const { user } = useAuth();
  const confirm = useConfirm();
  const toast = useToast();
  const [requests, setRequests] = useState([]);
  const [selected, setSelected] = useState({}); // { courseCode: hours }
  const [note, setNote] = useState("");
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);
  const [withdrawingId, setWithdrawingId] = useState(null);
  const [withdrawError, setWithdrawError] = useState("");
  const [editingId, setEditingId] = useState(null); // the pending request loaded into the form, if any

  const courses = history?.remaining || [];
  const currentSeason = history?.currentTerm?.season;
  const currentSemester = history?.student?.currentSemester;
  const isAvailableForCurrentSemester = (course) =>
    Boolean(
      currentSeason &&
        Number.isInteger(currentSemester) &&
        course.offeringSeason?.includes(currentSeason) &&
        Number.isInteger(course.recommendedSemester) &&
        course.recommendedSemester % 2 === currentSemester % 2
    );
  const availableCourses = currentSeason && Number.isInteger(currentSemester)
    ? courses.filter(isAvailableForCurrentSemester)
    : [];
  const extraHoursAllowance = history?.extraHoursAllowance;

  // A course in another open request (pending, or approved and not cancelled or refunded) cannot be chosen again.
  // The request being edited does not count as another request.
  const otherOpen = requests.filter(
    (r) =>
      r._id !== editingId &&
      (r.decision === "pending" ||
        (r.decision === "approved" && !["cancelled", "refunded"].includes(r.settlementStatus)))
  );
  const alreadyRequested = new Map(
    otherOpen.flatMap((r) => r.items.map((i) => [i.courseCode, r.decision === "pending" ? "pending request" : "approved request"]))
  );
  // Hours in other pending requests use up the same allowance
  const otherPendingHours = otherOpen
    .filter((r) => r.decision === "pending")
    .reduce((sum, r) => sum + (r.requestedHours || 0), 0);
  const remainingRequestableHours = Math.max(0, (extraHoursAllowance?.remainingHours ?? 0) - otherPendingHours);
  const repeatedCodes = new Set(
    (history?.mandatoryCandidates || []).filter((c) => c.reason === "Failed").map((c) => c.code)
  );

  async function loadRequests() {
    try {
      const data = await getStudentExtraHoursRequests(studentId);
      setRequests(data.requests || []);
    } catch {
      setRequests([]);
    }
  }

  async function handleWithdraw(request) {
    const confirmed = await confirm({
      title: "Withdraw this request?",
      message: "The pending extra-hours request will be withdrawn and cannot be approved.",
      confirmLabel: "Withdraw request",
      tone: "danger",
    });
    if (!confirmed) return;

    setWithdrawingId(request._id);
    setWithdrawError("");
    try {
      await withdrawExtraHoursRequest(request._id);
      toast.success("Extra-hours request withdrawn.");
      if (editingId === request._id) cancelEdit();
      await loadRequests();
    } catch (err) {
      setWithdrawError(errorMessage(err, "Could not withdraw the extra-hours request."));
      await loadRequests();
    } finally {
      setWithdrawingId(null);
    }
  }

  // Loads a pending request into the form; its own courses stay selectable while it is being edited
  function startEdit(request) {
    setEditingId(request._id);
    setSelected(Object.fromEntries(request.items.map((i) => [i.courseCode, i.hours])));
    setNote(request.note || "");
    setError("");
    document.getElementById("extra-hours-form")?.scrollIntoView({ behavior: "smooth", block: "start" });
  }

  function cancelEdit() {
    setEditingId(null);
    setSelected({});
    setNote("");
    setError("");
  }

  useEffect(() => {
    loadRequests();
  }, [studentId]); // eslint-disable-line react-hooks/exhaustive-deps

  function toggleCourse(course) {
    if (!isAvailableForCurrentSemester(course) || alreadyRequested.has(course.code)) return;

    setSelected((prev) => {
      const next = { ...prev };
      if (next[course.code] !== undefined) delete next[course.code];
      else next[course.code] = course.creditHours;
      return next;
    });
  }

  const lines = availableCourses
    .filter((c) => selected[c.code] !== undefined && !alreadyRequested.has(c.code))
    .map((c) => {
      const hours = Number(selected[c.code]) || 0;
      const repeated = repeatedCodes.has(c.code);
      const price = repeated ? REPEATED_PRICE : NEW_PRICE;
      return { code: c.code, name: c.name, max: c.creditHours, hours, repeated, price, subtotal: hours * price };
    });
  const totalHours = lines.reduce((s, l) => s + l.hours, 0);
  const totalCost = lines.reduce((s, l) => s + l.subtotal, 0);

  async function handleSubmit(e) {
    e.preventDefault();
    if (totalHours > remainingRequestableHours) {
      setError(`Only ${remainingRequestableHours} additional credit hours remain under the student's allowance.`);
      return;
    }
    try {
      setSaving(true);
      setError("");
      const payload = { items: lines.map((l) => ({ courseCode: l.code, hours: l.hours })), note };
      if (editingId) {
        await updateExtraHoursRequest(editingId, payload);
        toast.success("Extra-hours request updated.");
      } else {
        await requestExtraHours(studentId, payload);
        toast.success("Extra-hours request submitted.");
      }
      setEditingId(null);
      setSelected({});
      setNote("");
      await loadRequests();
    } catch (err) {
      setError(
        errorMessage(err, editingId ? "Could not update the extra-hours request." : "Could not submit the extra-hours request.")
      );
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="extra-hours-view acad-card">
      <div className="xh-head">
        <h2>Extra credit hours</h2>

        <details className="xh-info">
          <summary>
            <Info size={15} aria-hidden="true" /> How pricing and limits work
          </summary>

          <ul>
            <li>Probation students cannot receive extra hours.</li>
            <li>Only courses offered this season, in the student's odd or even semester group, can be requested.</li>
            <li>
              New-course hours cost EGP {NEW_PRICE} each. Repeated-course hours cost EGP {REPEATED_PRICE} each.
            </li>
          </ul>
        </details>
      </div>

      {extraHoursAllowance && currentSeason && (
        <div className="xh-chips">
          <span>
            <small>Current schedule</small>
            <b>{extraHoursAllowance.currentHours} h</b>
          </span>
          <span>
            <small>Maximum total</small>
            <b>{extraHoursAllowance.maximumTotalHours} h</b>
          </span>
          <span>
            <small>Can still request</small>
            <b>{remainingRequestableHours} h</b>
          </span>
        </div>
      )}

      {!canRequest ? (
        <Notice title="Only the assigned advisor can request extra hours">
          This student is assigned to another advisor. Ask them to make the request, or ask the coordinator to reassign the student.
        </Notice>
      ) : extraHoursAllowance?.onProbation ? (
        <Notice title="Extra hours aren't available">Probation students cannot receive extra hours.</Notice>
      ) : !currentSeason ? (
        <Notice title="No term in progress">Extra hours can be requested once a term is in progress.</Notice>
      ) : !extraHoursAllowance?.draftExists ? (
        <Notice title="Create the draft schedule first" to={`/students/${studentId}/draft`} linkLabel="Create the draft">
          Extra hours are added on top of the student's draft schedule.
        </Notice>
      ) : !extraHoursAllowance.draftEditable ? (
        <Notice
          title="The schedule is not a draft"
          to={`/advising-schedules/${history?.student?.studentId ?? studentId}`}
          linkLabel="Open the schedule"
        >
          Reopen the schedule to change it, then request the extra hours.
        </Notice>
      ) : extraHoursAllowance.currentHours <= 0 ? (
        <Notice title="The draft has no courses yet" to={`/students/${studentId}/draft`} linkLabel="Open the draft">
          Add courses to the draft before requesting extra hours.
        </Notice>
      ) : (
        <form onSubmit={handleSubmit} id="extra-hours-form">
          {editingId && (
            <div className="xh-editing" role="status">
              <strong>Editing a pending request.</strong> Change the courses, hours or note, then save the changes.
            </div>
          )}
          {error && <div className="assign-feedback error">{error}</div>}

          {courses.length === 0 ? (
            <p className="acad-empty">No remaining courses to request hours for.</p>
          ) : availableCourses.length === 0 ? (
            <p className="acad-empty">
              {currentSeason
                ? `No remaining courses match the student's current semester and ${currentSeason} season.`
                : "No current term is available for extra-hours requests."}
            </p>
          ) : (
            <div className="acad-table">
              <table>
                <thead>
                  <tr>
                    <th></th>
                    <th>Code</th>
                    <th>Course</th>
                    <th>Course hours</th>
                    <th>Requested hours</th>
                    <th>Type</th>
                    <th>Subtotal (EGP)</th>
                  </tr>
                </thead>
                <tbody>
                  {availableCourses.map((c) => {
                    const line = lines.find((l) => l.code === c.code);
                    const lockedBy = alreadyRequested.get(c.code);
                    return (
                      <tr key={c.code} className={lockedBy ? "xh-locked" : undefined}>
                        <td>
                          <input
                            type="checkbox"
                            checked={Boolean(line)}
                            disabled={Boolean(lockedBy)}
                            onChange={() => toggleCourse(c)}
                            aria-label={`Select ${c.code}`}
                          />
                        </td>
                        <td>{c.code}</td>
                        <td>
                          {c.name}
                          {lockedBy && <small className="xh-locked-note">Already in a {lockedBy}</small>}
                        </td>
                        <td>{c.creditHours}</td>
                        <td>
                          {line ? (
                            <input
                              type="number"
                              min="1"
                              max={c.creditHours}
                              value={selected[c.code]}
                              onChange={(e) =>
                                setSelected((prev) => ({ ...prev, [c.code]: e.target.value }))
                              }
                              style={{ width: "70px" }}
                            />
                          ) : (
                            "—"
                          )}
                        </td>
                        <td>{line ? (line.repeated ? "Repeated" : "New") : "—"}</td>
                        <td>{line ? line.subtotal : "—"}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}

          <p style={{ marginTop: "12px" }}>
            <strong>Total requested hours:</strong> {totalHours} &nbsp;|&nbsp;
            <strong>Estimated cost:</strong> EGP {totalCost}
          </p>
          {totalHours > remainingRequestableHours && (
            <p className="error-message" role="alert">
              This request exceeds the {remainingRequestableHours} remaining credit hours
              {otherPendingHours > 0 ? ` (other pending requests already hold ${otherPendingHours})` : ""}.
            </p>
          )}

          <div className="lookup-form">
            <label htmlFor="extra-hours-note">Note (optional)</label>
            <textarea
              id="extra-hours-note"
              rows={3}
              maxLength={1000}
              value={note}
              onChange={(e) => setNote(e.target.value)}
            />
            <div className="lookup-row" style={{ marginTop: "12px" }}>
              <button
                type="submit"
                className="button primary"
                disabled={saving || lines.length === 0 || totalHours > remainingRequestableHours}
              >
                {saving ? (editingId ? "Saving..." : "Submitting...") : editingId ? "Save changes" : "Submit request"}
              </button>
              {editingId && (
                <button type="button" className="button secondary" onClick={cancelEdit} disabled={saving}>
                  Cancel editing
                </button>
              )}
            </div>
          </div>
        </form>
      )}

      <h3 style={{ marginTop: "24px" }}>Submitted requests</h3>
      {withdrawError && <p className="error-message" role="alert">{withdrawError}</p>}
      {requests.length === 0 ? (
        <p className="acad-empty">No extra-hours requests yet.</p>
      ) : (
        <div className="eh-cards">
          {requests.map((r, index) => {
            const mine =
              canRequest &&
              r.decision === "pending" &&
              String(r.advisor?._id || r.advisor || "") === String(user?._id || user?.id || "");

            return (
              <article key={r._id} className="eh-card">
                <header className="eh-card-head">
                  <div>
                    <strong>Submitted {new Date(r.createdAt).toLocaleDateString()}</strong>
                    <small>
                      {r.requestedHours} hour{r.requestedHours === 1 ? "" : "s"} · EGP {r.totalCost}
                    </small>
                  </div>
                  <ExtraHoursStatus request={r} />
                </header>

                <ul className="eh-card-courses">
                  {r.items.map((i) => (
                    <li key={i.courseCode}>
                      <span>{i.courseCode}{i.courseName ? ` – ${i.courseName}` : ""}</span>
                    </li>
                  ))}
                </ul>

                <details className="eh-card-history" open={index === 0}>
                  <summary>Status and decision history</summary>
                  <ExtraHoursHistory request={r} />
                </details>

                {mine && (
                  <div className="eh-card-actions">
                    <button
                      type="button"
                      className="button primary"
                      disabled={Boolean(withdrawingId) || editingId === r._id}
                      onClick={() => startEdit(r)}
                    >
                      {editingId === r._id ? "Editing above" : "Edit request"}
                    </button>
                    <button
                      type="button"
                      className="button reject"
                      disabled={Boolean(withdrawingId)}
                      onClick={() => handleWithdraw(r)}
                    >
                      {withdrawingId === r._id ? "Withdrawing..." : "Withdraw request"}
                    </button>
                  </div>
                )}
              </article>
            );
          })}
        </div>
      )}
    </div>
  );
}