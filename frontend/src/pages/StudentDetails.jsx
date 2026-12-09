import { useEffect, useState } from "react";
import { useConfirm, useToast } from "../components/feedbackContext.js";
import { useAuth } from "../context/useAuth.js";
import AdvisingSummary from "../components/AdvisingSummary.jsx";
import ScheduleHistoryTable from "../components/ScheduleHistoryTable.jsx";
import { useNavigate, useParams, useSearchParams } from "react-router-dom";
import TutoringAssignments from "../components/TutoringAssignments.jsx";
import StudentAdvisingDetails from "./StudentAdvisingDetails.jsx";
import Schedule from "./Schedule.jsx";
import StudentPreferences from "./StudentPreferences.jsx";

import {
  getStudentDetails,
  updateAccountStatus,
} from "../services/studentManagementService.js";

function StudentDetails() {
  const confirm = useConfirm();
  const toast = useToast();
  const { user } = useAuth();
  const { studentId } = useParams();
  // ?tab=tutoring (from a tutoring notification) opens that tab
  const [searchParams] = useSearchParams();
  const [tab, setTab] = useState(["tutoring", "transcript"].includes(searchParams.get("tab")) ? searchParams.get("tab") : "overview");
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
      toast.success(newStatus ? "Account activated." : "Account deactivated.");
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
  // The advisor and the coordinator get the same page; the mode decides which actions the tabs offer
  const staffMode = user?.role === "advisor" ? "advisor" : "coordinator";
  const previousAdvisors = (student.advisorHistory || []).filter((entry) => entry.unassignedAt);

  return (
    <div className="student-details-page">
      {error && (
        <div className="student-directory-error">
          {error}
        </div>
      )}

      {/* One page, tabs in place: the student's own details are the Overview only; every other tab shows just its content */}
      {["advisor", "coordinator"].includes(user?.role) && student.studentType === "advising" && (
        <nav className="sd-tabs" role="tablist" aria-label="Student sections">
          {[
            ["overview", "Overview"],
            ["academic", "Academic history"],
            ["transcript", "Transcript"],
            ["mandatory", "Mandatory courses"],
            ["extraHours", "Extra hours"],
            ["schedule", "Schedule"],
            ["preferences", "Preferences"],
            ["tutoring", "Tutoring"],
          ].map(([id, label]) => (
            <button
              key={id}
              type="button"
              role="tab"
              aria-selected={tab === id}
              className={`sd-tab${tab === id ? " on" : ""}`}
              onClick={() => setTab(id)}
            >
              {label}
            </button>
          ))}
        </nav>
      )}

      {tab === "academic" && (
        <StudentAdvisingDetails key="academic" mode={staffMode} studentId={student.id} embeddedTabs={["history"]} />
      )}
      {tab === "transcript" && (
        <StudentAdvisingDetails key="transcript" mode={staffMode} studentId={student.id} embeddedTabs={["transcript"]} />
      )}
      {tab === "mandatory" && (
        <StudentAdvisingDetails key="mandatory" mode={staffMode} studentId={student.id} embeddedTabs={["mandatory"]} />
      )}
      {tab === "extraHours" && (
        <StudentAdvisingDetails key="extra" mode={staffMode} studentId={student.id} embeddedTabs={["extraHours"]} />
      )}
      {tab === "schedule" && <Schedule studentId={student.studentId} embedded />}
      {tab === "preferences" && <StudentPreferences studentId={student.id} embedded />}
      {/* Sprint 3 - Peer tutoring, flow step 4 */}
      {tab === "tutoring" && <TutoringAssignments studentId={student.id} />}

      {tab === "overview" && (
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

            {["advisor", "coordinator"].includes(user?.role) && isAdvising && (
              <button
                type="button"
                className="button primary"
                onClick={() => navigate(`/students/${student.id}/draft`, { state: { backTo: `/students/${studentId}` } })}
              >
                Choose courses
              </button>
            )}

            {user?.role === "administrator" && (
              <button
                type="button"
                onClick={handleAccountStatusChange}
                className={student.accountStatus === "active" ? "button reject" : "button approve"}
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
          {["advisor", "coordinator", "administrator"].includes(user?.role) && isAdvising && (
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
          {["advisor", "coordinator", "administrator"].includes(user?.role) && isAdvising && (
            <div className="sd-section">
              <h2>Schedule history</h2>
              <p className="sd-sub">Each time this student's schedule was processed or reopened</p>

              <ScheduleHistoryTable studentUserId={student.id} embedded canExport={user?.role !== "advisor"} />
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
      )}
    </div>
  );
}

export default StudentDetails;