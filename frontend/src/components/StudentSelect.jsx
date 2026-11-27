import { useEffect, useMemo, useState } from "react";
import { ChevronLeft, ChevronRight, Search, Users, X } from "lucide-react";

import { useAuth } from "../context/useAuth.js";
import { getStudents } from "../services/studentManagementService.js";
import { getAdvisorStudents } from "../services/advisingService.js";

// Advisors may only open advising students; coordinators and administrators
// see every student (the same rule the backend applies).
export async function loadStudentsFor(role) {
  if (role === "advisor") {
    const data = await getAdvisorStudents("");
    return (data.students || []).map((s) => ({ ...s, studentType: "advising" }));
  }

  const data = await getStudents();
  return data.students || [];
}

// Only the best matches are shown, so a long student list never turns into a long dropdown
const MAX_RESULTS = 6;
// "Show students" lists them a page at a time instead of one long list
const PAGE_SIZE = 8;

const haystack = (s) => `${s.fullName ?? ""} ${s.studentId ?? ""} ${s.major ?? ""}`.toLowerCase();

// Every word typed must appear; names or IDs that start with the text come first
function findMatches(students, query) {
  const words = query.trim().toLowerCase().split(/\s+/).filter(Boolean);

  if (words.length === 0) return [];

  const matches = students.filter((s) => {
    const text = haystack(s);
    return words.every((word) => text.includes(word));
  });
  const first = words[0];
  const rank = (s) =>
    String(s.fullName ?? "").toLowerCase().startsWith(first) || String(s.studentId ?? "").toLowerCase().startsWith(first) ? 0 : 1;

  return matches.sort((a, b) => rank(a) - rank(b) || String(a.fullName).localeCompare(String(b.fullName)));
}

function StudentRow({ student, active, onPick, onHover }) {
  return (
    <li
      role="option"
      aria-selected={Boolean(active)}
      className={active ? "on" : ""}
      onMouseDown={(event) => {
        event.preventDefault();
        onPick(student);
      }}
      onMouseEnter={onHover}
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
  );
}

