import { useState } from "react";

import GuideLink from "./GuideLink.jsx";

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
      <div className="cc-intro">
        <GuideLink label="Which courses are listed?" title="Which courses are listed">
          <p>These are the other courses this student may take in the selected term:</p>
          <ul>
            <li>They have a published offering this term.</li>
            <li>They follow the student's semester progression and the term's season.</li>
            <li>The student has passed their prerequisites.</li>
          </ul>
          <p>Courses the student already completed, and the mandatory courses, are not listed here.</p>
        </GuideLink>
      </div>

      {editable && !mandatorySelected && (
        <p className="error-message" role="alert">
          Save the mandatory selection first, then you can add other courses.
        </p>
      )}

      {eligible.courses.length === 0 ? (
        <p className="acad-empty">No other course is open to this student in this term.</p>
      ) : (
        <div className="acad-table cc-table">
          <table>
            <thead>
              <tr>
                <th>Course</th>
                <th>Hours</th>
                <th>Type</th>
                <th>
                  <span className="sr-only">Add</span>
                </th>
              </tr>
            </thead>
            <tbody>
              {eligible.courses.map((course) => (
                <tr key={course.courseId}>
                  <td>
                    <span className="cc-course-name">
                      <strong>{course.code}</strong>
                      <small>{course.name}</small>
                    </span>
                  </td>
                  <td>{course.creditHours}</td>
                  <td>
                    {course.courseType}
                    {course.semester != null && <small className="cc-sub">Semester {course.semester}</small>}
                  </td>
                  <td className="cc-action">
                    {course.inDraft ? (
                      <span className="cc-chip ok">Added</span>
                    ) : canAdd ? (
                      <button className="button secondary" onClick={() => add(course.courseId)} disabled={Boolean(busyId)}>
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
