import { useEffect, useState } from "react";
import { useConfirm } from "../components/feedbackContext.js";

import ScheduleState from "../components/ScheduleState";
import StudentSelect from "../components/StudentSelect";
import { academicTermLabel, getAcademicTerms } from "../services/academicTermService";
import WeeklyTimetable from "../components/WeeklyTimetable";
import {
  assignStandardGroup,
  autoAssignUnscheduled,
  getStandardGroup,
} from "../services/assignStandardGroupService";

const STUDENT_ID_PATTERN = /^\d{2}-\d{4,5}$/;

const ERROR_STATES = {
  UNAUTHENTICATED: { tone: "locked", title: "You're not signed in" },
  FORBIDDEN: { tone: "locked", title: "Coordinators only" },
  NOT_NORMAL_STUDENT: { tone: "locked", title: "Normal students only" },
  STUDENT_NOT_FOUND: { tone: "empty", title: "Student not found" },
  INVALID_STUDENT_ID: { tone: "error", title: "Invalid student ID" },
  NO_CURRENT_TERM: { tone: "empty", title: "No term in progress" },
  SERVER_ERROR: { tone: "error", title: "Couldn't load the student" },
  NETWORK_ERROR: { tone: "error", title: "Couldn't reach the server" },
};

function currentGroupLabel(group) {
  if (!group) {
    return "Unassigned";
  }

  return `Lecture group ${group.groupNumber}`;
}

function selectedGroupId(data) {
  const currentId = data.currentGroup?.templateId;
  const listed = data.groups.some((group) => group.templateId === currentId);

  if (listed) {
    return currentId;
  }

  return data.groups[0]?.templateId ?? "";
}

// "Tutorial 2" for a template built around tutorial 2
function tutorialLabel(group) {
  const number = group.tutorialNumber ?? group.tutorialNumbers?.[0];
  return number ? `Tutorial ${number}` : `Template ${group.groupNumber}`;
}

// The fewest seats left across a template's slots: it can only take a student if this is above zero
function seatsLeft(group) {
  if (!group.slots?.length) return 0;

  return Math.min(...group.slots.map((slot) => Number(slot.maxCapacity) - Number(slot.assignedCount || 0)));
}

// The slots of a template that have no seat left: they are why it cannot take a student
function fullSlots(group) {
  return (group.slots ?? []).filter((slot) => Number(slot.maxCapacity) - Number(slot.assignedCount || 0) <= 0);
}

