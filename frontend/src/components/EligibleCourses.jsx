import { useState } from "react";

/*
 * Requirement 70: the other courses the advising student may take in the
 * selected term (published offerings that follow the student's semester
 * progression, offering season and passed prerequisites). Completed and
 * mandatory courses are not listed here.
 * Requirement 71: add one of them to the draft once the mandatory courses
 * have been selected.
 */
function EligibleCourses({ eligible, editable, mandatorySelected, onAdd }) {
  const [busyId, setBusyId] = useState("");

  async function add(courseId) {
    setBusyId(courseId);
    try {
      await onAdd(courseId);
    } finally {
      setBusyId("");
    }
  }

  const canAdd = editable && mandatorySelected;

  return (
    <div className="eligible-courses">
      <h3>Other eligible courses</h3>
      {editable && !mandatorySelected && (
        <p className="acad-empty">Save the mandatory selection above before adding other courses.</p>
      )}
      {eligible.courses.length === 0 ? (
        <p className="acad-empty">No other course is open to this student in this term.</p>
      ) : (
        <div className="acad-table">
          <table>
            <thead>
              <tr>
                <th>Code</th>
                <th>Course</th>
                <th>Hours</th>
                <th>Type</th>
                <th>Semester</th>
                <th>Draft</th>
              </tr>
            </thead>
            <tbody>
              {eligible.courses.map((course) => (
                <tr key={course.courseId}>
                  <td><strong>{course.code}</strong></td>
                  <td>{course.name}</td>
                  <td>{course.creditHours}</td>
                  <td>{course.courseType}</td>
                  <td>{course.semester ?? "—"}</td>
                  <td>
                    {course.inDraft ? (
                      "Added"
                    ) : canAdd ? (
                      <button
                        className="button secondary"
                        onClick={() => add(course.courseId)}
                        disabled={Boolean(busyId)}
                      >
                        {busyId === course.courseId ? "Adding..." : "Add"}
                      </button>
                    ) : (
                      "—"
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}

export default EligibleCourses;
