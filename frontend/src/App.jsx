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
import { AuthProvider } from "./context/AuthContext.jsx";
import Courses from "./pages/Courses.jsx";
import Terms from "./pages/AcademicTerms.jsx";
import Notifications from "./pages/Notifications.jsx";
import StudentPreferencesList from "./pages/StudentPreferencesList.jsx";

function Placeholder({ title }) {
  return (
    <div>
      <div className="page-heading">
        <div>
          <p className="eyebrow">GERMAN UNIVERSITY IN CAIRO</p>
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
        <Route path="/login" element={<Login />} />
        <Route path="/forgot-password" element={<ForgotPassword />} />

        {/* Every other page requires a logged-in user */}
        <Route
          path="/*"
          element={
            <ProtectedRoute>
      <div className="app-layout">
        <Sidebar theme={theme} toggleTheme={toggleTheme} />

        <main className="main-content">
          <Routes>
            <Route path="/" element={<Schedule />} />

            <Route
              path="/students/:studentId/schedule"
              element={<Schedule />}
            />

            <Route
              path="/courses/:courseId"
              element={<CourseSlotDetails />}
            />

            <Route path="/courses" element={<RegisteredCourses />} />
            <Route path="/advising" element={<Advising />} />
            <Route path="/wallet" element={<Wallet />} />
            <Route path="/profile" element={<Profile />} />

            <Route path="/swap-groups" element={<EligibleSwapGroups />} />
              <Route path="/preferences" element={<MySchedulingPreferences />} />
<Route path="/students/:studentId/preferences" element={<StudentPreferences />} />
            <Route path="/assign-group" element={<AssignStandardGroup />} />
<Route path="/student-preferences" element={<StudentPreferencesList />} />
            <Route
              path="/offerings"
              element={<Placeholder title="Course Offerings" />}
            />
            <Route path="/notifications" element={<Notifications />} />
            <Route
              path="/plan"
              element={<Placeholder title="Graduation Plan" />}
            />

            <Route
              path="/requests"
              element={<Placeholder title="Requests" />}
            />
            <Route path="/students" element={<StudentDirectory />} />
<Route
  path="/students/:studentId"
  element={<StudentDetails />}
/>
<Route path="/course-catalogue" element={<Courses />} />
<Route path="/terms" element={<Terms />} />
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