/*
| A search box for students. Nothing is listed until something is typed; then the best few matches
| appear, and the rest are reached by typing more. `onPick` gets the chosen student.
*/
export function StudentSearchBox({ students, onPick, placeholder, status = "ready", inputProps = {}, alwaysList = false }) {
  const [query, setQuery] = useState("");
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);
  // alwaysList: the list is open from the start and there is no Show/Hide button
  const [browsing, setBrowsing] = useState(alwaysList);
  const [page, setPage] = useState(0);

  const matches = useMemo(() => findMatches(students, query), [students, query]);
  // The shown list is every student (or the ones matching what is typed), a page at a time
  const browseList = useMemo(() => (query.trim() ? matches : students), [students, matches, query]);
  const pages = Math.max(Math.ceil(browseList.length / PAGE_SIZE), 1);
  const pageRows = browseList.slice(page * PAGE_SIZE, page * PAGE_SIZE + PAGE_SIZE);
  const shown = matches.slice(0, MAX_RESULTS);
  const hasQuery = query.trim() !== "";

  function pick(student) {
    setOpen(false);
    setBrowsing(false);
    setQuery("");
    onPick(student);
  }

  function handleKeyDown(event) {
    if (event.key === "ArrowDown") {
      event.preventDefault();
      setOpen(true);
      setActive((index) => Math.min(index + 1, shown.length - 1));
    } else if (event.key === "ArrowUp") {
      event.preventDefault();
      setActive((index) => Math.max(index - 1, 0));
    } else if (event.key === "Enter" && open && shown[active]) {
      event.preventDefault();
      pick(shown[active]);
    } else if (event.key === "Enter" && open) {
      event.preventDefault();
    } else if (event.key === "Escape") {
      setOpen(false);
    }
  }

  return (
    <div className="picker">
      <div className="picker-bar">
        <div className="search-field browse-search">
          <Search size={18} aria-hidden="true" />
          <input
            role="combobox"
            aria-expanded={open && hasQuery}
            aria-autocomplete="list"
            autoComplete="off"
            value={query}
            disabled={status !== "ready"}
            placeholder={
              status === "loading"
                ? "Loading students..."
                : status === "error"
                  ? "Students could not be loaded"
                  : placeholder || "Type a name or student ID"
            }
            onChange={(event) => {
              setQuery(event.target.value);
              setActive(0);
              setPage(0);
              setOpen(true);
            }}
            onBlur={() => setOpen(false)}
            onKeyDown={handleKeyDown}
            {...inputProps}
          />
        </div>

        {!alwaysList && (
        <button
          type="button"
          className="button secondary picker-show"
          disabled={status !== "ready"}
          aria-expanded={browsing}
          onClick={() => {
            setBrowsing((value) => !value);
            setPage(0);
            setOpen(false);
          }}
        >
          <Users size={16} aria-hidden="true" /> {browsing ? "Hide students" : "Show students"}
        </button>
        )}
      </div>

      {open && hasQuery && !browsing && status === "ready" && (
        <ul role="listbox" className="picker-list">
          {shown.map((student, index) => (
            <StudentRow key={student.studentId} student={student} active={index === active} onPick={pick} onHover={() => setActive(index)} />
          ))}

          {shown.length === 0 && (
            <li className="picker-empty" role="presentation">
              No student matches &ldquo;{query}&rdquo;. Try a name or an ID.
            </li>
          )}

          {matches.length > shown.length && (
            <li className="picker-more" role="presentation">
              {matches.length - shown.length} more match. Keep typing to narrow it down.
            </li>
          )}
        </ul>
      )}

      {browsing && status === "ready" && (
        <div className="picker-browse">
          <ul role="listbox" className="picker-list picker-static">
            {pageRows.map((student) => (
              <StudentRow key={student.studentId} student={student} onPick={pick} />
            ))}

            {pageRows.length === 0 && (
              <li className="picker-empty" role="presentation">
                No student matches &ldquo;{query}&rdquo;. Try a name or an ID.
              </li>
            )}
          </ul>

          <div className="picker-pager">
            <span>
              {browseList.length === 0
                ? "0 students"
                : `${page * PAGE_SIZE + 1}-${Math.min((page + 1) * PAGE_SIZE, browseList.length)} of ${browseList.length} students`}
            </span>

            <div>
              <button type="button" className="button secondary" disabled={page === 0} onClick={() => setPage((value) => value - 1)}>
                <ChevronLeft size={16} aria-hidden="true" /> Previous
              </button>
              <button type="button" className="button secondary" disabled={page >= pages - 1} onClick={() => setPage((value) => value + 1)}>
                Next <ChevronRight size={16} aria-hidden="true" />
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

/*
| Picks one student the logged-in user may use, wherever a student ID used to be typed or chosen
| from a long dropdown. `value` and `onChange` work with the student ID (e.g. "64-12345").
| `studentTypes` limits who can be found, e.g. ["normal"]. A chosen student is shown as a small
| card with a Change button.
*/
function StudentSelect({ id, value, onChange, studentTypes, placeholder, required, ...rest }) {
  const { user } = useAuth();
  const [students, setStudents] = useState([]);
  const [status, setStatus] = useState("loading");
  const typesKey = (studentTypes || []).join(",");

  useEffect(() => {
    let cancelled = false;

    loadStudentsFor(user?.role)
      .then((list) => {
        if (cancelled) return;
        const allowed = typesKey ? typesKey.split(",") : null;
        setStudents(
          list
            .filter((s) => s.studentId && (!allowed || allowed.includes(s.studentType)))
            .sort((a, b) => String(a.fullName).localeCompare(String(b.fullName)))
        );
        setStatus("ready");
      })
      .catch(() => {
        if (!cancelled) setStatus("error");
      });

    return () => {
      cancelled = true;
    };
  }, [user?.role, typesKey]);

  const chosen = value ? students.find((s) => s.studentId === value) : null;

  if (value) {
    return (
      <div className="chosen-student" id={id}>
        <span className="student-avatar">{(chosen?.fullName || value).slice(0, 1)}</span>

        <span className="picker-text">
          <strong>{chosen?.fullName ?? value}</strong>
          <small>
            {value}
            {chosen?.major ? ` · ${chosen.major}` : ""}
            {chosen?.currentSemester ? ` · Semester ${chosen.currentSemester}` : ""}
          </small>
        </span>

        <button type="button" className="chosen-change" onClick={() => onChange("")}>
          <X size={14} aria-hidden="true" /> Change
        </button>
      </div>
    );
  }

  return (
    <div className="student-search">
      <StudentSearchBox
        students={students}
        status={status}
        placeholder={placeholder}
        onPick={(student) => onChange(student.studentId)}
        inputProps={{ id, "aria-required": required || undefined, ...rest }}
      />

      {status === "ready" && (
        <small className="student-search-hint">
          {students.length} student{students.length === 1 ? "" : "s"} to choose from. Type a name or ID to find one.
        </small>
      )}
    </div>
  );
}

export default StudentSelect;
