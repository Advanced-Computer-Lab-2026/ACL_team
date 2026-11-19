import { useEffect, useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { ArrowLeft, Download, Printer, Search } from "lucide-react";

import { useAuth } from "../context/useAuth.js";

import Timetable from "../components/Timetable";
import ScheduleState from "../components/ScheduleState";
import CalendarSync from "../components/CalendarSync";
import { loadStudentsFor } from "../components/StudentSelect";
import { getMySchedule, getStudentSchedule } from "../services/scheduleService";
import { canExportSchedule, downloadScheduleHtml } from "../utils/scheduleExport";

const STUDENT_ID_PATTERN = /^\d{2}-\d{4,5}$/;

const ERROR_STATES = {
  UNAUTHENTICATED: { tone: "locked", title: "You're not signed in" },
  FORBIDDEN: { tone: "locked", title: "No access to this schedule" },
  STUDENT_NOT_FOUND: { tone: "empty", title: "Student not found" },
  INVALID_STUDENT_ID: { tone: "error", title: "Invalid student ID" },
  NO_CURRENT_TERM: { tone: "empty", title: "No term in progress" },
  TERM_NOT_STARTED: { tone: "info", title: "Your schedule opens when the term starts" },
  NO_SCHEDULE: { tone: "empty", title: "No schedule yet" },
  SCHEDULE_NOT_READY: { tone: "info", title: "Schedule not available yet" },
  SERVER_ERROR: { tone: "error", title: "Couldn't load the schedule", retry: true },
  NETWORK_ERROR: { tone: "error", title: "Couldn't reach the server", retry: true },
};

function useSchedule(studentId, role) {
  const [result, setResult] = useState({ key: null, data: null, error: null });
  const [attempt, setAttempt] = useState(0);
  const requestKey = `${studentId ?? "me"}#${attempt}`;

  useEffect(() => {
    let ignore = false;
    // Only students have their own schedule; staff go straight to the student lookup,
    // so the request that would answer 403 is not sent at all
    const load = studentId
      ? getStudentSchedule(studentId)
      : role && role !== "student"
        ? Promise.reject({ code: "NOT_A_STUDENT" })
        : getMySchedule();

    load
      .then((data) => !ignore && setResult({ key: requestKey, data, error: null }))
      .catch((error) => !ignore && setResult({ key: requestKey, data: null, error }));

    return () => {
      ignore = true;
    };
  }, [studentId, requestKey, role]);

  const isCurrent = result.key === requestKey;

  return {
    loading: !isCurrent,
    data: isCurrent ? result.data : null,
    error: isCurrent ? result.error : null,
    retry: () => setAttempt((count) => count + 1),
  };
}

// Search box that opens a dropdown of every student the user may open. Choosing one opens their week.
function StudentBrowser() {
  const navigate = useNavigate();
  const { user } = useAuth();
  const [students, setStudents] = useState([]);
  const [status, setStatus] = useState("loading");
  const [search, setSearch] = useState("");
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);

  useEffect(() => {
    let cancelled = false;

    loadStudentsFor(user?.role)
      .then((list) => {
        if (cancelled) return;
        setStudents(
          list
            .filter((s) => s.studentId)
            .sort((a, b) => a.fullName.localeCompare(b.fullName))
        );
        setStatus("ready");
      })
      .catch(() => {
        if (!cancelled) setStatus("error");
      });

    return () => {
      cancelled = true;
    };
  }, [user?.role]);

  const needle = search.trim().toLowerCase();
  const visible = needle
    ? students.filter((s) =>
        `${s.fullName} ${s.studentId} ${s.major ?? ""}`.toLowerCase().includes(needle)
      )
    : students;

  function go(student) {
    setOpen(false);
    navigate(`/students/${student.studentId}/schedule`);
  }

  function handleKeyDown(event) {
    if (event.key === "ArrowDown") {
      event.preventDefault();
      setOpen(true);
      setActive((index) => Math.min(index + 1, visible.length - 1));
    } else if (event.key === "ArrowUp") {
      event.preventDefault();
      setActive((index) => Math.max(index - 1, 0));
    } else if (event.key === "Enter" && open && visible[active]) {
      event.preventDefault();
      go(visible[active]);
    } else if (event.key === "Escape") {
      setOpen(false);
    }
  }

  return (
    <section className="schedule-section browse-card picker-card">
      <div className="section-heading">
        <h2>Student schedules</h2>
        <p>
          {status === "error"
            ? "The student list could not be loaded."
            : "Search for a student, then choose their name to open their week."}
        </p>
      </div>

      <div className="picker">
        <div className="search-field browse-search">
          <Search size={18} aria-hidden="true" />
          <input
            role="combobox"
            aria-expanded={open}
            aria-controls="student-listbox"
            aria-autocomplete="list"
            value={search}
            onFocus={() => setOpen(true)}
            onBlur={() => setOpen(false)}
            onKeyDown={handleKeyDown}
            onChange={(event) => {
              setSearch(event.target.value);
              setActive(0);
              setOpen(true);
            }}
            placeholder={status === "loading" ? "Loading students..." : `Search ${students.length} students by name, ID or major...`}
            aria-label="Search students"
            autoComplete="off"
          />
        </div>

        {open && status === "ready" && (
          <ul id="student-listbox" role="listbox" className="picker-list">
            {visible.map((student, index) => (
              <li
                key={student.studentId}
                role="option"
                aria-selected={index === active}
                className={index === active ? "on" : ""}
                onMouseDown={(event) => {
                  event.preventDefault();
                  go(student);
                }}
                onMouseEnter={() => setActive(index)}
              >
                <span className="student-avatar">{(student.fullName || "?").slice(0, 1)}</span>

                <span className="picker-text">
                  <strong>{student.fullName}</strong>
                  <small>
                    {student.studentId}
                    {student.major ? ` · ${student.major}` : ""}
                    {student.currentSemester ? ` · Semester ${student.currentSemester}` : ""}
                  </small>
                </span>

                <span className={`status-badge ${student.studentType ?? ""}`}>{student.studentType ?? "student"}</span>
              </li>
            ))}

            {visible.length === 0 && (
              <li className="picker-empty" role="presentation">
                No student matches &ldquo;{search}&rdquo;. Try a name, ID or major.
              </li>
            )}
          </ul>
        )}
      </div>
    </section>
  );
}