function AssignStandardGroup() {
  const confirm = useConfirm();
  // Which term to work in. Empty = the next term that has not started yet.
  const [terms, setTerms] = useState([]);
  const [termId, setTermId] = useState("");

  // Random assignment of students who still have no schedule (after the term starts)
  const [autoRunning, setAutoRunning] = useState(false);
  const [autoResult, setAutoResult] = useState(null);
  const [autoError, setAutoError] = useState("");

  const [selectedLectureGroup, setSelectedLectureGroup] = useState("");
  const [studentId, setStudentId] = useState("");
  const [fieldError, setFieldError] = useState("");
  const [loading, setLoading] = useState(false);
  const [assignment, setAssignment] = useState(null);
  const [loadError, setLoadError] = useState(null);
  const [selectedTemplateId, setSelectedTemplateId] = useState("");
  const [saving, setSaving] = useState(false);
  const [feedback, setFeedback] = useState(null);

  // The two defaults differ on purpose: manual assignment uses the next term that has not started,
  // random assignment uses the term in progress. Show both names so it is never a guess.
  const nowDate = new Date();
  const currentTerm = terms
    .filter((t) => new Date(t.termStart) <= nowDate && new Date(t.termEnd) >= nowDate)
    .sort((a, b) => new Date(b.termStart) - new Date(a.termStart))[0];
  const nextTerm = terms
    .filter((t) => new Date(t.termStart) > nowDate)
    .sort((a, b) => new Date(a.termStart) - new Date(b.termStart))[0];
  const chosenTerm = terms.find((t) => t._id === termId);
  const manualTermName = chosenTerm
    ? academicTermLabel(chosenTerm)
    : nextTerm
    ? academicTermLabel(nextTerm)
    : "no upcoming term";
  const autoTermName = chosenTerm
    ? academicTermLabel(chosenTerm)
    : currentTerm
    ? academicTermLabel(currentTerm)
    : "no term in progress";

  useEffect(() => {
    getAcademicTerms()
      .then((data) => setTerms(Array.isArray(data) ? data : data.terms || []))
      .catch(() => setTerms([]));
  }, []);

  async function runAutoAssign() {
    const confirmed = await confirm({
      title: "Assign everyone left?",
      message:
        "Every active normal student who still has no schedule will be placed in a random template with free seats.",
      confirmLabel: "Assign randomly",
    });

    if (!confirmed) {
      return;
    }

    setAutoRunning(true);
    setAutoError("");
    setAutoResult(null);

    try {
      setAutoResult(await autoAssignUnscheduled(termId));
    } catch (error) {
      setAutoError(error.message ?? "Students could not be assigned automatically.");
    } finally {
      setAutoRunning(false);
    }
  }

  async function lookup(event) {
    event.preventDefault();
    const id = studentId.trim();

    if (!STUDENT_ID_PATTERN.test(id)) {
      setFieldError("Choose a student from the list.");
      return;
    }

    setLoading(true);
    setLoadError(null);
    setFeedback(null);
    setAssignment(null);

    try {
      const data = await getStandardGroup(id, termId);
      setAssignment(data);
      const firstId = selectedGroupId(data);
      setSelectedTemplateId(firstId);
      setSelectedLectureGroup(
        String(
          data.groups.find((group) => group.templateId === firstId)?.lectureGroup ??
            data.lectureGroups?.[0]?.lectureGroup ??
            ""
        )
      );
    } catch (error) {
      setLoadError(error);
    } finally {
      setLoading(false);
    }
  }

  async function saveGroup(event) {
    event.preventDefault();

    if (!assignment || !selectedTemplateId) {
      return;
    }

    const previousId = assignment.currentGroup?.templateId ?? null;

    const confirmed = await confirm({
      title: previousId ? "Move this student?" : "Assign this student?",
      message: previousId
        ? "The student's current schedule is replaced by the chosen group."
        : "The student gets the chosen group's schedule.",
      confirmLabel: previousId ? "Move student" : "Assign student",
    });

    if (!confirmed) {
      return;
    }

    setSaving(true);
    setFeedback(null);

    try {
      const result = await assignStandardGroup(assignment.student.studentId, selectedTemplateId, termId);
      const refreshed = await getStandardGroup(assignment.student.studentId, termId);
      setAssignment(refreshed);
      setSelectedTemplateId(result.templateId);
      setFeedback({
        tone: "success",
        message:
          previousId === result.templateId
            ? `${refreshed.student.fullName} is already in lecture group ${result.groupNumber}.`
            : `${refreshed.student.fullName} is now in lecture group ${result.groupNumber}.`,
      });
    } catch (error) {
      setFeedback({
        tone: "error",
        message: error.message ?? "The group could not be assigned.",
      });
    } finally {
      setSaving(false);
    }
  }

  const selected = assignment?.groups.find((group) => group.templateId === selectedTemplateId);

  // Study group = lecture group. Each one holds every tutorial option; the templates are the choices.
  const lectureGroups = assignment?.lectureGroups ?? [];
  const groupsInLecture = assignment
    ? assignment.groups.filter((group) => String(group.lectureGroup) === selectedLectureGroup)
    : [];
  const generalSlots =
    lectureGroups.find((entry) => String(entry.lectureGroup) === selectedLectureGroup)?.slots ?? [];

  // Tutorial numbers whose slots exist in this lecture group but that no template was built from yet
  const templateNumbers = new Set(
    groupsInLecture.flatMap((group) => (group.tutorialNumber ? [group.tutorialNumber] : group.tutorialNumbers ?? []))
  );
  const tutorialsWithoutTemplate = [
    ...new Set(generalSlots.filter((slot) => slot.type !== "Lecture").map((slot) => Number(slot.groupNumber))),
  ]
    .filter((number) => !templateNumbers.has(number))
    .sort((a, b) => a - b);

  const reassigning =
    Boolean(assignment?.currentGroup) && selectedTemplateId !== assignment.currentGroup.templateId;
  const closed = assignment?.assignmentWindow?.open === false;
  const codePrefix = assignment ? `${assignment.student.currentSemester}${assignment.student.major}` : "";

  let lookupBody = null;

  if (loading) {
    lookupBody = <ScheduleState tone="loading" title="Looking up the student…" />;
  } else if (loadError) {
    const state = ERROR_STATES[loadError.code] ?? ERROR_STATES.SERVER_ERROR;
    const showDevHint = loadError.code === "UNAUTHENTICATED" && import.meta.env.DEV;

    lookupBody = (
      <ScheduleState tone={state.tone} title={state.title} message={loadError.message}>
        {showDevHint && (
          <p className="dev-hint">
            Development: set <code>DEV_USER_EMAIL</code> in <code>backend/.env</code> to the
            seeded coordinator and restart the backend.
          </p>
        )}
      </ScheduleState>
    );
  }

  return (
    <div className="ag-page">
      <style>{`
        .ag-page { max-width: 1100px; }
        .ag-card { background: var(--surface); border: 1px solid var(--border); border-radius: 14px; padding: 16px 18px; margin-bottom: 14px; }
        .ag-card h2 { margin: 0 0 4px; font-size: 16px; }
        .ag-step { display: inline-flex; align-items: center; justify-content: center; width: 24px; height: 24px; margin-right: 8px;
          border-radius: 50%; background: var(--blue); color: var(--on-primary); font-size: 13px; font-weight: 600; }
        .ag-hint { margin: 0 0 12px; color: var(--muted); font-size: 13px; }
        .ag-row { display: flex; gap: 10px; align-items: center; flex-wrap: wrap; }
        .ag-row select, .ag-row input { padding: 8px 10px; border: 1px solid var(--border); border-radius: 8px; font-size: 14px; min-width: 220px; }
        .ag-chips { display: flex; gap: 8px; flex-wrap: wrap; }
        .ag-chip { padding: 8px 14px; border-radius: 999px; border: 1px solid var(--border); background: var(--surface); cursor: pointer; font-size: 14px; }
        .ag-chip small { color: var(--muted); margin-left: 6px; }
        .ag-chip.on { background: var(--blue); border-color: var(--blue); color: var(--on-primary); }
        .ag-chip.on small { color: var(--blue-soft); }
        .ag-options { display: grid; grid-template-columns: repeat(auto-fill, minmax(230px, 1fr)); gap: 10px; }
        .ag-option { text-align: left; padding: 12px 14px; border-radius: 12px; border: 1px solid var(--border); background: var(--surface); cursor: pointer; }
        .ag-option b { display: block; font-size: 15px; }
        .ag-option span { display: block; color: var(--muted); font-size: 12px; margin-top: 2px; }
        .ag-option.on { border-color: var(--blue); background: var(--blue-soft); box-shadow: 0 0 0 1px var(--blue) inset; }
        .ag-option.full { opacity: .55; }
        .ag-option.missing { border-style: dashed; background: var(--surface-soft); cursor: default; }
        .ag-option.missing a { display: inline-block; margin-top: 8px; font-size: 12px; }
        .ag-badge { display: inline-block; margin-top: 8px; padding: 2px 8px; border-radius: 999px; font-size: 12px; background: var(--green-soft); color: var(--green); }
        .ag-badge.full { background: var(--red-soft); color: var(--red); }
        .ag-badge.current { background: var(--blue-soft); color: var(--primary-ink); margin-left: 6px; }
        .ag-summary { display: flex; gap: 22px; flex-wrap: wrap; margin-top: 12px; padding-top: 12px; border-top: 1px solid var(--surface-soft); }
        .ag-summary div span { display: block; color: var(--muted); font-size: 12px; }
        .ag-summary div b { font-size: 14px; }
        .ag-msg { padding: 10px 14px; border-radius: 10px; margin-bottom: 14px; font-size: 14px; }
        .ag-msg.success { background: var(--green-soft); color: var(--green); }
        .ag-msg.error { background: var(--red-soft); color: var(--red); }
        .ag-msg.info { background: var(--blue-soft); color: var(--primary-ink); }
        .ag-card details > summary { cursor: pointer; font-weight: 600; font-size: 16px; }
        .ag-actions { display: flex; align-items: center; gap: 12px; margin: 4px 0 20px; }
        .ag-list { margin: 8px 0 0; padding-left: 18px; font-size: 13px; color: var(--text); }
      `}</style>

      <div className="page-heading">
        <div>
          <p className="eyebrow">
            {assignment ? assignment.term.label.toUpperCase() : "STANDARD SCHEDULE"}
          </p>
          <h1>Assign a standard group</h1>
          <p className="page-description">
            Pick a normal student, their lecture group and a tutorial. The student gets that template's weekly
            schedule.
          </p>
        </div>
      </div>

      <section className="ag-card">
        <div className="ag-row">
          <label htmlFor="assign-term">
            <b>Academic term</b>
          </label>
          <select
            id="assign-term"
            value={termId}
            onChange={(event) => {
              setTermId(event.target.value);
              setAssignment(null);
              setAutoResult(null);
            }}
          >
            <option value="">Default (next upcoming term)</option>
            {terms.map((term) => (
              <option key={term._id} value={term._id}>
                {academicTermLabel(term)} · starts {new Date(term.termStart).toLocaleDateString()}
              </option>
            ))}
          </select>
        </div>
        <p className="ag-hint" style={{ marginTop: 8, marginBottom: 0 }}>
          Assigning by hand uses <b>{manualTermName}</b> and works until that term starts. Look the student up again
          after changing the term.
        </p>
      </section>

      <section className="ag-card">
        <h2>
          <span className="ag-step">1</span>Find the student
        </h2>
        <p className="ag-hint">Normal students only.</p>
        <form onSubmit={lookup} noValidate>
          <div className="ag-row">
            <StudentSelect
              id="assign-student-id"
              studentTypes={["normal"]}
              value={studentId}
              onChange={(id) => {
                setStudentId(id);
                setFieldError("");
              }}
              aria-label="Student ID"
              aria-invalid={Boolean(fieldError)}
              aria-describedby={fieldError ? "assign-student-id-error" : undefined}
            />
            <button type="submit" className="button primary" disabled={loading}>
              Look up
            </button>
          </div>
          {fieldError && (
            <p id="assign-student-id-error" className="field-error">
              {fieldError}
            </p>
          )}
        </form>

        {assignment && !loadError && (
          <div className="ag-summary">
            <div>
              <span>Student</span>
              <b>
                {assignment.student.fullName} · {assignment.student.studentId}
              </b>
            </div>
            <div>
              <span>Program</span>
              <b>
                {assignment.student.major} · Semester {assignment.student.currentSemester}
              </b>
            </div>
            <div>
              <span>Current group</span>
              <b>{currentGroupLabel(assignment.currentGroup)}</b>
            </div>
          </div>
        )}
      </section>

      <div className="assign-result">{lookupBody}</div>

      {assignment && !loadError && (
        <>
          {feedback && (
            <p className={`ag-msg ${feedback.tone}`} role="status">
              {feedback.message}
            </p>
          )}

          {assignment.assignmentWindow &&
            (assignment.assignmentWindow.open ? (
              <p className="ag-msg info">
                Manual assignment for {assignment.term.label} closes when the term starts on{" "}
                {new Date(assignment.assignmentWindow.deadline).toLocaleDateString()}. After that, students without a
                schedule are assigned randomly.
              </p>
            ) : (
              <p className="ag-msg error" role="status">
                The assignment deadline (the start of {assignment.term.label}) has passed, so assigning by hand is
                closed. Use "Auto-assign" at the bottom of the page.
              </p>
            ))}

          {lectureGroups.length === 0 ? (
            <ScheduleState
              tone="empty"
              title="No lecture groups yet"
              message="There are no published slots for this student's major and semester in this term."
            />
          ) : (
            <form onSubmit={saveGroup}>
              <section className="ag-card">
                <h2>
                  <span className="ag-step">2</span>Choose the lecture group (study group)
                </h2>
                <p className="ag-hint">The group's lecture, and every tutorial and lab option that belongs to it.</p>
                <div className="ag-chips">
                  {lectureGroups.map((entry) => {
                    const on = String(entry.lectureGroup) === selectedLectureGroup;
                    const options = assignment.groups.filter((group) => group.lectureGroup === entry.lectureGroup);

                    return (
                      <button
                        type="button"
                        key={entry.lectureGroup}
                        className={`ag-chip${on ? " on" : ""}`}
                        onClick={() => {
                          setSelectedLectureGroup(String(entry.lectureGroup));
                          // The tutorial template must belong to the chosen lecture group
                          setSelectedTemplateId(options[0]?.templateId ?? "");
                          setFeedback(null);
                        }}
                      >
                        Lecture group {entry.lectureGroup}
                        <small>
                          {options.length} template{options.length === 1 ? "" : "s"}
                        </small>
                      </button>
                    );
                  })}
                </div>
              </section>

              {selectedLectureGroup && (
                <section className="ag-card">
                  <details open>
                    <summary>
                      <span className="ag-step">3</span>General schedule of lecture group {selectedLectureGroup}
                    </summary>
                    <p className="ag-hint" style={{ marginTop: 6 }}>
                      Every slot of the group, including all tutorial and lab options. "Seats left" is the slot's
                      maximum capacity (set in Course Offerings) minus the schedules that already hold that slot:
                      students assigned from any template, and advising students too.
                    </p>
                    <WeeklyTimetable slots={generalSlots} codePrefix={codePrefix} showSeats />
                  </details>
                </section>
              )}

              <section className="ag-card">
                <h2>
                  <span className="ag-step">4</span>Choose the tutorial template
                </h2>
                <p className="ag-hint">
                  Each card is a template built for one tutorial number. The student is assigned to the one you pick.
                </p>

                {groupsInLecture.length === 0 && (
                  <p className="ag-msg info">
                    No published template exists for lecture group {selectedLectureGroup} yet. Create one in Schedule
                    Templates.
                  </p>
                )}

                {(groupsInLecture.length > 0 || tutorialsWithoutTemplate.length > 0) && (
                  <div className="ag-options">
                    {groupsInLecture.map((group) => {
                      const on = group.templateId === selectedTemplateId;
                      const left = seatsLeft(group);
                      const isCurrent = assignment.currentGroup?.templateId === group.templateId;

                      return (
                        <button
                          type="button"
                          key={group.templateId}
                          className={`ag-option${on ? " on" : ""}${left <= 0 ? " full" : ""}`}
                          onClick={() => {
                            setSelectedTemplateId(group.templateId);
                            setFeedback(null);
                          }}
                        >
                          <b>{tutorialLabel(group)}</b>
                          <span>
                            {group.courseCodes.length} course{group.courseCodes.length === 1 ? "" : "s"} ·{" "}
                            {group.slotCount} slot{group.slotCount === 1 ? "" : "s"}
                          </span>
                          <span className={`ag-badge${left <= 0 ? " full" : ""}`}>
                            {left <= 0 ? "Full" : `${left} seat${left === 1 ? "" : "s"} left`}
                          </span>
                          {isCurrent && <span className="ag-badge current">Current</span>}
                          {left <= 0 && (
                            <span style={{ color: "var(--red)" }}>
                              Full because:{" "}
                              {fullSlots(group)
                                .map(
                                  (slot) =>
                                    `${slot.courseCode} ${slot.type} ${slot.groupNumber} (${slot.assignedCount}/${slot.maxCapacity})`
                                )
                                .join(", ")}
                              . Seats belong to the slot, so every template or schedule that contains it uses one.
                            </span>
                          )}
                        </button>
                      );
                    })}
                    {tutorialsWithoutTemplate.map((number) => (
                      <div key={`missing-${number}`} className="ag-option missing">
                        <b>Tutorial {number}</b>
                        <span>Its slots exist (see the general schedule) but no template was built from them yet.</span>
                        <a href="/schedule-templates">Create it in Schedule Templates</a>
                      </div>
                    ))}
                  </div>
                )}
              </section>

              {selected && String(selected.lectureGroup) === selectedLectureGroup && (
                <section className="ag-card">
                  <details open>
                    <summary>
                      <span className="ag-step">5</span>
                      What the student will attend: {tutorialLabel(selected)}
                    </summary>
                    <WeeklyTimetable slots={selected.slots} codePrefix={codePrefix} />
                  </details>
                </section>
              )}

              <div className="ag-actions">
                <button
                  type="submit"
                  className="button primary"
                  disabled={saving || !selected || closed || seatsLeft(selected ?? {}) <= 0}
                >
                  {saving ? "Saving…" : reassigning ? "Reassign student" : "Assign student"}
                </button>
                {selected && seatsLeft(selected) <= 0 && (
                  <span className="ag-hint" style={{ margin: 0 }}>
                    This template is full. Pick another tutorial or raise a slot's capacity.
                  </span>
                )}
              </div>
            </form>
          )}
        </>
      )}

      <section className="ag-card">
        <details>
          <summary>After the term starts: auto-assign students without a schedule</summary>
          <p className="ag-hint" style={{ marginTop: 8 }}>
            Assigning by hand closes when the term starts. After that, every active normal student who still has no
            schedule is placed in a random published template that still has free seats. A template is never filled
            past its capacity, and students with no template to go to are listed with the reason. This runs on{" "}
            <b>{autoTermName}</b>.
          </p>
          <button type="button" className="button primary" onClick={runAutoAssign} disabled={autoRunning}>
            {autoRunning ? "Assigning…" : `Auto-assign unscheduled students in ${autoTermName}`}
          </button>

          {autoError && (
            <p className="ag-msg error" role="status" style={{ marginTop: 12 }}>
              {autoError}
            </p>
          )}

          {autoResult && (
            <div role="status" style={{ marginTop: 12 }}>
              <p className="ag-msg success">
                {autoResult.assigned.length} student(s) assigned for {autoResult.term.label}.
                {autoResult.unassigned.length > 0 ? ` ${autoResult.unassigned.length} could not be placed.` : ""}
              </p>
              {autoResult.assigned.length > 0 && (
                <ul className="ag-list">
                  {autoResult.assigned.map((student) => (
                    <li key={student.studentId}>
                      {student.fullName} ({student.studentId}) → lecture group {student.groupNumber}
                    </li>
                  ))}
                </ul>
              )}
              {autoResult.unassigned.length > 0 && (
                <ul className="ag-list">
                  {autoResult.unassigned.map((student) => (
                    <li key={student.studentId}>
                      {student.fullName} ({student.studentId}): {student.reason}
                    </li>
                  ))}
                </ul>
              )}
            </div>
          )}
        </details>
      </section>
    </div>
  );
}

export default AssignStandardGroup;
