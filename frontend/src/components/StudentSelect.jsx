import { useEffect, useState } from "react";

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

/*
| A dropdown of the students the logged-in user may pick, used wherever a
| student ID used to be typed. `value` and `onChange` work with the student
| ID (e.g. "64-12345"). `studentTypes` limits the list, e.g. ["normal"].
*/
function StudentSelect({
  id,
  value,
  onChange,
  studentTypes,
  placeholder = "Select a student",
  ...rest
}) {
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
        const filtered = list
          .filter((s) => s.studentId && (!allowed || allowed.includes(s.studentType)))
          .sort((a, b) => a.studentId.localeCompare(b.studentId));
        setStudents(filtered);
        setStatus("ready");
      })
      .catch(() => {
        if (!cancelled) setStatus("error");
      });

    return () => {
      cancelled = true;
    };
  }, [user?.role, typesKey]);

  const firstOption =
    status === "loading"
      ? "Loading students…"
      : status === "error"
        ? "Students could not be loaded"
        : students.length === 0
          ? "No students available"
          : placeholder;

  return (
    <select
      id={id}
      value={value}
      onChange={(event) => onChange(event.target.value)}
      disabled={status !== "ready" || students.length === 0}
      {...rest}
    >
      <option value="">{firstOption}</option>
      {students.map((s) => (
        <option key={s.studentId} value={s.studentId}>
          {s.studentId} · {s.fullName}
          {s.accountStatus === "inactive" || s.active === false ? " (inactive)" : ""}
        </option>
      ))}
    </select>
  );
}

export default StudentSelect;
