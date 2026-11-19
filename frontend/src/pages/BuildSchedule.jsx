import { useCallback, useEffect, useRef, useState } from "react";
import { Link, useParams, useSearchParams } from "react-router-dom";
import { ArrowLeft, Check, ChevronDown, CircleAlert, Lock, MapPin, RefreshCw, RotateCcw, Send, ShieldCheck, Trash2 } from "lucide-react";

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
  setScheduleTerm,
} from "../services/advisingScheduleService.js";

const STEPS = ["Draft", "Ready for review", "Processed"];

// Where a status sits on the three steps: still a draft, with the student or waiting on something, or finished
const stepOf = (status) => (status === "Processed" ? 2 : ["Draft", "Reopened", "Not Started"].includes(status) ? 0 : 1);

const formatWhen = (value) =>
  value
    ? new Date(value).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "Africa/Cairo" })
    : "";

// One group as a single line: when, where, seats, and one button
function GroupRow({ group, hasCurrent, editable, busy, onChoose }) {
  const clash = group.clashes.length > 0 && !group.assigned;
  const blocked = !editable || group.full || clash;

  return (
    <div className={`bs-row${group.assigned ? " assigned" : ""}${blocked && !group.assigned ? " blocked" : ""}`}>
      <strong className="bs-row-group">Group {group.groupNumber}</strong>

      <span className="bs-row-when">
        {group.meetings.map((m) => `${m.day.slice(0, 3)} ${m.startTime}–${m.endTime} · ${m.room}`).join("   +   ")}
      </span>

      <span className="bs-row-seats" title={`${group.remaining} of ${group.capacity} seats are free`}>
        {group.remaining} / {group.capacity} free
      </span>

      <span className="bs-row-action">
        {group.assigned ? (
          <span className="bs-badge on">
            <Check size={13} /> Assigned
          </span>
        ) : group.full ? (
          <span className="bs-badge off">Full</span>
        ) : (
          <button type="button" className="button secondary" disabled={blocked || busy} onClick={() => onChoose(group)}>
            {hasCurrent ? "Change" : "Assign"}
          </button>
        )}
      </span>

      {clash && (
        <small className="bs-row-note">
          <CircleAlert size={14} /> Overlaps {group.clashes[0].with}
        </small>
      )}
    </div>
  );
}

