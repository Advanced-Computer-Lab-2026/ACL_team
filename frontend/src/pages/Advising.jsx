import { useEffect, useState } from "react";
import { useConfirm, useToast } from "../components/feedbackContext.js";
import {
  addAdvisor,
  removeAdvisor,
  getAdvisors,
  getAdvisingStudents,
  assignAdvisor,
} from "../services/advisingService";
import StudentSelect from "../components/StudentSelect";
import Pager, { usePaged } from "../components/Pager.jsx";



export default function Advising() {
  const confirm = useConfirm();
  const toast = useToast();
  const [email, setEmail] = useState("");
  const [studentId, setStudentId] = useState("");
  const [advisorEmail, setAdvisorEmail] = useState("");

  const [advisors, setAdvisors] = useState([]);
  const [students, setStudents] = useState([]);
  const paged = usePaged(students, 10, students);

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

    const confirmed = await confirm({
      title: "Remove this advisor?",
      message: `${email || "This advisor"} will no longer be part of the advising system.`,
      confirmLabel: "Remove advisor",
      tone: "danger",
    });

    if (!confirmed) {
      return;
    }

    try {
      setError("");
      setMessage("");

      const result = await removeAdvisor(email);

      setMessage(
        `${result.advisor.fullName} was removed successfully.`
      );
      toast.success(`${result.advisor.fullName} was removed.`);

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

    if (!studentId) {
      setMessage("");
      setError("Choose a student first.");
      return;
    }

    const confirmed = await confirm({
      title: "Assign this advisor?",
      message: `${advisorEmail || "The advisor"} will be assigned to student ${studentId || ""}. An earlier advisor is replaced.`,
      confirmLabel: "Assign advisor",
    });

    if (!confirmed) {
      return;
    }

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
      toast.success(`${result.advisor.fullName} was assigned to ${result.student.fullName}.`);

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

            <div className="page-split">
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

        {/* Assign Advisor */}

      <section
        className="courses-panel"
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
      </div>

      <div className="page-split page-split-lists">
        {/* Current Advisors */}

      <section
        className="courses-panel"
      >
        <div className="section-heading">
          <h2>Advisors in Advising System</h2>
        </div>

        {advisors.length === 0 ? (
          <p className="courses-message">
            No advisors currently added.
          </p>
        ) : (
          <ul className="person-list">
            {advisors.map((advisor) => (
              <li key={advisor._id}>
                <span className="person-avatar">
                  {(advisor.fullName || "?").slice(0, 1)}
                </span>

                <div>
                  <strong>{advisor.fullName}</strong>
                  <span>{advisor.email}</span>
                </div>

                <span
                  className={`status-badge ${
                    advisor.inAdvisingSystem ? "active" : "inactive"
                  }`}
                >
                  {advisor.inAdvisingSystem ? "Active" : "Removed"}
                </span>
              </li>
            ))}
          </ul>
        )}
      </section>

        {/* Advising Students */}

      <section
        className="courses-panel"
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
                {paged.rows.map((student) => (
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

        <Pager paged={paged} noun="students" />
      </section>
      </div>
    </div>
  );
}