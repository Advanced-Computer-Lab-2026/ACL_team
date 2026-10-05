import { useEffect, useState } from "react";
import {
  BrowserRouter,
  Routes,
  Route,
} from "react-router-dom";

import Advising from "./pages/Advising.jsx";
import Sidebar from "./components/Sidebar";
import Schedule from "./pages/Schedule";
import RegisteredCourses from "./pages/RegisteredCourses";
import Wallet from "./pages/Wallet";
import CourseSlotDetails from "./pages/CourseSlotDetails";
import EligibleSwapGroups from "./pages/EligibleSwapGroups";
import AssignStandardGroup from "./pages/AssignStandardGroup";
import StudentDirectory from "./pages/StudentDirectory.jsx";
import StudentDetails from "./pages/StudentDetails.jsx";
import MySchedulingPreferences from "./pages/MySchedulingPreferences.jsx";
import StudentPreferences from "./pages/StudentPreferences.jsx";
import Login from "./pages/Login.jsx";
import Profile from "./pages/Profile.jsx";
import ForgotPassword from "./pages/ForgotPassword.jsx";
import ProtectedRoute from "./components/ProtectedRoute.jsx";

import CourseOfferings from "./pages/CourseOfferings.jsx";
import Courses from "./pages/Courses.jsx";
import Terms from "./pages/AcademicTerms.jsx";
import Notifications from "./pages/Notifications.jsx";
import StudentPreferencesList from "./pages/StudentPreferencesList.jsx";

import { AuthProvider } from "./context/AuthContext.jsx";
import AdvisorStudents from "./pages/AdvisorStudents";
import StudentAdvisingDetails from "./pages/StudentAdvisingDetails";

function Placeholder({ title }) {
  return (
    <div>
      <div className="page-heading">
        <div>
          <p className="eyebrow">
            GERMAN UNIVERSITY IN CAIRO
          </p>

          <h1>{title}</h1>
        </div>
      </div>

      <div className="placeholder-card">
        <h2>{title}</h2>
        <p>We'll build this page next.</p>
      </div>
    </div>
  );
}

function App() {
  const [theme, setTheme] = useState(
    () => localStorage.getItem("theme") || "light"
  );

  useEffect(() => {
    document.documentElement.dataset.theme = theme;
    localStorage.setItem("theme", theme);
  }, [theme]);

  function toggleTheme() {
    setTheme((current) =>
      current === "light" ? "dark" : "light"
    );
  }

  return (
    <AuthProvider>
      <BrowserRouter>
        <Routes>

          {/* Public pages */}
          <Route
            path="/login"
            element={<Login />}
          />

          <Route
            path="/forgot-password"
            element={<ForgotPassword />}
          />

          {/* Protected application */}
          <Route
            path="/*"
            element={
              <ProtectedRoute>
                <div className="app-layout">

                  <Sidebar
                    theme={theme}
                    toggleTheme={toggleTheme}
                  />

                  <main className="main-content">
                    <Routes>

                      <Route
                        path="/"
                        element={<Schedule />}
                      />

                      <Route
                        path="/students/:studentId/schedule"
                        element={<Schedule />}
                      />

                      <Route
                        path="/courses/:courseId"
                        element={<CourseSlotDetails />}
                      />
                      <Route
                        path="/courses"
                        element={<RegisteredCourses />}
                      />

                      <Route
                        path="/advising"
                        element={<Advising />}
                      />

                      <Route
                        path="/wallet"
                        element={<Wallet />}
                      />

                      <Route
                        path="/profile"
                        element={<Profile />}
                      />

                      <Route
                        path="/swap-groups"
                        element={<EligibleSwapGroups />}
                      />

                      <Route
                        path="/preferences"
                        element={<MySchedulingPreferences />}
                      />

                      <Route
                        path="/students/:studentId/preferences"
                        element={<StudentPreferences />}
                      />

                      <Route
                        path="/assign-group"
                        element={<AssignStandardGroup />}
                      />

                      {/* Student Preferences List */}
                      <Route
                        path="/student-preferences"
                        element={<StudentPreferencesList />}
                      />

                      {/* Member 5 - Course Offerings */}
                      <Route
                        path="/offerings"
                        element={<CourseOfferings />}
                      />

                      {/* Course Catalogue */}
                      <Route
                        path="/course-catalogue"
                        element={<Courses />}
                      />

                      {/* Academic Terms */}
                      <Route
                        path="/terms"
                        element={<Terms />}
                      />

                      {/* Notifications */}
                      <Route
                        path="/notifications"
                        element={<Notifications />}
                      />

                      {/* Student Directory */}
                      <Route
                        path="/students"
                        element={<StudentDirectory />}
                      />

                      <Route
                        path="/students/:studentId"
                        element={<StudentDetails />}
                      />

                      {/* Other pages */}
                      <Route
                        path="/plan"
                        element={
                          <Placeholder title="Graduation Plan" />
                        }
                      />

                      <Route
                        path="/requests"
                        element={
                          <Placeholder title="Requests" />
                        }
                      />
                      
                      {/* Member 7 - Advising students, academic history & transcript (Req 50-56, 61) */}
                      <Route
                        path="/advisor/students"
                        element={<AdvisorStudents />}
                      />

                      <Route
                        path="/students/:studentId/advising"
                        element={<StudentAdvisingDetails mode="advisor" />}
                      />

                      <Route
                        path="/coordinator/students/:studentId/academic"
                        element={<StudentAdvisingDetails mode="coordinator" />}
                      />

                      <Route
                        path="/my/academic-history"
                        element={<StudentAdvisingDetails key="my-history" mode="self" initialTab="history" />}
                      />

                      <Route
                        path="/my/transcript"
                        element={<StudentAdvisingDetails key="my-transcript" mode="self" initialTab="transcript" />}
                      />

                    </Routes>
                  </main>

                </div>
              </ProtectedRoute>
            }
          />

        </Routes>
      </BrowserRouter>
    </AuthProvider>
  );
}

export default App;