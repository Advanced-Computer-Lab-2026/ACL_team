import { useState } from "react";
import { Star } from "lucide-react";

import { formatDate } from "./GraduationPlanParts.jsx";
import "../styles/graduation-plans.css";
import "../styles/peer-tutoring.css";

// Sprint 3 - Peer tutoring: pieces shared by the student and staff pages

// "2026-12-13" -> "Sun 13 Dec"
export const formatDay = (date) =>
  new Date(`${date}T12:00:00Z`).toLocaleDateString("en-GB", { weekday: "short", day: "numeric", month: "short", timeZone: "UTC" });

export function TutorStatus({ status, label }) {
  return <span className={`gp-status ${String(status).toLowerCase().replace(/[^a-z]/g, "")}`}>{label ?? status}</span>;
}

// A 1-5 rating as stars; with onChange the stars are buttons
export function Stars({ value = 0, onChange, size = 18 }) {
  // While choosing, hovering a star previews that rating
  const [hover, setHover] = useState(0);
  const shown = onChange && hover ? hover : value;

  return (
    <span
      className={`pt-stars${onChange ? " editable" : ""}`}
      role={onChange ? "radiogroup" : "img"}
      aria-label={`${value} out of 5`}
      onMouseLeave={onChange ? () => setHover(0) : undefined}
    >
      {[1, 2, 3, 4, 5].map((n) =>
        onChange ? (
          <button
            key={n}
            type="button"
            role="radio"
            aria-checked={value === n}
            aria-label={`${n} out of 5`}
            onClick={() => onChange(n)}
            onMouseEnter={() => setHover(n)}
            onFocus={() => setHover(n)}
            onBlur={() => setHover(0)}
          >
            <Star size={size} className={n <= shown ? "filled" : ""} />
          </button>
        ) : (
          <Star key={n} size={size} className={n <= value ? "filled" : ""} />
        )
      )}
    </span>
  );
}

// The courses in one tutor application, each with its grade, status and decision
export function TutorCourseList({ courses, renderActions }) {
  return (
    <ul className="pt-course-list">
      {courses.map((course) => (
        <li key={course.code} className={`pt-course status-${course.status.toLowerCase()}`}>
          <div className="pt-course-head">
            <div>
              <strong>{course.code}</strong> {course.name && <span className="gp-muted">· {course.name}</span>}
              <div className="gp-muted">
                Grade {course.grade} · applied {formatDate(course.appliedAt)}
              </div>
            </div>
            <TutorStatus status={course.status} />
          </div>

          {course.status !== "Pending" && (course.decidedBy || course.note) && (
            <div className={`gp-decision ${course.status === "Approved" ? "accepted" : "rejected"}`}>
              <small>
                {course.status} by {course.decidedBy?.fullName ?? "the coordinator"} on {formatDate(course.decidedAt)}
              </small>
              {course.note && <p>{course.note}</p>}
            </div>
          )}

          {renderActions?.(course)}
        </li>
      ))}
    </ul>
  );
}

const ASSIGNMENT_TONE = { "In progress": "pending", Completed: "completed", Overdue: "declined", Closed: "cancelled" };

// Flow step 4: one tutoring assignment with its progress towards the target
export function AssignmentProgress({ assignment, showSessions = false }) {
  const { progress, targetSessions } = assignment;
  const percent = Math.min(100, Math.round((progress.completed / targetSessions) * 100));

  return (
    <div className="pt-assignment">
      <div className="pt-course-head">
        <div>
          <strong>
            {assignment.course.code} {assignment.course.name && <span className="gp-muted">· {assignment.course.name}</span>}
          </strong>
          <div className="gp-muted">
            {targetSessions} {targetSessions === 1 ? "session" : "sessions"}
            {assignment.dueDate ? ` by ${formatDate(assignment.dueDate)}` : ""}
          </div>
        </div>
        <TutorStatus status={ASSIGNMENT_TONE[assignment.state] ?? "pending"} label={assignment.state} />
      </div>

      <div className="pt-progress" role="progressbar" aria-valuemin={0} aria-valuemax={targetSessions} aria-valuenow={progress.completed}>
        <span style={{ width: `${percent}%` }} />
      </div>
      <div className="pt-stats">
        <span>
          <strong>{progress.completed}</strong>&nbsp;of {targetSessions} completed
        </span>
        <span>{progress.booked} booked</span>
        {progress.awaiting > 0 && <span>{progress.awaiting} waiting for confirmation</span>}
        {progress.missed > 0 && <span>{progress.missed} missed</span>}
      </div>

      {assignment.note && (
        <div className="gp-decision">
          <small>Note from {assignment.advisor?.fullName ?? "the advisor"}</small>
          <p>{assignment.note}</p>
        </div>
      )}

      {showSessions && progress.sessions.length > 0 && (
        <ul className="pt-suggestions">
          {progress.sessions.map((s) => (
            <li key={s.id}>
              <div>
                <strong>{formatDay(s.date)}</strong> <span className="gp-muted">· {s.start} with {s.tutor}</span>
              </div>
              <span className="pt-rating-row">
                {s.rating ? <Stars value={s.rating} size={14} /> : null}
                <TutorStatus status={s.status} />
              </span>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
