import { useCallback, useEffect, useState } from "react";
import { CircleAlert, HandHelping, Send, X } from "lucide-react";

import ExplainedButton from "./ExplainedButton.jsx";
import { errorText, formatDate } from "./GraduationPlanParts.jsx";
import { AssignmentProgress } from "./PeerTutoringParts.jsx";
import { useConfirm, useToast } from "./feedbackContext.js";
import { assignTutoring, closeAssignment, getStudentTutoring } from "../services/peerTutoringService.js";

/*
| Sprint 3 - Peer tutoring, flow step 4 (Student details > Tutoring)
| The Advisor asks their student to attend tutoring sessions in a course and
| follows the progress. The Coordinator sees the same page without the form.
*/

const NOTE_MAX = 500;
const todayPlus = (days) => {
  const date = new Date();
  date.setDate(date.getDate() + days);
  return date.toLocaleDateString("en-CA"); // YYYY-MM-DD
};

function AssignForm({ data, busy, onAssign }) {
  const open = new Set(data.assignments.filter((a) => a.active).map((a) => a.course.code));
  const choices = data.courses.filter((c) => !open.has(c.code));
  const [courseCode, setCourseCode] = useState(choices[0]?.code ?? "");
  const [targetSessions, setTargetSessions] = useState(3);
  const [dueDate, setDueDate] = useState(todayPlus(21));
  const [note, setNote] = useState("");

  if (!choices.length) {
    return <p className="gp-muted">There are no other courses with approved tutors to assign right now.</p>;
  }

  const chosen = choices.find((c) => c.code === courseCode);

  return (
    <form
      className="gp-exit-form"
      onSubmit={(event) => {
        event.preventDefault();
        onAssign({ courseCode, targetSessions, dueDate, note }, () => setNote(""));
      }}
    >
      <div className="pt-inline-form">
        <label className="gp-note">
          Course
          <select value={courseCode} onChange={(e) => setCourseCode(e.target.value)}>
            {choices.map((c) => (
              <option key={c.code} value={c.code}>
                {c.code} · {c.name}
                {c.reason ? ` (${c.reason.toLowerCase()})` : ""}
              </option>
            ))}
          </select>
        </label>
        <label className="gp-note pt-hours">
          Sessions
          <select value={targetSessions} onChange={(e) => setTargetSessions(Number(e.target.value))}>
            {Array.from({ length: data.rules.sessions.max - data.rules.sessions.min + 1 }, (_, i) => data.rules.sessions.min + i).map((n) => (
              <option key={n} value={n}>
                {n}
              </option>
            ))}
          </select>
        </label>
        <label className="gp-note pt-date">
          Due date (optional)
          <input type="date" value={dueDate} min={todayPlus(1)} onChange={(e) => setDueDate(e.target.value)} />
        </label>
      </div>
      {chosen && (
        <p className="gp-muted">
          {chosen.tutors} approved {chosen.tutors === 1 ? "tutor" : "tutors"} for {chosen.code}.
          {chosen.reason ? ` ${data.student.fullName}: ${chosen.reason.toLowerCase()}.` : ""}
        </p>
      )}
      <label className="gp-note">
        Note to the student (optional)
        <textarea
          value={note}
          rows={2}
          maxLength={NOTE_MAX}
          placeholder="For example: focus on trees and graphs before the final"
          onChange={(e) => setNote(e.target.value)}
        />
      </label>
      <div className="gp-actions">
        <span />
        <ExplainedButton type="submit" className="button primary" busy={busy} disabledReason={!courseCode ? "Choose a course first." : null}>
          <Send size={15} /> Assign tutoring
        </ExplainedButton>
      </div>
    </form>
  );
}

