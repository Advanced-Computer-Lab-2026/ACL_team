import { useState } from "react";

import ScheduleState from "../components/ScheduleState";
import WeeklyTimetable from "../components/WeeklyTimetable";
import {
  assignStandardGroup,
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

  return `Group ${group.groupNumber} · ${group.major} · Semester ${group.semester}`;
}

function selectedGroupId(data) {
  const currentId = data.currentGroup?.templateId;
  const listed = data.groups.some((group) => group.templateId === currentId);

  if (listed) {
    return currentId;
  }

  return data.groups[0]?.templateId ?? "";
}

// "Tutorial 2" for a template built around tutorial 2, else its group number
function tutorialLabel(group) {
  return group.tutorialNumbers?.length
    ? `Tutorial ${group.tutorialNumbers.join(" + ")}`
    : `Group ${group.groupNumber}`;
}

function AssignStandardGroup() {
  const [selectedLectureGroup, setSelectedLectureGroup] = useState("");
  const [studentId, setStudentId] = useState("");
  const [fieldError, setFieldError] = useState("");
  const [loading, setLoading] = useState(false);
  const [assignment, setAssignment] = useState(null);
  const [loadError, setLoadError] = useState(null);
  const [selectedTemplateId, setSelectedTemplateId] = useState("");
  const [saving, setSaving] = useState(false);
  const [feedback, setFeedback] = useState(null);

  async function lookup(event) {
    event.preventDefault();
    const id = studentId.trim();

    if (!STUDENT_ID_PATTERN.test(id)) {
      setFieldError("Enter a student ID like 64-12345.");
      return;
    }

    setLoading(true);
    setLoadError(null);
    setFeedback(null);
    setAssignment(null);

    try {
      const data = await getStandardGroup(id);
      setAssignment(data);
      const firstId = selectedGroupId(data);
      setSelectedTemplateId(firstId);
      setSelectedLectureGroup(
        String(data.groups.find((group) => group.templateId === firstId)?.lectureGroup ?? "")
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
    setSaving(true);
    setFeedback(null);

    try {
      const result = await assignStandardGroup(assignment.student.studentId, selectedTemplateId);
      const refreshed = await getStandardGroup(assignment.student.studentId);
      setAssignment(refreshed);
      setSelectedTemplateId(result.templateId);
      setFeedback({
        tone: "success",
        message:
          previousId === result.templateId
            ? `${refreshed.student.fullName} is already in Group ${result.groupNumber}.`
            : `${refreshed.student.fullName} is now in Group ${result.groupNumber}.`,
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

  // Study groups = lecture groups. Each holds several tutorials (templates).
  const lectureGroups = assignment
    ? [...new Set(assignment.groups.map((group) => group.lectureGroup))].sort((a, b) => a - b)
    : [];
  const groupsInLecture = assignment
    ? assignment.groups.filter((group) => String(group.lectureGroup) === selectedLectureGroup)
    : [];

  // The general schedule: every slot every tutorial option of this lecture group offers
  const generalSlots = [
    ...new Map(groupsInLecture.flatMap((group) => group.slots).map((slot) => [slot.id, slot])).values(),
  ];
  const reassigning =
    Boolean(assignment?.currentGroup) &&
    selectedTemplateId !== assignment.currentGroup.templateId;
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
    <div>
      <div className="page-heading">
        <div>
          <p className="eyebrow">
            {assignment ? assignment.term.label.toUpperCase() : "STANDARD SCHEDULE"}
          </p>
          <h1>Assign a standard group</h1>
          <p className="page-description">
            Assign or reassign a normal student to a published standard schedule group for
            their major and semester.
          </p>
        </div>
      </div>

      <section className="schedule-section lookup-card assign-lookup">
        <form className="lookup-form" onSubmit={lookup} noValidate>
          <label htmlFor="assign-student-id">Student ID</label>
          <div className="lookup-row">
            <input
              id="assign-student-id"
              type="text"
              inputMode="numeric"
              placeholder="64-12356"
              value={studentId}
              onChange={(event) => {
                setStudentId(event.target.value);
                setFieldError("");
              }}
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
      </section>

      <div className="assign-result">{lookupBody}</div>

      {assignment && !loadError && (
        <section className="schedule-section assign-panel">
          <dl className="schedule-summary">
            <div>
              <dt>Student</dt>
              <dd>
                {assignment.student.fullName} · {assignment.student.studentId}
              </dd>
            </div>
            <div>
              <dt>Program</dt>
              <dd>
                {assignment.student.major} · Semester {assignment.student.currentSemester}
              </dd>
            </div>
            <div>
              <dt>Current group</dt>
              <dd>{currentGroupLabel(assignment.currentGroup)}</dd>
            </div>
          </dl>

          {feedback && (
            <p className={`assign-feedback ${feedback.tone}`} role="status">
              {feedback.message}
            </p>
          )}

          {assignment.groups.length === 0 ? (
            <ScheduleState
              tone="empty"
              title="No standard groups"
              message="There is no published standard group for this student's major and semester."
            />
          ) : (
            <form onSubmit={saveGroup}>
              <fieldset className="group-choices">
                <legend>1. Study group (lecture group)</legend>
                {lectureGroups.map((lectureGroup) => (
                  <label
                    key={lectureGroup}
                    className={`group-choice ${
                      String(lectureGroup) === selectedLectureGroup ? "is-selected" : ""
                    }`}
                  >
                    <input
                      type="radio"
                      name="lecture-group"
                      value={lectureGroup}
                      checked={String(lectureGroup) === selectedLectureGroup}
                      onChange={() => {
                        setSelectedLectureGroup(String(lectureGroup));
                        // The tutorial must belong to the chosen study group
                        const first = assignment.groups.find(
                          (group) => group.lectureGroup === lectureGroup
                        );
                        setSelectedTemplateId(first?.templateId ?? "");
                        setFeedback(null);
                      }}
                    />
                    <span className="group-choice-text">
                      <strong>Study group {lectureGroup}</strong>
                      <span>
                        {assignment.groups.filter((group) => group.lectureGroup === lectureGroup).length}{" "}
                        tutorial option(s)
                      </span>
                    </span>
                  </label>
                ))}
              </fieldset>

              {selectedLectureGroup && (
                <WeeklyTimetable
                  title={`General schedule · study group ${selectedLectureGroup} · every tutorial and lab option`}
                  slots={generalSlots}
                  codePrefix={`${assignment.student.currentSemester}${assignment.student.major}`}
                  showSeats
                />
              )}

              <fieldset className="group-choices">
                <legend>2. Tutorial (destination group)</legend>
                {groupsInLecture.map((group) => {
                  const checked = group.templateId === selectedTemplateId;

                  return (
                    <label
                      key={group.templateId}
                      className={`group-choice ${checked ? "is-selected" : ""}`}
                    >
                      <input
                        type="radio"
                        name="standard-group"
                        value={group.templateId}
                        checked={checked}
                        onChange={() => {
                          setSelectedTemplateId(group.templateId);
                          setFeedback(null);
                        }}
                      />
                      <span className="group-choice-text">
                        <strong>
                          {tutorialLabel(group)} · Group {group.groupNumber}
                        </strong>
                        <span>
                          {group.major} · Semester {group.semester} ·{" "}
                          {group.courseCodes.length > 0
                            ? group.courseCodes.join(", ")
                            : "No courses"}{" "}
                          · {group.slotCount} {group.slotCount === 1 ? "slot" : "slots"}
                        </span>
                      </span>
                    </label>
                  );
                })}
              </fieldset>

              {selected && String(selected.lectureGroup) === selectedLectureGroup && (
                <WeeklyTimetable
                  title={`Template · ${tutorialLabel(selected)} · group ${selected.groupNumber} · what this student will attend`}
                  slots={selected.slots}
                  codePrefix={`${assignment.student.currentSemester}${assignment.student.major}`}
                />
              )}

              <button
                type="submit"
                className="button primary"
                disabled={saving || !selected}
              >
                {saving ? "Saving…" : reassigning ? "Reassign group" : "Assign group"}
              </button>
            </form>
          )}
        </section>
      )}
    </div>
  );
}

export default AssignStandardGroup;
