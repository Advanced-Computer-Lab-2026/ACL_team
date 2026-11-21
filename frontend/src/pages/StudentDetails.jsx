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
        <div className="student-directory-error">
          {error}
        </div>
      </div>
    );
  }

  if (!student) {
    return null;
  }

  const isAdvising = student.studentType === "advising";
  const hasValue = (value) => value !== null && value !== undefined && String(value).trim() !== "";
  // "Study group: 4th semester" only repeats the semester, and "Enrollment: active" repeats the account status
  const studyGroup = /semester/i.test(student.studyGroup || "") ? null : student.studyGroup;
  const enrollment =
    String(student.enrollmentStatus || "").toLowerCase() === String(student.accountStatus || "").toLowerCase()
      ? null
      : student.enrollmentStatus;
  const facts = [
    ["Faculty / Major", [student.faculty, student.major].filter(hasValue).join(" / ")],
    ["GPA", student.gpa],
    ["Standing", isAdvising ? student.academicStanding : null],
    ["Study group", studyGroup],
    ["Enrollment", enrollment],
  ].filter(([, value]) => hasValue(value));
  const identityLine = [
    student.studentId,
    student.studentType ? student.studentType.charAt(0).toUpperCase() + student.studentType.slice(1) : null,
    student.currentSemester ? `Semester ${student.currentSemester}` : null,
  ]
    .filter(Boolean)
    .join("  ·  ");
  const previousAdvisors = (student.advisorHistory || []).filter((entry) => entry.unassignedAt);

  return (
    <div className="student-details-page">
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

      <section className="sd-card">
        <header className="sd-head">
          <span className="sd-avatar" aria-hidden="true">
            {(student.fullName || "?").slice(0, 1)}
          </span>

          <div className="sd-id">
            <h1>{student.fullName}</h1>
            <p>{student.email}</p>
            <p className="sd-line">{identityLine}</p>
          </div>

          <div className="sd-head-side">
            <span className={`status-badge ${student.accountStatus}`}>{student.accountStatus}</span>

            {user?.role === "administrator" && (
              <button
                type="button"
                onClick={handleAccountStatusChange}
                className={student.accountStatus === "active" ? "danger-button" : "success-button"}
              >
                {student.accountStatus === "active" ? "Deactivate Account" : "Activate Account"}
              </button>
            )}
          </div>
        </header>

        <div className="sd-body">
          <div className="sd-section">
            <h2>Details</h2>

            <div className="sd-facts">
              {facts.map(([label, value]) => (
                <div key={label}>
                  <small>{label}</small>
                  <strong>{value}</strong>
                </div>
              ))}

              <div>
                <small>Advisor</small>
                <strong>{student.assignedAdvisor ? student.assignedAdvisor.fullName : "Unassigned"}</strong>
                {student.assignedAdvisor?.email && <em>{student.assignedAdvisor.email}</em>}
              </div>
            </div>
          </div>

          {/* Req 59: Coordinators and Administrators see the advising summary here, always open.
              Advisors see it on the academic page instead. */}
          {["coordinator", "administrator"].includes(user?.role) && isAdvising && (
            <AdvisingSummary studentId={student.id} flat />
          )}

          {/* A normal student has no advising summary; the workflow state is shown here instead */}
          {!isAdvising && (
            <div className="sd-section">
              <h2>Workflow</h2>
              <div className="sd-facts">
                <div>
                  <small>Status</small>
                  <strong>{student.workflowStatus || "—"}</strong>
                </div>
                {student.blockingStep && (
                  <div>
                    <small>Next step</small>
                    <strong>{student.blockingStep}</strong>
                  </div>
                )}
              </div>
            </div>
          )}

          {/* Req 123: this student's own history of processing and reopening */}
          {["coordinator", "administrator"].includes(user?.role) && isAdvising && (
            <div className="sd-section">
              <h2>Schedule history</h2>
              <p className="sd-sub">Each time this student's schedule was processed or reopened</p>

              <ScheduleHistoryTable studentUserId={student.id} embedded />
            </div>
          )}

          {/* The current advisor is in the banner; only earlier advisors are listed here */}
          {previousAdvisors.length > 0 && (
            <div className="sd-section">
              <h2>Previous advisors</h2>
              <ul className="sd-previous">
                {previousAdvisors.map((entry, index) => (
                  <li key={`${index}-${entry.assignedAt}`}>
                    <strong>{entry.advisor ? entry.advisor.fullName : "No advisor"}</strong>
                    <span>
                      {entry.assignedAt ? new Date(entry.assignedAt).toLocaleDateString() : "—"} to{" "}
                      {new Date(entry.unassignedAt).toLocaleDateString()}
                    </span>
                  </li>
                ))}
              </ul>
            </div>
          )}

          {student.lastUpdateTime && (
            <p className="sd-updated">Last updated {new Date(student.lastUpdateTime).toLocaleString()}</p>
          )}
        </div>
      </section>
    </div>
  );
}

export default StudentDetails;