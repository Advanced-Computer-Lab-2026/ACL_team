import { useCallback, useEffect, useState } from "react";
import { Link, useParams } from "react-router-dom";
import { ArrowLeft, Check, CircleAlert, Lock, MapPin, RefreshCw, RotateCcw, Send, ShieldCheck, Trash2 } from "lucide-react";

import { useConfirm, useToast } from "../components/feedbackContext.js";
import { useAuth } from "../context/useAuth.js";
import {
  assignGroup,
  changeGroup,
  getCourseGroups,
  getDraft,
  getWorkflow,
  markReady,
  processSchedule,
  removeGroup,
  reopenSchedule,
} from "../services/advisingScheduleService.js";

const STEPS = ["Draft", "Ready for review", "Processed"];

// Where a status sits on the three steps: still a draft, with the student or waiting on something, or finished
const stepOf = (status) => (status === "Processed" ? 2 : ["Draft", "Reopened", "Not Started"].includes(status) ? 0 : 1);

const formatWhen = (value) =>
  value
    ? new Date(value).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "Africa/Cairo" })
    : "";

// A group's meetings, e.g. "Saturday 08:15–09:45 · H1"
function Meetings({ meetings }) {
  return (
    <ul className="bs-meetings">
      {meetings.map((m) => (
        <li key={m.slotId}>
          <strong>
            {m.day} {m.startTime}–{m.endTime}
          </strong>
          <span>
            <MapPin size={13} /> {m.room}
          </span>
        </li>
      ))}
    </ul>
  );
}

function GroupCard({ group, hasCurrent, editable, busy, onChoose }) {
  const blocked = !editable || group.full || group.clashes.length > 0;
  const used = group.capacity - group.remaining;

  return (
    <article className={`bs-group${group.assigned ? " assigned" : ""}${group.full ? " full" : ""}`}>
      <header>
        <strong>Group {group.groupNumber}</strong>
        {group.assigned && (
          <span className="bs-badge on">
            <Check size={13} /> Assigned
          </span>
        )}
        {!group.assigned && group.full && <span className="bs-badge off">Full</span>}
      </header>

      <Meetings meetings={group.meetings} />

      <div className="bs-seats">
        <div>
          <i style={{ width: `${group.capacity ? (used / group.capacity) * 100 : 100}%` }} />
        </div>
        <small>
          {group.remaining} of {group.capacity} seats free
        </small>
      </div>

      {group.clashes.length > 0 && !group.assigned && (
        <p className="bs-clash">
          <CircleAlert size={15} /> Overlaps {group.clashes[0].with}
        </p>
      )}

      {!group.assigned && (
        <button type="button" className="button secondary" disabled={blocked || busy} onClick={() => onChoose(group)}>
          {hasCurrent ? "Change to this group" : "Assign this group"}
        </button>
      )}
    </article>
  );
}

