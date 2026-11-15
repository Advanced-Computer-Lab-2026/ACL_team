// Member 7 - Electives on the academic history (Req 54): 4 required, from the MET and DMET Curriculum sheet
function ElectiveProgress({ electives }) {
  if (!electives) return null;

  const { required, completed = [], current = [], remainingCount } = electives;

  return (
    // Full width like the course table above (the history view is a column of
    // cards aligned to the start, or a 2-column grid in the glass theme)
    <section className="acad-card" style={{ alignSelf: "stretch", gridColumn: "1 / -1" }}>
      <h2>Electives</h2>
      <p>
        {completed.length} of {required} completed
        {current.length > 0 ? ` · ${current.length} in progress` : ""} · {remainingCount} remaining
      </p>

      {completed.length + current.length > 0 && (
        <div className="acad-table">
          <table>
            <thead>
              <tr>
                <th>Code</th>
                <th>Course</th>
                <th>Hours</th>
                <th>Status</th>
              </tr>
            </thead>
            <tbody>
              {completed.map((c) => (
                <tr key={c.code}>
                  <td><strong>{c.code}</strong></td>
                  <td>{c.name}</td>
                  <td>{c.creditHours}</td>
                  <td>Completed ({c.grade})</td>
                </tr>
              ))}
              {current.map((c) => (
                <tr key={c.code}>
                  <td><strong>{c.code}</strong></td>
                  <td>{c.name}</td>
                  <td>{c.creditHours}</td>
                  <td>In progress</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}

export default ElectiveProgress;