function StudentLookup() {
  return (
    <div className="lookup-layout">
      <StudentBrowser />
    </div>
  );
}

function ScheduleSummary({ data }) {
  const items = [
    { label: "Student", value: `${data.student.fullName} · ${data.student.studentId}` },
    {
      label: "Program",
      value: `${data.student.major ?? "—"} · Semester ${data.student.currentSemester ?? "—"}`,
    },
    data.groupNumber !== null && { label: "Group", value: `Group ${data.groupNumber}` },
    {
      label: "Days off",
      value:
        data.meetings.length === 0
          ? "—"
          : data.daysOff.length > 0
            ? data.daysOff.join(", ")
            : "None",
    },
  ].filter(Boolean);

  return (
    <dl className="schedule-summary">
      {items.map((item) => (
        <div key={item.label}>
          <dt>{item.label}</dt>
          <dd>{item.value}</dd>
        </div>
      ))}
    </dl>
  );
}

function Schedule() {
  const { studentId } = useParams();
  const navigate = useNavigate();
  const { user } = useAuth();
  const { loading, data, error, retry } = useSchedule(studentId, user?.role);
  const isStaffView = Boolean(studentId);
  // An advisor or coordinator who finds no schedule is offered the next step, not a dead end
  const canStartDraft = isStaffView && ["advisor", "coordinator"].includes(user?.role);
  const isLookup = error?.code === "NOT_A_STUDENT";
  const canExport = !isStaffView && canExportSchedule(data);

  let description = "Your current weekly timetable";
  if (isStaffView) {
    description = `Current weekly schedule of student ${studentId}`;
  } else if (isLookup) {
    description = "Open a student's current weekly schedule";
  }

  let body;

  if (loading) {
    body = <ScheduleState tone="loading" title="Loading schedule…" />;
  } else if (isLookup) {
    body = <StudentLookup />;
  } else if (error) {
    const state = ERROR_STATES[error.code] ?? ERROR_STATES.SERVER_ERROR;
    const showDevHint = error.code === "UNAUTHENTICATED" && import.meta.env.DEV;

    body = (
      <ScheduleState
        tone={state.tone}
        title={isStaffView && error.code === "SCHEDULE_NOT_READY" ? "No schedule started yet" : state.title}
        message={error.message}
        action={
          state.retry
            ? { label: "Try again", onClick: retry }
            : canStartDraft && ["NO_SCHEDULE", "SCHEDULE_NOT_READY"].includes(error.code)
              ? { label: "Create a draft schedule", onClick: () => navigate(`/students/${studentId}/draft`) }
              : undefined
        }
      >
        {showDevHint && (
          <p className="dev-hint">
            Development: set <code>DEV_USER_EMAIL</code> in <code>backend/.env</code> to a
            seeded account and restart the backend.
          </p>
        )}
      </ScheduleState>
    );
  } else {
    body = (
      <>
        <ScheduleSummary data={data} />

        {data.unscheduledCourses.length > 0 && (
          <div className="unscheduled-courses" role="note">
            <strong>Courses without assigned slots</strong>
            <ul>
              {data.unscheduledCourses.map((course) => (
                <li key={course.code}>
                  <span>{course.code}</span> {course.name}
                </li>
              ))}
            </ul>
          </div>
        )}

        <section className="schedule-section">
          <div className="section-heading">
            <h2>Weekly Timetable</h2>
            <p>
              Saturday – Thursday · {data.meetings.length}{" "}
              {data.meetings.length === 1 ? "class" : "classes"} per week
            </p>
          </div>

          {data.meetings.length > 0 ? (
            <Timetable meetings={data.meetings} days={data.days} daysOff={data.daysOff} />
          ) : (
            <ScheduleState
              tone="empty"
              title="No slots assigned yet"
              message="Lecture, tutorial and lab slots will appear here once they are assigned."
            />
          )}
        </section>

        {/* Calendar sync (Req 116): students only, and only on their own schedule */}
        {!isStaffView && <CalendarSync />}
      </>
    );
  }

  return (
    <div>
      {isStaffView && (
        <Link to="/" className="back-link">
          <ArrowLeft size={16} aria-hidden="true" />
          Look up another student
        </Link>
      )}

      <div className="page-heading">
        <div>
          <p className="eyebrow">{data ? data.term.label.toUpperCase() : "WEEKLY SCHEDULE"}</p>
          <h1>{isStaffView && data ? `${data.student.fullName}'s schedule` : "Schedule"}</h1>
          <p className="page-description">{description}</p>
        </div>

        {data && (
          <div className="schedule-badges">
            <span className="status-badge">{data.status}</span>

            {canExport && (
              <div className="schedule-export">
                <button type="button" className="button secondary" onClick={() => window.print()}>
                  <Printer size={16} aria-hidden="true" />
                  Print
                </button>
                <button
                  type="button"
                  className="button secondary"
                  onClick={() => downloadScheduleHtml(data)}
                >
                  <Download size={16} aria-hidden="true" />
                  Download
                </button>
              </div>
            )}
          </div>
        )}
      </div>

      {body}
    </div>
  );
}

export default Schedule;