// Requirements 75-78: an Advisor or Coordinator builds an advising student's draft schedule
function BuildSchedule() {
  const { studentId } = useParams();
  const toast = useToast();
  const confirm = useConfirm();

  const [draft, setDraft] = useState(null);
  const [workflow, setWorkflow] = useState(null);
  const [reopening, setReopening] = useState(false);
  const [reason, setReason] = useState("");
  const [courseId, setCourseId] = useState("");
  const [groups, setGroups] = useState(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const { user } = useAuth();
  // Advisors came from their own student list, coordinators from the Students page
  const backTo = user?.role === "advisor" ? "/advisor/students" : "/students";

  const loadDraft = useCallback(async () => {
    setLoading(true);
    setError("");

    try {
      const [data, steps] = await Promise.all([getDraft(studentId), getWorkflow(studentId)]);

      setWorkflow(steps);

      setDraft(data);
      setCourseId((current) => (data.courses.some((c) => c.courseId === current) ? current : data.courses[0]?.courseId ?? ""));
    } catch (err) {
      setError(err.response?.data?.message || "The schedule could not be loaded.");
    } finally {
      setLoading(false);
    }
  }, [studentId]);

  const loadGroups = useCallback(async () => {
    if (!courseId) {
      setGroups(null);
      return;
    }

    try {
      setGroups(await getCourseGroups(studentId, courseId));
    } catch (err) {
      setGroups(null);
      toast.error(err.response?.data?.message || "The groups could not be loaded.");
    }
  }, [studentId, courseId, toast]);

  useEffect(() => {
    loadDraft();
  }, [loadDraft]);

  useEffect(() => {
    loadGroups();
  }, [loadGroups]);

  async function refresh() {
    await Promise.all([loadDraft(), loadGroups()]);
  }

  async function act(run, title) {
    setBusy(true);

    try {
      const result = await run();

      toast.success(result.message, title);
    } catch (err) {
      toast.error(err.response?.data?.message || "That could not be done.", "Not done");
    } finally {
      setBusy(false);
      await refresh();
    }
  }

  const choose = (component) => (group) =>
    act(
      () =>
        component.assignedGroup
          ? changeGroup(studentId, courseId, component.type, group.groupNumber)
          : assignGroup(studentId, courseId, component.type, group.groupNumber),
      component.assignedGroup ? "Group changed" : "Group assigned"
    );

  // Requirements 80-82: the steps after the slots are chosen
  async function step(run, title, after) {
    setBusy(true);

    try {
      const result = await run();

      toast.success(result.message, title);
      after?.();
    } catch (err) {
      toast.error(err.response?.data?.message || "That could not be done.", "Not done");
    } finally {
      setBusy(false);
      await refresh();
    }
  }

  async function sendForReview() {
    const confirmed = await confirm({
      title: "Send this schedule to the student?",
      message: "The student will see the complete schedule, read-only, and can ask for slot changes. You can no longer edit the slots.",
      confirmLabel: "Mark ready",
    });

    if (confirmed) await step(() => markReady(studentId), "Ready for review");
  }

  async function process() {
    const confirmed = await confirm({
      title: "Process this schedule?",
      message: "Processing finalises the schedule. The student can still view and download it, but can no longer ask for slot changes.",
      confirmLabel: "Process schedule",
    });

    if (confirmed) await step(() => processSchedule(studentId), "Schedule processed");
  }

  async function reopen(event) {
    event.preventDefault();

    if (!reason.trim()) {
      toast.error("Give a reason for reopening the schedule.", "Reason needed");
      return;
    }

    await step(() => reopenSchedule(studentId, reason), "Schedule reopened", () => {
      setReopening(false);
      setReason("");
    });
  }

  async function remove(component) {
    const confirmed = await confirm({
      title: `Remove the ${component.type.toLowerCase()} group?`,
      message: `${groups.course.code} ${component.type.toLowerCase()} group ${component.assignedGroup} will be removed and its seats freed.`,
      confirmLabel: "Remove group",
      tone: "danger",
    });

    if (confirmed) await act(() => removeGroup(studentId, courseId, component.type), "Group removed");
  }

  if (error) {
    return (
      <div className="bs-page">
        <div>
          <Link to={backTo} className="button secondary">
            <ArrowLeft size={16} /> Back to students
          </Link>
        </div>

        <div className="error-card" role="alert">
          <CircleAlert size={20} />
          <div>
            <strong>Schedule not available</strong>
            <span>{error}</span>
          </div>
        </div>
      </div>
    );
  }

  if (!draft) return <p className="pw-empty">{loading ? "Loading the draft..." : ""}</p>;

  const percent = draft.progress.required ? Math.round((draft.progress.assigned / draft.progress.required) * 100) : 0;

  return (
    <div className="bs-page">
      <div>
        <Link to={backTo} className="button secondary">
          <ArrowLeft size={16} /> Back to students
        </Link>
      </div>

      <div className="page-heading">
        <div>
          <p className="eyebrow">Advising student · {draft.term.label}</p>
          <h1>{draft.student.fullName}</h1>
          <p className="page-description">
            {draft.student.studentId} · schedule status <strong>{draft.schedule.status}</strong>
          </p>
        </div>

        <button type="button" className="button secondary" onClick={refresh} disabled={loading || busy}>
          <RefreshCw size={16} className={loading ? "spin" : ""} /> Refresh
        </button>
      </div>

      {!draft.editable && (
        <div className="sc-banner closed" role="status">
          <Lock size={20} />
          <div>
            <strong>This schedule can't be edited</strong>
            <p>Slots can only be changed while the schedule is a draft.</p>
          </div>
        </div>
      )}

      {workflow && (
        <section className="bw-panel">
          <ol className="bw-steps" aria-label="Schedule steps">
            {STEPS.map((name, index) => (
              <li key={name} className={index < stepOf(workflow.status) ? "done" : index === stepOf(workflow.status) ? "now" : ""}>
                <span>{index < stepOf(workflow.status) ? <Check size={14} /> : index + 1}</span>
                {name}
              </li>
            ))}
          </ol>

          {stepOf(workflow.status) === 1 && workflow.status !== "Ready for Student Review" && (
            <p className="bw-state">
              Status: <strong>{workflow.status}</strong>
            </p>
          )}

          {workflow.issues.length > 0 && stepOf(workflow.status) < 2 && (
            <div className="bw-issues">
              <h3>
                <CircleAlert size={17} /> {stepOf(workflow.status) === 0 ? "Before it can go to the student" : "Needs attention before it can be processed"}
              </h3>

              <ul>
                {workflow.issues.map((issue, index) => (
                  <li key={`${issue.code}-${index}`}>{issue.message}</li>
                ))}
              </ul>
            </div>
          )}

          <div className="bw-actions">
            {stepOf(workflow.status) === 0 && (
              <div>
                <button type="button" className="button primary" disabled={busy || !workflow.actions.markReady.allowed} onClick={sendForReview}>
                  <Send size={16} /> Mark ready for student review
                </button>
                {workflow.actions.markReady.reason && <small>{workflow.actions.markReady.reason}</small>}
              </div>
            )}

            {stepOf(workflow.status) === 1 && (
              <div>
                <button type="button" className="button primary" disabled={busy || !workflow.actions.process.allowed} onClick={process}>
                  <ShieldCheck size={16} /> Process schedule
                </button>
                {workflow.actions.process.reason && <small>{workflow.actions.process.reason}</small>}
              </div>
            )}

            {stepOf(workflow.status) === 2 && !reopening && (
              <div>
                <button type="button" className="button secondary" disabled={busy} onClick={() => setReopening(true)}>
                  <RotateCcw size={16} /> Reopen schedule
                </button>
                <small>Processed on {formatWhen(workflow.processedAt)}.</small>
              </div>
            )}
          </div>

          {reopening && (
            <form className="bw-reopen" onSubmit={reopen}>
              <label htmlFor="reopen-reason">Why is this schedule being reopened?</label>
              <textarea
                id="reopen-reason"
                value={reason}
                rows={3}
                maxLength={500}
                required
                placeholder="For example: the student needs a different lab group"
                onChange={(e) => setReason(e.target.value)}
              />

              <div>
                <button type="button" className="button secondary" disabled={busy} onClick={() => setReopening(false)}>
                  Cancel
                </button>
                <button type="submit" className="button primary" disabled={busy}>
                  Reopen as a draft
                </button>
              </div>
            </form>
          )}

          {workflow.history.length > 0 && (
            <ul className="bw-history">
              {workflow.history.slice(0, 4).map((item) => (
                <li key={item.id}>
                  <strong>{item.action}</strong> by {item.by?.fullName ?? "someone"} on {formatWhen(item.at)}
                  {item.reason && <span> · “{item.reason}”</span>}
                </li>
              ))}
            </ul>
          )}
        </section>
      )}

      <section className="bs-progress">
        <div>
          <strong>
            {draft.progress.assigned} of {draft.progress.required}
          </strong>
          <span>lecture, tutorial and lab groups assigned</span>
        </div>

        <div className="bs-bar" role="progressbar" aria-valuenow={percent} aria-valuemin={0} aria-valuemax={100}>
          <i style={{ width: `${percent}%` }} />
        </div>
      </section>

      <div className="bs-layout">
        <aside className="bs-courses" aria-label="Chosen courses">
          {draft.courses.map((course) => (
            <button
              key={course.courseId}
              type="button"
              className={`bs-course${course.courseId === courseId ? " selected" : ""}`}
              onClick={() => setCourseId(course.courseId)}
            >
              <div>
                <span className="sc-code">{course.code}</span>
                {course.complete && (
                  <span className="bs-done">
                    <Check size={14} />
                  </span>
                )}
              </div>
              <strong>{course.name}</strong>

              <ul>
                {course.components.map((c) => (
                  <li key={c.type} className={c.assigned ? "set" : ""}>
                    {c.type}
                    <span>{c.assigned ? `Group ${c.assigned.groupNumber}` : "Not set"}</span>
                  </li>
                ))}
              </ul>
            </button>
          ))}

          {draft.courses.length === 0 && <p className="pw-empty">No courses have been chosen for this student yet.</p>}
        </aside>

        <section className="bs-main">
          {groups ? (
            groups.components.map((component) => (
              <div key={component.type} className="bs-component">
                <header>
                  <div>
                    <h2>{component.type}</h2>
                    <p>
                      {groups.course.code} ·{" "}
                      {component.assignedGroup ? `group ${component.assignedGroup} assigned` : "no group assigned yet"}
                    </p>
                  </div>

                  {component.assignedGroup && draft.editable && (
                    <button type="button" className="button secondary" disabled={busy} onClick={() => remove(component)}>
                      <Trash2 size={15} /> Remove
                    </button>
                  )}
                </header>

                <div className="bs-groups">
                  {component.groups.map((group) => (
                    <GroupCard
                      key={group.groupNumber}
                      group={group}
                      hasCurrent={Boolean(component.assignedGroup)}
                      editable={groups.editable}
                      busy={busy}
                      onChoose={choose(component)}
                    />
                  ))}

                  {component.groups.length === 0 && <p className="pw-empty">This course has no {component.type.toLowerCase()} groups this term.</p>}
                </div>
              </div>
            ))
          ) : (
            <p className="pw-empty">{courseId ? "Loading the groups..." : "Choose a course to see its groups."}</p>
          )}
        </section>
      </div>
    </div>
  );
}

export default BuildSchedule;