// Requirements 75-78: an Advisor or Coordinator builds an advising student's draft schedule
function BuildSchedule() {
  const { studentId } = useParams();
  const [searchParams] = useSearchParams();
  // The draft page links here with the term of the draft (for example Spring), so every call must use it
  setScheduleTerm(searchParams.get("termId"));
  const toast = useToast();
  const confirm = useConfirm();

  const [draft, setDraft] = useState(null);
  const [workflow, setWorkflow] = useState(null);
  const [reopening, setReopening] = useState(false);
  const [showIssues, setShowIssues] = useState(false);
  const [reason, setReason] = useState("");
  const [courseId, setCourseId] = useState("");
  const [compType, setCompType] = useState("");
  const draftRef = useRef(null);
  const wantedType = useRef("");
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

      draftRef.current = data;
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

  // Open the tab that needs attention: the one asked for, the open one, or the first still unset
  useEffect(() => {
    if (!groups) return;

    const types = groups.components.map((c) => c.type);
    const next =
      (wantedType.current && types.includes(wantedType.current) && wantedType.current) ||
      (types.includes(compType) && compType) ||
      groups.components.find((c) => !c.assignedGroup)?.type ||
      types[0] ||
      "";

    wantedType.current = "";
    setCompType(next);
  }, [groups]); // eslint-disable-line react-hooks/exhaustive-deps

  // After a group is assigned, move on to what is still missing: the next tab, then the next course
  function advance() {
    const fresh = draftRef.current;

    if (!fresh) return;

    const order = fresh.courses.flatMap((course) =>
      course.components.filter((c) => !c.assigned).map((c) => ({ courseId: course.courseId, type: c.type }))
    );

    if (order.length === 0) return;

    const here = order.find((item) => item.courseId === courseId);
    const target = here ?? order[0];

    wantedType.current = target.type;
    setCourseId(target.courseId);
    setCompType(target.type);
  }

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

  const choose = (component) => async (group) => {
    const wasAssigned = Boolean(component.assignedGroup);

    await act(
      () =>
        wasAssigned
          ? changeGroup(studentId, courseId, component.type, group.groupNumber)
          : assignGroup(studentId, courseId, component.type, group.groupNumber),
      wasAssigned ? "Group changed" : "Group assigned"
    );

    if (!wasAssigned) advance();
  };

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
              <button
                type="button"
                className="bw-issues-toggle"
                aria-expanded={showIssues}
                onClick={() => setShowIssues((value) => !value)}
              >
                <CircleAlert size={17} aria-hidden="true" />
                <span>
                  {workflow.issues.length} {workflow.issues.length === 1 ? "thing needs" : "things need"} fixing before{" "}
                  {stepOf(workflow.status) === 0 ? "this can go to the student" : "this can be processed"}
                </span>
                <ChevronDown size={18} className={showIssues ? "open" : ""} aria-hidden="true" />
              </button>

              {showIssues && (
                <ul>
                  {workflow.issues.map((issue, index) => {
                    // An issue about a course is a link: it opens that course so it can be fixed
                    const target = draft.courses.find((c) => c.code === issue.course);

                    return (
                      <li key={`${issue.code}-${index}`}>
                        {target ? (
                          <button
                            type="button"
                            className="bw-issue-link"
                            onClick={() => {
                              wantedType.current = issue.type ?? "";
                              setCourseId(target.courseId);
                              if (issue.type) setCompType(issue.type);
                              document.getElementById("bs-course-area")?.scrollIntoView({ behavior: "smooth", block: "start" });
                            }}
                          >
                            {issue.message} <small>Open {issue.course}</small>
                          </button>
                        ) : (
                          issue.message
                        )}
                      </li>
                    );
                  })}
                </ul>
              )}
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

      {draft.courses.length === 0 ? (
        <p className="pw-empty">No courses have been chosen for this student yet.</p>
      ) : (
        <div className="bs-flow" id="bs-course-area">
          <div className="bs-pills" role="tablist" aria-label="Chosen courses">
            {draft.courses.map((course) => {
              const done = course.components.filter((c) => c.assigned).length;

              return (
                <button
                  key={course.courseId}
                  type="button"
                  role="tab"
                  aria-selected={course.courseId === courseId}
                  className={`bs-pill${course.courseId === courseId ? " on" : ""}${course.complete ? " done" : ""}`}
                  onClick={() => {
                    wantedType.current = "";
                    setCourseId(course.courseId);
                  }}
                >
                  <span>{course.code}</span>
                  <small>
                    {course.complete ? <Check size={13} /> : `${done}/${course.components.length}`}
                  </small>
                </button>
              );
            })}
          </div>

          <section className="bs-main">
            {groups ? (
              (() => {
                const current = draft.courses.find((c) => c.courseId === courseId);
                const component = groups.components.find((c) => c.type === compType) ?? groups.components[0];

                return (
                  <>
                    <header className="bs-main-head">
                      <h2>
                        {groups.course.code}
                        {current?.name ? ` · ${current.name}` : ""}
                      </h2>
                    </header>

                    <div className="bs-tabs" role="tablist" aria-label="Lecture, tutorial and lab">
                      {groups.components.map((c) => (
                        <button
                          key={c.type}
                          type="button"
                          role="tab"
                          aria-selected={component?.type === c.type}
                          className={`bs-tab${component?.type === c.type ? " on" : ""}${c.assignedGroup ? " set" : ""}`}
                          onClick={() => setCompType(c.type)}
                        >
                          {c.type}
                          <small>{c.assignedGroup ? `Group ${c.assignedGroup}` : "Not set"}</small>
                        </button>
                      ))}
                    </div>

                    {component && (
                      <>
                        <div className="bs-rows">
                          {component.groups.map((group) => (
                            <GroupRow
                              key={group.groupNumber}
                              group={group}
                              hasCurrent={Boolean(component.assignedGroup)}
                              editable={groups.editable}
                              busy={busy}
                              onChoose={choose(component)}
                            />
                          ))}

                          {component.groups.length === 0 && (
                            <p className="pw-empty">This course has no {component.type.toLowerCase()} groups this term.</p>
                          )}
                        </div>

                        {component.assignedGroup && draft.editable && (
                          <button type="button" className="bs-remove" disabled={busy} onClick={() => remove(component)}>
                            <Trash2 size={14} /> Remove group {component.assignedGroup}
                          </button>
                        )}
                      </>
                    )}
                  </>
                );
              })()
            ) : (
              <p className="pw-empty">{courseId ? "Loading the groups..." : "Choose a course to see its groups."}</p>
            )}
          </section>
        </div>
      )}
    </div>
  );
}

export default BuildSchedule;
