/*
 * Requirement 70: the other courses the advising student may take in the
 * selected term (published offerings that follow the student's semester
 * progression, offering season and passed prerequisites). Completed and
 * mandatory courses are not listed here.
 */
function EligibleCourses({ eligible }) {
  return (
    <div className="eligible-courses">
      <h3>Other eligible courses</h3>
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
                <th>In draft</th>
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
                  <td>{course.inDraft ? "Yes" : "No"}</td>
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