function AssignmentCard({ assignment, canClose, busy, onClose }) {
  return (
    <article className={`gp-exit status-${assignment.state === "Completed" ? "approved" : ["Overdue", "Closed"].includes(assignment.state) ? "rejected" : "pending"}`}>
      <AssignmentProgress assignment={assignment} showSessions />
      <div className="gp-muted">
        Assigned {formatDate(assignment.createdAt)}
        {assignment.advisor ? ` by ${assignment.advisor.fullName}` : ""}
        {assignment.closedAt ? ` · closed ${formatDate(assignment.closedAt)}` : ""}
        {assignment.completedAt ? ` · completed ${formatDate(assignment.completedAt)}` : ""}
      </div>
      {canClose && assignment.active && (
        <div className="gp-actions">
          <span />
          <button type="button" className="button secondary danger" disabled={busy} onClick={() => onClose(assignment)}>
            <X size={15} /> Close assignment
          </button>
        </div>
      )}
    </article>
  );
}

function TutoringAssignments({ studentId }) {
  const toast = useToast();
  const confirm = useConfirm();
  const [data, setData] = useState(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [formKey, setFormKey] = useState(0);

  const load = useCallback(async () => {
    setError("");
    try {
      setData(await getStudentTutoring(studentId));
    } catch (err) {
      setError(errorText(err, "Tutoring could not be loaded."));
    }
  }, [studentId]);

  useEffect(() => {
    load();
  }, [load]);

  async function assign(values, reset) {
    const confirmed = await confirm({
      title: `Assign ${values.courseCode} tutoring?`,
      message: `${data.student.fullName} will be asked to attend ${values.targetSessions} ${values.targetSessions === 1 ? "session" : "sessions"}${
        values.dueDate ? ` by ${values.dueDate}` : ""
      } and will be notified.`,
      confirmLabel: "Assign tutoring",
    });
    if (!confirmed) return;

    setBusy(true);
    try {
      const result = await assignTutoring(studentId, values);
      toast.success(result.message, "Tutoring assigned");
      reset();
      setFormKey((k) => k + 1);
    } catch (err) {
      toast.error(errorText(err, "Tutoring could not be assigned."), "Could not assign");
    } finally {
      await load();
      setBusy(false);
    }
  }

  async function close(assignment) {
    const confirmed = await confirm({
      title: `Close the ${assignment.course.code} tutoring?`,
      message: `${data.student.fullName} will be told the tutoring is no longer required.`,
      confirmLabel: "Close assignment",
      tone: "danger",
    });
    if (!confirmed) return;

    setBusy(true);
    try {
      const result = await closeAssignment(assignment.id);
      toast.success(result.message, "Closed");
    } catch (err) {
      toast.error(errorText(err, "The assignment could not be closed."), "Could not close");
    } finally {
      await load();
      setBusy(false);
    }
  }

  if (error) {
    return (
      <div className="error-card" role="alert">
        <CircleAlert size={20} />
        <div>
          <strong>Something went wrong</strong>
          <span>{error}</span>
        </div>
        <button type="button" className="button secondary" onClick={load}>
          Try again
        </button>
      </div>
    );
  }

  if (!data) return <p className="gp-empty">Loading...</p>;

  return (
    <div className="gp-page pt-embedded">
      {data.canAssign && (
        <section className="gp-card">
          <h2>
            <HandHelping size={18} /> Assign peer tutoring
          </h2>
          <p className="gp-muted">
            Ask {data.student.fullName} to attend sessions with an approved peer tutor. Completed sessions in the course count
            towards the target, and you are notified when it is reached, missed or overdue.
          </p>
          {data.noTutors.length > 0 && (
            <p className="gp-muted">No tutors yet for: {data.noTutors.join(", ")}.</p>
          )}
          <AssignForm key={formKey} data={data} busy={busy} onAssign={assign} />
        </section>
      )}

      <section className="gp-card">
        <h2>Tutoring assignments</h2>
        {data.assignments.length === 0 ? (
          <p className="gp-muted">{data.student.fullName} has no tutoring assignments.</p>
        ) : (
          data.assignments.map((a) => <AssignmentCard key={a.id} assignment={a} canClose={data.canAssign} busy={busy} onClose={close} />)
        )}
      </section>
    </div>
  );
}

export default TutoringAssignments;
