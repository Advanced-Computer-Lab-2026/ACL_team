/*
| The student shown the same way in every list: an initial, the name, then the ID with the major and
| semester when they are known, and the email when the list has room for it.
*/
export default function StudentCell({ student, showEmail = false, flag = null }) {
  const name = student?.fullName || student?.name || "Student";
  const details = [
    student?.studentId,
    student?.major,
    student?.currentSemester ? `Semester ${student.currentSemester}` : null,
  ].filter(Boolean);

  return (
    <div className="student-cell">
      <span className="student-avatar">{name.slice(0, 1)}</span>

      <div>
        <div className="student-name">
          {name}
          {flag}
        </div>
        {showEmail && student?.email && <div className="student-email">{student.email}</div>}
        {details.length > 0 && <small>{details.join(" · ")}</small>}
      </div>
    </div>
  );
}
