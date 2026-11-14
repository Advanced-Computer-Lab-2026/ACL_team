import { useCallback, useEffect, useState } from "react";
import { ClipboardCheck, Send } from "lucide-react";

import ExplainedButton from "./ExplainedButton.jsx";
import { useConfirm, useToast } from "./feedbackContext.js";
import { errorText, formatDate } from "./GraduationPlanParts.jsx";
import { getExitExamContext, getMyExitExamRequests, requestExitExam } from "../services/exitExamService.js";
import "../styles/graduation-plans.css";

// Member 7 - Exit exams (Reqs 108, 109, 115): pieces used on the plan pages

const TEXT_MAX = 1000;

// One request with its status and the Coordinator's response
export function ExitExamCard({ request, showStudent = false, children }) {
  return (
    <article className={`gp-exit status-${request.status.toLowerCase()}`}>
      <header>
        <div>
          <strong>
            {request.course.code} {request.course.name ? `· ${request.course.name}` : ""}
          </strong>
          <div className="gp-muted">
            {showStudent && request.student ? `${request.student.fullName} (${request.student.studentId}) · ` : ""}
            Requested by {request.advisor?.fullName ?? "the advisor"} on {formatDate(request.submittedAt)}
          </div>
        </div>
        <span className={`gp-status ${request.status.toLowerCase()}`}>{request.status}</span>
      </header>

      <p>
        <small className="gp-muted">Why it cannot be placed</small>
        <br />
        {request.reason}
      </p>

      {request.status !== "Pending" && (
        <div className={`gp-decision ${request.status === "Approved" ? "accepted" : "rejected"}`}>
          <small>
            {request.status} by {request.decidedBy?.fullName ?? "the coordinator"} on {formatDate(request.decidedAt)}
          </small>
          {request.responseNote && <p>{request.responseNote}</p>}
        </div>
      )}

      {children}
    </article>
  );
}

/*
| Req 108: on the Advisor's plan editor. Shows whether an exit exam can be requested
| (exactly one remaining failed course) and the student's requests so far.
*/
export function ExitExamPanel({ studentId, onChanged }) {
  const toast = useToast();
  const confirm = useConfirm();

  const [data, setData] = useState(null);
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const load = useCallback(async () => {
    setError("");
    try {
      setData(await getExitExamContext(studentId));
    } catch (err) {
      setError(errorText(err, "Exit-exam information could not be loaded."));
    }
  }, [studentId]);

  useEffect(() => {
    load();
  }, [load]);

  async function submit(event) {
    event.preventDefault();

    const course = data.eligibleCourse;
    const confirmed = await confirm({
      title: "Request an exit exam?",
      message: `The coordinator will decide whether ${course.code} can be covered by an exit exam instead of being placed in the plan.`,
      confirmLabel: "Send request",
    });

    if (!confirmed) return;

    setBusy(true);
    try {
      const result = await requestExitExam(studentId, course.code, reason);
      toast.success(result.message, "Request sent");
      setReason("");
      await load();
      onChanged?.();
    } catch (err) {
      toast.error(errorText(err, "The request could not be sent."), "Could not send");
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="gp-card">
      <h2>
        <ClipboardCheck size={18} /> Exit exam
      </h2>
      <p className="gp-muted">
        For a student with exactly one remaining failed course that cannot be repeated before graduation. If the
        coordinator approves, that course can stay out of the plan.
      </p>

      {error && <p className="gp-empty">{error}</p>}

      {data && data.canRequest && (
        <form className="gp-exit-form" onSubmit={submit}>
          <p>
            Course: <strong>{data.eligibleCourse.code}</strong> · {data.eligibleCourse.name}
            {data.eligibleCourse.offeringSeason.length ? ` (offered in ${data.eligibleCourse.offeringSeason.join(", ")})` : ""}
          </p>
          <label className="gp-note">
            Why can't it be placed in the next Winter, Spring or Summer term?
            <textarea
              value={reason}
              rows={3}
              maxLength={TEXT_MAX}
              placeholder="For example: not offered in any of the next terms, or no valid placement remains"
              onChange={(e) => setReason(e.target.value)}
            />
          </label>
          <div className="gp-actions">
            <span />
            <ExplainedButton
              type="submit"
              className="button primary"
              busy={busy}
              disabledReason={reason.trim() ? null : "Write why the course can't be placed in the next terms first."}
              warningTitle="A reason is required"
            >
              <Send size={15} /> {busy ? "Sending..." : "Request exit exam"}
            </ExplainedButton>
          </div>
        </form>
      )}

      {data && !data.canRequest && data.reason && <p className="gp-muted">{data.reason}</p>}

      {data?.requests.map((request) => (
        <ExitExamCard key={request.id} request={request} />
      ))}
    </section>
  );
}

// Req 115: the advising student's exit-exam requests, on "My graduation plan"
export function MyExitExamRequests() {
  const [requests, setRequests] = useState(null);

  useEffect(() => {
    getMyExitExamRequests()
      .then(setRequests)
      .catch(() => setRequests([]));
  }, []);

  if (!requests || requests.length === 0) return null;

  return (
    <section className="gp-card">
      <h2>
        <ClipboardCheck size={18} /> Exit-exam requests
      </h2>
      {requests.map((request) => (
        <ExitExamCard key={request.id} request={request} />
      ))}
    </section>
  );
}
