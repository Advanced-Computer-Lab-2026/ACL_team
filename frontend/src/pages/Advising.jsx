import { useEffect, useState } from "react";
import {
  addAdvisor,
  removeAdvisor,
  getAdvisors,
  getAdvisingStudents,
  assignAdvisor,
} from "../services/advisingService";
import StudentSelect from "../components/StudentSelect";

export default function Advising() {
  const [email, setEmail] = useState("");
  const [studentId, setStudentId] = useState("");
  const [advisorEmail, setAdvisorEmail] = useState("");

  const [advisors, setAdvisors] = useState([]);
  const [students, setStudents] = useState([]);

  const [message, setMessage] = useState("");
  const [error, setError] = useState("");

  async function loadData() {
    try {
      setError("");

      const [advisorResult, studentResult] = await Promise.all([
        getAdvisors(),
        getAdvisingStudents(),
      ]);

      setAdvisors(advisorResult.advisors);
      setStudents(studentResult.students);
    } catch (err) {
      setError(
        err.response?.data?.error?.message ||
          "Could not load advising data."
      );
    }
  }

  useEffect(() => {
    loadData();
  }, []);

  async function handleAddAdvisor(e) {
    e.preventDefault();

    try {
      setError("");
      setMessage("");

      const result = await addAdvisor(email);

      setMessage(
        `${result.advisor.fullName} was added successfully.`
      );

      setEmail("");
      await loadData();
    } catch (err) {
      setError(
        err.response?.data?.error?.message ||
          "Could not add advisor."
      );
    }
  }

  async function handleRemoveAdvisor(e) {
    e.preventDefault();

    try {
      setError("");
      setMessage("");

      const result = await removeAdvisor(email);

      setMessage(
        `${result.advisor.fullName} was removed successfully.`
      );

      setEmail("");
      await loadData();
    } catch (err) {
      setError(
        err.response?.data?.error?.message ||
          "Could not remove advisor."
      );
    }
  }

  async function handleAssignAdvisor(e) {
    e.preventDefault();

    try {
      setError("");
      setMessage("");

      const result = await assignAdvisor(
        studentId,
        advisorEmail
      );

      setMessage(
        `${result.advisor.fullName} was assigned to ${result.student.fullName}.`
      );

      setStudentId("");
      setAdvisorEmail("");

      await loadData();
    } catch (err) {
      setError(
        err.response?.data?.error?.message ||
          "Could not assign advisor."
      );
    }
  }

  return (
    <div>
      <div className="page-heading">
        <div>
          <p className="eyebrow">GERMAN UNIVERSITY IN CAIRO</p>
          <h1>Advising</h1>
          <p className="page-description">
            Manage advisors and advising students.
          </p>
        </div>
      </div>

      {message && (
        <div className="assign-feedback success">
          {message}
        </div>
      )}

      {error && (
        <div className="assign-feedback error">
          {error}
        </div>
      )}

      {/* Add / Remove Advisor */}

      <section className="courses-panel">
        <div className="section-heading">
          <h2>Advisor Management</h2>
          <p>
            Add or remove an advisor using their GUC email.
          </p>
        </div>

        <form onSubmit={handleAddAdvisor}>
          <div className="lookup-form">
            <label>Advisor GUC Email</label>

            <div className="lookup-row">
              <input
                type="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="advisor@guc.edu.eg"
                required
              />

              <button
                type="submit"
                className="button primary"
              >
                Add Advisor
              </button>

              <button
                type="button"
                className="button secondary"
                onClick={handleRemoveAdvisor}
              >
                Remove
              </button>
            </div>
          </div>
        </form>
      </section>

      {/* Current Advisors */}

      <section
        className="courses-panel"
        style={{ marginTop: "22px" }}
      >
        <div className="section-heading">
          <h2>Advisors in Advising System</h2>
        </div>

        {advisors.length === 0 ? (
          <p className="courses-message">
            No advisors currently added.
          </p>
        ) : (
          <div className="courses-table-wrap">
            <table className="courses-table">
              <thead>
                <tr>
                  <th>Name</th>
                  <th>GUC Email</th>
                  <th>Status</th>
                </tr>
              </thead>

              <tbody>
                {advisors.map((advisor) => (
                  <tr key={advisor._id}>
                    <td>{advisor.fullName}</td>
                    <td>{advisor.email}</td>
                    <td>
                      {advisor.inAdvisingSystem
                        ? "Active"
                        : "Removed"}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {/* Assign Advisor */}

      <section
        className="courses-panel"
        style={{ marginTop: "22px" }}
      >
        <div className="section-heading">
          <h2>Assign Advisor</h2>
          <p>
            Assign or reassign an advisor to an advising student.
          </p>
        </div>

        <form onSubmit={handleAssignAdvisor}>
          <div className="lookup-form">
            <label htmlFor="advising-student-id">Student ID</label>

            <div className="lookup-row">
              <StudentSelect
                id="advising-student-id"
                studentTypes={["advising"]}
                value={studentId}
                onChange={setStudentId}
                required
              />
            </div>

            <label style={{ marginTop: "14px" }}>
              Advisor GUC Email
            </label>

            <div className="lookup-row">
              <input
                type="email"
                value={advisorEmail}
                onChange={(e) =>
                  setAdvisorEmail(e.target.value)
                }
                placeholder="advisor@guc.edu.eg"
                required
              />

              <button
                type="submit"
                className="button primary"
              >
                Assign Advisor
              </button>
            </div>
          </div>
        </form>
      </section>

      {/* Advising Students */}

      <section
        className="courses-panel"
        style={{ marginTop: "22px" }}
      >
        <div className="section-heading">
          <h2>Advising Students</h2>
        </div>

        {students.length === 0 ? (
          <p className="courses-message">
            No advising students found.
          </p>
        ) : (
          <div className="courses-table-wrap">
            <table className="courses-table">
              <thead>
                <tr>
                  <th>Student</th>
                  <th>Student ID</th>
                  <th>Advisor</th>
                  <th>Advisor Email</th>
                </tr>
              </thead>

              <tbody>
                {students.map((student) => (
                  <tr key={student._id}>
                    <td>{student.fullName}</td>
                    <td>{student.studentId}</td>

                    <td>
                      {student.assignedAdvisor?.fullName ||
                        "Not assigned"}
                    </td>

                    <td>
                      {student.assignedAdvisor?.email ||
                        "—"}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}