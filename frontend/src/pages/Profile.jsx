import { useEffect, useState } from "react";

import { fetchMe } from "../services/authService.js";
import PersonCard from "../components/PersonCard.jsx";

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

  return (
    <div className="profile-page">
      <div className="page-heading">
        <div>
          <p className="eyebrow">GERMAN UNIVERSITY IN CAIRO</p>
          <h1>My Profile</h1>
        </div>
      </div>

      <PersonCard
        name={profile.fullName}
        email={profile.email}
        line={[
          ROLE_LABELS[profile.role],
          student && STUDENT_TYPE_LABELS[student.studentType],
          student?.major,
          student?.currentSemester ? `Semester ${student.currentSemester}` : null,
        ]
          .filter(Boolean)
          .join("  ·  ")}
        side={
          <div className="sd-term">
            <small>Current term</small>
            <strong>{currentTerm ? currentTerm.label : "No term in progress"}</strong>
          </div>
        }
        facts={[
          ["Role", ROLE_LABELS[profile.role]],
          student && ["Student ID", student.studentId],
          student && ["Student type", STUDENT_TYPE_LABELS[student.studentType]],
          student && ["Major", student.major],
          student && ["Semester", student.currentSemester],
          student && ["Academic standing", student.academicStanding],
          student?.studentType === "advising" && [
            "Assigned advisor",
            student.assignedAdvisor ? student.assignedAdvisor.fullName : "Not assigned yet",
            student.assignedAdvisor?.email,
          ],
          student && [currentTerm ? `Schedule status (${currentTerm.label})` : "Schedule status", student.scheduleStatus ?? "No current term"],
        ].filter(Boolean)}
      />
    </div>
  );
}

export default Profile;
