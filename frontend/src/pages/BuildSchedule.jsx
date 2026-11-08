import { useCallback, useEffect, useState } from "react";
import { Link, useParams } from "react-router-dom";
import { ArrowLeft, Check, CircleAlert, Lock, MapPin, RefreshCw, Trash2 } from "lucide-react";

import { useConfirm, useToast } from "../components/feedbackContext.js";
import { assignGroup, changeGroup, getCourseGroups, getDraft, removeGroup } from "../services/advisingScheduleService.js";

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
  const [courseId, setCourseId] = useState("");
  const [groups, setGroups] = useState(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const loadDraft = useCallback(async () => {
    setLoading(true);
    setError("");

    try {
      const data = await getDraft(studentId);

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
          <Link to="/advisor/students" className="button secondary">
            <ArrowLeft size={16} /> Back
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
