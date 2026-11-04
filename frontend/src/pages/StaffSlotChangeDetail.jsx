import { useEffect, useState } from "react";
import { Link, useParams } from "react-router-dom";
import { ArrowLeft, ArrowRight, CircleAlert } from "lucide-react";

import { getStaffSlotChangeRequest } from "../services/staffSlotChangeService.js";

const formatDate = (value) =>
  value
    ? new Date(value).toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric", timeZone: "Africa/Cairo" })
    : "—";

const slotText = (slot) => `${slot.type} group ${slot.groupNumber} · ${slot.day} ${slot.startTime}–${slot.endTime} · ${slot.room}`;

function Row({ label, children }) {
  return (
    <div className="details-row">
      <span>{label}</span>
      <strong>{children ?? "—"}</strong>
    </div>
  );
}

// Requirement 46: one slot-change request in full
function StaffSlotChangeDetail() {
  const { requestId } = useParams();

  const [request, setRequest] = useState(null);
  const [error, setError] = useState("");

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

  const back = (
    <Link to="/slot-change-requests" className="button secondary">
      <ArrowLeft size={16} /> Back to requests
    </Link>
  );

  if (error) {
    return (
      <div className="ss-detail">
        <div>{back}</div>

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
      <div>{back}</div>

      <section className="student-details-header">
        <div>
          <h1>{request.student.fullName}</h1>
          <p>
            {request.student.studentId} · {request.course?.code} {request.slotType.toLowerCase()}
          </p>
        </div>

        <span className={`sc-status ${request.status.toLowerCase()}`}>{request.status}</span>
      </section>

      <div className="student-details-grid">
        <section className="student-details-card">
          <h2>The request</h2>

          <Row label="Course">
            {request.course?.code} · {request.course?.name}
          </Row>
          <Row label="Component">{request.slotType}</Row>
          <Row label="Current slot">{slotText(request.currentSlot)}</Row>
          <Row label="Seats in that slot">
            {seatsLeft == null ? "—" : `${request.currentSlot.assignedCount} of ${request.currentSlot.maxCapacity} taken`}
          </Row>
          <Row label="Submitted">{formatDate(request.submittedAt)}</Row>

          <div className="ss-note">
            <small>Student's preference</small>
            <p>{request.note || "No preference was given."}</p>
          </div>
        </section>

        <section className="student-details-card">
          <h2>The student</h2>

          <Row label="Name">{request.student.fullName}</Row>
          <Row label="Student ID">{request.student.studentId}</Row>
          <Row label="Email">{request.student.email}</Row>
          <Row label="Program">
            {request.student.major} · semester {request.student.semester}
          </Row>
          <Row label="Advisor">{request.advisor?.fullName ?? "Not assigned"}</Row>
        </section>

        <section className="student-details-card">
          <h2>The schedule</h2>

          <Row label="Term">{request.term?.label}</Row>
          <Row label="Schedule status">{request.schedule?.status}</Row>
          <Row label="Waiting for">{request.schedule?.blockingStep}</Row>
          <Row label="Advising deadline">{formatDate(request.term?.advisingDeadline)}</Row>
        </section>

        <section className="student-details-card">
          <h2>Response</h2>

          {request.response ? (
            <>
              <Row label="Decision">{request.status}</Row>
              <Row label="Answered by">{request.response.answeredBy?.fullName}</Row>
              <Row label="Answered on">{formatDate(request.response.answeredAt)}</Row>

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
            <p>Nobody has answered this request yet.</p>
          )}
        </section>
      </div>
    </div>
  );
}

export default StaffSlotChangeDetail;
