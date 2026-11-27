import { useEffect, useState } from "react";
import { Link, useParams } from "react-router-dom";
import { ArrowLeft, ArrowRight, CircleAlert, Check, X, AlertTriangle } from "lucide-react";

import { getStaffSlotChangeRequest, resolveStaffSlotChangeRequest } from "../services/staffSlotChangeService.js";
import PersonCard, { FactsGrid } from "../components/PersonCard.jsx";
import { useConfirm, useToast } from "../components/feedbackContext.js";
import { slotNumberTitle } from "../utils/slotLabel.js";

const formatDate = (value) =>
  value
    ? new Date(value).toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric", timeZone: "Africa/Cairo" })
    : "—";

const slotText = (slot) => `${slot.type === "Lecture" ? `Lecture group ${slot.groupNumber}` : `${slot.type} ${slot.groupNumber}`} · ${slot.day} ${slot.startTime}–${slot.endTime} · ${slot.room}`;

// Requirement 46: one slot-change request in full
function StaffSlotChangeDetail() {
  const { requestId } = useParams();

  const [request, setRequest] = useState(null);
  const [error, setError] = useState("");
  const [resolving, setResolving] = useState(false);
  const confirm = useConfirm();
  const toast = useToast();

  // No decision is picked until Approve or Reject is clicked; the slots appear only after Approve
  const [resolution, setResolution] = useState({
    status: "",
    replacementSlotId: "",
    responseNote: "",
  });

  useEffect(() => {
    let cancelled = false;

    setRequest(null);
    setError("");

    getStaffSlotChangeRequest(requestId)
      .then((data) => !cancelled && setRequest(data))
      .catch((err) => !cancelled && setError(err.response?.data?.message || "The request could not be loaded."));

    return () => {
      cancelled = true;
    };
  }, [requestId]);

  const handleResolve = async (e) => {
    e.preventDefault();
    setResolving(true);
    setError("");

    try {
      await resolveStaffSlotChangeRequest(requestId, resolution);
      // Refresh data
      const updated = await getStaffSlotChangeRequest(requestId);
      setRequest(updated);
      toast.success(resolution.status === "Approved" ? "Request approved. The student was notified." : "Request rejected. The student was notified.");
    } catch (err) {
      // A refused answer (clash, full slot, ...) is shown in a dialog; the page and the choices stay as they were
      const code = err.response?.data?.code;
      const title =
        code === "TIMETABLE_CLASH" ? "Timetable clash" : code === "SLOT_FULL" ? "Slot is full" : "Response not sent";

      confirm({
        title,
        message: err.response?.data?.message || "The request could not be resolved.",
        confirmLabel: "OK",
        tone: "danger",
        hideCancel: true,
      });

      // The request was answered or withdrawn meanwhile: show its current state
      if (code === "REQUEST_NOT_PENDING") {
        getStaffSlotChangeRequest(requestId).then(setRequest).catch(() => {});
      }
    } finally {
      setResolving(false);
    }
  };



  if (error) {
    return (
      <div className="ss-detail">

        <div className="error-card" role="alert">
          <CircleAlert size={20} />
          <div>
            <strong>Request not available</strong>
            <span>{error}</span>
          </div>
        </div>
      </div>
    );
  }

  if (!request) return <p className="pw-empty">Loading request...</p>;

  const seatsLeft =
    request.currentSlot.maxCapacity == null ? null : request.currentSlot.maxCapacity - request.currentSlot.assignedCount;

  return (
    <div className="ss-detail">

      <PersonCard
        name={request.student.fullName}
        email={request.student.email}
        line={`${request.student.studentId} · ${request.student.major} · Semester ${request.student.semester}`}
        side={<span className={`sc-status ${request.status.toLowerCase()}`}>{request.status}</span>}
        factsTitle="The request"
        facts={[
          ["Course", `${request.course?.code} · ${request.course?.name}`],
          ["Current slot", slotText(request.currentSlot)],
          ["Seats in that slot", seatsLeft == null ? null : `${request.currentSlot.assignedCount} of ${request.currentSlot.maxCapacity} taken`],
          ["Submitted", formatDate(request.submittedAt)],
          ["Advisor", request.advisor?.fullName ?? "Not assigned"],
        ]}
      >
        <div className="sd-section">
          <h2>Student's preference</h2>
          <p className="sd-note">{request.note || "No preference was given."}</p>
        </div>

        <div className="sd-section">
          <h2>The schedule</h2>
          <FactsGrid
            items={[
              ["Term", request.term?.label],
              ["Schedule status", request.schedule?.status],
              ["Waiting for", request.schedule?.blockingStep],
              ["Advising deadline", formatDate(request.term?.advisingDeadline)],
            ]}
          />
        </div>

        <div className="sd-section">
          <h2>Response</h2>

          {request.response ? (
            <>
              <FactsGrid
                items={[
                  ["Answered by", request.response.answeredBy?.fullName],
                  ["Answered on", formatDate(request.response.answeredAt)],
                ]}
              />

              {request.response.replacementSlot && (
                <p className="sc-replacement">
                  <ArrowRight size={16} /> New slot: {slotText(request.response.replacementSlot)}
                </p>
              )}

              {request.response.note && (
                <div className="ss-note">
                  <small>Response note</small>
                  <p>{request.response.note}</p>
                </div>
              )}
            </>
          ) : request.status === "Withdrawn" ? (
            <p>The student withdrew this request on {formatDate(request.withdrawnAt)}.</p>
          ) : (
            <form onSubmit={handleResolve} className="resp-form">
              <p className="resp-lead">Nobody has answered this request yet.</p>

              <div className="resp-choice" role="radiogroup" aria-label="Decision">
                <button
                  type="button"
                  role="radio"
                  aria-checked={resolution.status === "Approved"}
                  className={`resp-decision approve${resolution.status === "Approved" ? " on" : ""}`}
                  onClick={() => setResolution({ ...resolution, status: "Approved" })}
                >
                  <Check size={14} aria-hidden="true" /> Approve
                </button>

                <button
                  type="button"
                  role="radio"
                  aria-checked={resolution.status === "Rejected"}
                  className={`resp-decision reject${resolution.status === "Rejected" ? " on" : ""}`}
                  onClick={() => setResolution({ ...resolution, status: "Rejected", replacementSlotId: "" })}
                >
                  <X size={14} aria-hidden="true" /> Reject
                </button>
              </div>

              {resolution.status === "Approved" && (
                <div className="resp-block">
                  <h3>Choose the new slot</h3>

                  {request.alternatives?.length === 0 && <p className="sd-note">No alternative slots are available.</p>}

                  <div className="resp-slots">
                    {request.alternatives?.map((slot) => {
                      const selected = resolution.replacementSlotId === slot.slotId;

                      return (
                        <button
                          key={slot.slotId}
                          type="button"
                          aria-pressed={selected}
                          disabled={!slot.available}
                          className={`resp-slot${selected ? " selected" : ""}`}
                          onClick={() => setResolution({ ...resolution, replacementSlotId: selected ? "" : slot.slotId })}
                        >
                          <strong>
                            {slot.day} {slot.startTime}–{slot.endTime}
                          </strong>
                          <span>
                            {slotNumberTitle(slot.type, slot.groupNumber)} · {slot.room}
                          </span>
                          <small>{slot.available ? `${slot.remainingCapacity} seats left` : "Full"}</small>
                          {slot.clashes && (
                            <small className="clash">
                              <AlertTriangle size={12} aria-hidden="true" /> Clashes with the schedule
                            </small>
                          )}
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}

              {resolution.status && (
                <div className="resp-block">
                  <h3>Note to the student</h3>
                  <textarea
                    rows={3}
                    value={resolution.responseNote}
                    onChange={(e) => setResolution({ ...resolution, responseNote: e.target.value })}
                    placeholder="Optional. Explain the decision to the student"
                  />
                </div>
              )}

              {resolution.status && (
                <div className="resp-submit">
                  {resolution.status === "Approved" && !resolution.replacementSlotId && (
                    <small className="resp-hint">Choose the new slot to approve.</small>
                  )}
                  <button
                    type="submit"
                    className="button primary"
                    disabled={resolving || (resolution.status === "Approved" && !resolution.replacementSlotId)}
                  >
                    {resolving ? "Sending..." : "Submit response"}
                  </button>
                </div>
              )}
            </form>
          )}
        </div>
      </PersonCard>
    </div>
  );
}

export default StaffSlotChangeDetail;
