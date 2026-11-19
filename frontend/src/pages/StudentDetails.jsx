import { ChevronDown } from "lucide-react";
import { useEffect, useState } from "react";
import { useConfirm } from "../components/feedbackContext.js";
import { useAuth } from "../context/useAuth.js";
import AdvisingSummary from "../components/AdvisingSummary.jsx";
import ScheduleHistoryTable from "../components/ScheduleHistoryTable.jsx";
import { Link, useNavigate, useParams } from "react-router-dom";

import {
  getStudentDetails,
  updateAccountStatus,
} from "../services/studentManagementService.js";

function StudentDetails() {
  const [historyOpen, setHistoryOpen] = useState(false);
  const confirm = useConfirm();
  const { user } = useAuth();
  const { studentId } = useParams();
  const navigate = useNavigate();

  const [student, setStudent] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  // Temporary development role.
  // We will connect this to the real logged-in user later.

  async function loadStudent() {
    try {
      setLoading(true);
      setError("");

      const data = await getStudentDetails(studentId);

      setStudent(data.student);
    } catch (err) {
      setError(
        err.message || "Failed to load student details."
      );
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    loadStudent();
  }, [studentId]);

  async function handleAccountStatusChange() {
    if (!student) {
      return;
    }

    const newStatus = student.accountStatus !== "active";

    const confirmed = await confirm({
      title: `${newStatus ? "Activate" : "Deactivate"} this account?`,
      message: newStatus
        ? "The student will be able to log in again."
        : "The student will no longer be able to log in.",
      confirmLabel: newStatus ? "Activate" : "Deactivate",
      tone: newStatus ? "default" : "danger",
    });

    if (!confirmed) {
      return;
    }

    try {
      setError("");

      await updateAccountStatus(student.id, newStatus);

      setStudent((current) => ({
        ...current,
        accountStatus: newStatus ? "active" : "inactive",
      }));
    } catch (err) {
      setError(
        err.message || "Failed to update account status."
      );
    }
  }

  if (loading) {
    return (
      <div className="student-details-page">
        <p>Loading student details...</p>
      </div>
    );
  }

  if (error && !student) {
    return (
      <div className="student-details-page">
        <button
          type="button"
          onClick={() => navigate("/students")}
        >
          ← Back to Students
        </button>

        <div className="student-directory-error">
          {error}
        </div>
      </div>
    );
  }

  if (!student) {
    return null;
  }

  return (
    <div className="student-details-page">
      <div className="student-details-top">
        <button
          type="button"
          onClick={() => navigate("/students")}
          className="secondary-button"
        >
          ← Back to Students
        </button>

        <div className="student-details-actions">
          {user?.role === "administrator" && (
            <button
              type="button"
              onClick={handleAccountStatusChange}
              className={
                student.accountStatus === "active"
                  ? "danger-button"
                  : "success-button"
              }
            >
              {student.accountStatus === "active"
                ? "Deactivate Account"
                : "Activate Account"}
            </button>
          )}
        </div>
      </div>

      {error && (
        <div className="student-directory-error">
          {error}
        </div>
      )}

      {/* The places a coordinator goes from here, as tabs: academic history and extra hours (Reqs 54-56, 83-97),
          the draft schedule (Reqs 75-82) and the student's scheduling preferences */}
      {["advisor", "coordinator"].includes(user?.role) && student.studentType === "advising" && (
        <nav className="sd-tabs" aria-label="Student sections">
          <span className="sd-tab on" aria-current="page">
            Overview
          </span>

          {user?.role === "coordinator" && (
            <button
              type="button"
              className="sd-tab"
              onClick={() =>
                navigate(`/coordinator/students/${student.id}/academic`, { state: { backTo: `/students/${studentId}` } })
              }
            >
              Academic history
            </button>
          )}

          {user?.role === "coordinator" && (
            <button
              type="button"
              className="sd-tab"
              onClick={() =>
                navigate(`/coordinator/students/${student.id}/academic`, {
                  state: { backTo: `/students/${studentId}`, tab: "extraHours" },
                })
              }
            >
              Extra hours
            </button>
          )}

          {user?.role === "coordinator" && (
            <button type="button" className="sd-tab" onClick={() => navigate(`/advising-schedules/${student.studentId}`)}>
              Schedule
            </button>
          )}

          <Link to={`/students/${student.id}/preferences`} className="sd-tab">
            Preferences
          </Link>
        </nav>
      )}

      <div className="student-details-header">
        <div>
          <h1>{student.fullName}</h1>
          <p>{student.email}</p>
        </div>

        <span
          className={`status-badge ${
            student.accountStatus
          }`}
        >
          {student.accountStatus}
        </span>
      </div>

      {/* Req 59: Coordinators and Administrators see the advising summary here, as a dropdown to keep the page light.
          Advisors see it on the academic page instead. */}
      {["coordinator", "administrator"].includes(user?.role) && student.studentType === "advising" && (
        <AdvisingSummary studentId={student.id} collapsible defaultOpen={false} />
      )}

      {/* Req 123: this student's own history of processing and reopening, loaded when it is opened */}
      {["coordinator", "administrator"].includes(user?.role) && student.studentType === "advising" && (
        <details className="acad-card sd-history" onToggle={(event) => setHistoryOpen(event.currentTarget.open)}>
          <summary className="advising-summary-toggle">
            <span>
              <h2>Schedule history</h2>
              <small>Each time this student's schedule was processed or reopened</small>
            </span>

            <ChevronDown size={20} aria-hidden="true" />
          </summary>

          {historyOpen && <ScheduleHistoryTable studentUserId={student.id} embedded />}
        </details>
      )}

      <div className="student-details-grid">
        <section className="student-details-card">
          <h2>Identity</h2>

          <div className="details-row">
            <span>Full Name</span>
            <strong>{student.fullName}</strong>
          </div>

          <div className="details-row">
            <span>Student ID</span>
            <strong>{student.studentId}</strong>
          </div>

          <div className="details-row">
            <span>Email</span>
            <strong>{student.email}</strong>
          </div>

          <div className="details-row">
            <span>Student Type</span>
            <strong>{student.studentType}</strong>
          </div>

          <div className="details-row">
            <span>Faculty</span>
            <strong>{student.faculty || "—"}</strong>
          </div>

          <div className="details-row">
            <span>Major</span>
            <strong>{student.major || "—"}</strong>
          </div>
        </section>

        <section className="student-details-card">
          <h2>Academic Information</h2>

          <div className="details-row">
            <span>Current Semester</span>
            <strong>
              {student.currentSemester
                ? `Semester ${student.currentSemester}`
                : "—"}
            </strong>
          </div>

          <div className="details-row">
            <span>Study Group</span>
            <strong>{student.studyGroup || "—"}</strong>
          </div>

          <div className="details-row">
            <span>GPA</span>
            <strong>
              {student.gpa !== null &&
              student.gpa !== undefined
                ? student.gpa
                : "—"}
            </strong>
          </div>

          {student.studentType === "advising" && (
  <div className="details-row">
    <span>Academic Standing</span>
    <strong>
      {student.academicStanding || "—"}
    </strong>
  </div>
)}

          <div className="details-row">
            <span>Enrollment Status</span>
            <strong>
              {student.enrollmentStatus || "—"}
            </strong>
          </div>
        </section>

        <section className="student-details-card">
          <h2>Advising & Workflow</h2>

          <div className="details-row">
            <span>Assigned Advisor</span>

            <strong>
              {student.assignedAdvisor
                ? student.assignedAdvisor.fullName
                : "Unassigned"}
            </strong>
          </div>

          {student.assignedAdvisor && (
            <div className="details-row">
              <span>Advisor Email</span>

              <strong>
                {student.assignedAdvisor.email}
              </strong>
            </div>
          )}

          <div className="details-row">
            <span>Workflow Status</span>

            <strong>
              {student.workflowStatus || "—"}
            </strong>
          </div>

          <div className="details-row">
            <span>Blocking Step</span>

            <strong>
              {student.blockingStep || "—"}
            </strong>
          </div>

          <div className="details-row">
            <span>Last Update</span>

            <strong>
              {student.lastUpdateTime
                ? new Date(
                    student.lastUpdateTime
                  ).toLocaleString()
                : "—"}
            </strong>
          </div>
        </section>

        <section className="student-details-card">
          <h2>Advisor History</h2>

          {!student.advisorHistory ||
          student.advisorHistory.length === 0 ? (
            <p>No advisor history available.</p>
          ) : (
            <div className="advisor-history">
              {student.advisorHistory.map(
                (entry, index) => (
                  <div
                    key={`${index}-${entry.assignedAt}`}
                    className="advisor-history-item"
                  >
                    <strong>
                      {entry.advisor
                        ? entry.advisor.fullName
                        : "No advisor"}
                    </strong>

                    {entry.advisor && (
                      <span>
                        {entry.advisor.email}
                      </span>
                    )}

                    <small>
                      Assigned:{" "}
                      {entry.assignedAt
                        ? new Date(
                            entry.assignedAt
                          ).toLocaleString()
                        : "—"}
                    </small>

                    {entry.unassignedAt && (
                      <small>
                        Unassigned:{" "}
                        {new Date(
                          entry.unassignedAt
                        ).toLocaleString()}
                      </small>
                    )}
                  </div>
                )
              )}
            </div>
          )}
        </section>
      </div>
    </div>
  );
}

export default StudentDetails;