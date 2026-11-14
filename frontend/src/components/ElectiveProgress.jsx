// Member 7 - Electives on the academic history (Req 54): 4 required, from the MET and DMET Curriculum sheet
function ElectiveProgress({ electives }) {
  if (!electives) return null;

  const { required, completed = [], current = [], remainingCount } = electives;

  return (
    <section className="acad-card">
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
