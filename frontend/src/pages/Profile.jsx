import { useEffect, useState } from "react";

import { fetchMe } from "../services/authService.js";

const ROLE_LABELS = {
  student: "Student",
  advisor: "Advisor",
  coordinator: "Coordinator",
  administrator: "Administrator",
};

const STUDENT_TYPE_LABELS = {
  normal: "Normal student",
  advising: "Advising student",
};

const ROLE_ABILITIES = {
  advisor: [
    "Review the advising students assigned to you",
    "Read their scheduling preferences and academic history",
    "Follow their registration progress",
  ],
  coordinator: [
    "Build and publish standard schedule templates",
    "Assign students to their standard groups",
    "Manage advisors and review student records",
  ],
  administrator: [
    "Create course offerings, slots and academic terms",
    "Maintain the course catalogue",
    "Activate or deactivate student accounts",
  ],
};

function ProfileField({ label, children }) {
  return (
    <div className="profile-field">
      <dt>{label}</dt>
      <dd>{children ?? "—"}</dd>
    </div>
  );
}

// Requirement 4: each user views only their own profile
function Profile() {
  const [data, setData] = useState(null);
  const [error, setError] = useState("");

  useEffect(() => {
    fetchMe()
      .then(setData)
      .catch((err) =>
        setError(
          err.response?.data?.message || "Your profile could not be loaded."
        )
      );
  }, []);

  if (error) {
    return (
      <div>
        <div className="page-heading">
          <div>
            <p className="eyebrow">GERMAN UNIVERSITY IN CAIRO</p>
            <h1>My Profile</h1>
          </div>
        </div>
        <p className="login-error" role="alert">
          {error}
        </p>
      </div>
    );
  }

  if (!data) {
    return <p className="profile-loading">Loading your profile...</p>;
  }

  const { profile, currentTerm } = data;
  const student = profile.student;
  const initial = (profile.fullName || "?").slice(0, 1);

  return (
    <div className="profile-page">
      <div className="page-heading">
        <div>
          <p className="eyebrow">GERMAN UNIVERSITY IN CAIRO</p>
          <h1>My Profile</h1>
        </div>
      </div>

      <section className="profile-hero">
        <div className="profile-avatar">{initial}</div>

        <div className="profile-hero-text">
          <h2>{profile.fullName}</h2>
          <p>{profile.email}</p>

          <div className="profile-tags">
            <span className="profile-tag">{ROLE_LABELS[profile.role]}</span>

            {student && (
              <span className="profile-tag soft">
                {STUDENT_TYPE_LABELS[student.studentType]}
              </span>
            )}

            {student?.major && <span className="profile-tag soft">{student.major}</span>}

            {student?.currentSemester && (
              <span className="profile-tag soft">Semester {student.currentSemester}</span>
            )}
          </div>
        </div>

        <div className="profile-term">
          <span>Current term</span>
          <strong>{currentTerm ? currentTerm.label : "No term in progress"}</strong>
        </div>
      </section>

      <div className="profile-columns">
        <section className="profile-card">
          <h2>Account</h2>
          <dl className="profile-grid">
            <ProfileField label="Full name">{profile.fullName}</ProfileField>
            <ProfileField label="GUC email">{profile.email}</ProfileField>
            <ProfileField label="Role">{ROLE_LABELS[profile.role]}</ProfileField>
          </dl>
        </section>

        {student ? (
          <section className="profile-card">
            <h2>Student details</h2>
            <dl className="profile-grid">
              <ProfileField label="Student ID">{student.studentId}</ProfileField>
              <ProfileField label="Student type">
                {STUDENT_TYPE_LABELS[student.studentType]}
              </ProfileField>
              <ProfileField label="Major">{student.major}</ProfileField>
              <ProfileField label="Current semester">
                {student.currentSemester}
              </ProfileField>
              <ProfileField label="Academic standing">
                {student.academicStanding}
              </ProfileField>

              {student.studentType === "advising" && (
                <ProfileField label="Assigned advisor">
                  {student.assignedAdvisor
                    ? `${student.assignedAdvisor.fullName} (${student.assignedAdvisor.email})`
                    : "Not assigned yet"}
                </ProfileField>
              )}

              <ProfileField
                label={
                  currentTerm
                    ? `Schedule status (${currentTerm.label})`
                    : "Schedule status"
                }
              >
                {student.scheduleStatus ?? "No current term"}
              </ProfileField>
            </dl>
          </section>
        ) : (
          <section className="profile-card">
            <h2>What you can do</h2>
            <ul className="profile-abilities">
              {(ROLE_ABILITIES[profile.role] ?? []).map((item) => (
                <li key={item}>{item}</li>
              ))}
            </ul>
          </section>
        )}
      </div>
    </div>
  );
}

export default Profile;
