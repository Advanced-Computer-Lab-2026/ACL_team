import { useEffect, useState } from "react";

import {
  BrowserRouter,
  Routes,
  Route,
} from "react-router-dom";

// Existing pages
import Advising from "./pages/Advising.jsx";
import Schedule from "./pages/Schedule";
import Dashboard from "./pages/Dashboard.jsx";
import CommandPalette from "./components/CommandPalette.jsx";
import AccessDeniedNotice from "./components/AccessDeniedNotice.jsx";
import TopBar from "./components/TopBar.jsx";
import { FeedbackProvider } from "./components/Feedback.jsx";
import RegisteredCourses from "./pages/RegisteredCourses";
import Wallet from "./pages/Wallet";
import ExtraHoursFinancialRecords from "./pages/ExtraHoursFinancialRecords.jsx";
import ExtraHoursFinancialRecordDetails from "./pages/ExtraHoursFinancialRecordDetails.jsx";
import MyExtraHoursFinancialHistory from "./pages/MyExtraHoursFinancialHistory.jsx";
import CourseSlotDetails from "./pages/CourseSlotDetails";
import EligibleSwapGroups from "./pages/EligibleSwapGroups";
import ExtraHoursRequests from "./pages/ExtraHoursRequests";
import MyExtraHours, { ExtraHoursPaymentReturn } from "./pages/MyExtraHours";
// Member 7 - Whole-schedule swaps (Reqs 35-39)
import SwapRequests from "./pages/SwapRequests.jsx";
import AssignStandardGroup from "./pages/AssignStandardGroup";
import StudentDirectory from "./pages/StudentDirectory.jsx";
import StudentDetails from "./pages/StudentDetails.jsx";

// Student / account pages
import MySchedulingPreferences from "./pages/MySchedulingPreferences.jsx";
import StudentPreferences from "./pages/StudentPreferences.jsx";
import Landing from "./pages/Landing.jsx";
import Login from "./pages/Login.jsx";
import Profile from "./pages/Profile.jsx";
import ForgotPassword from "./pages/ForgotPassword.jsx";

// Authentication
import ProtectedRoute from "./components/ProtectedRoute.jsx";
import { AuthProvider } from "./context/AuthContext.jsx";

// Course / academic pages
import CourseOfferings from "./pages/CourseOfferings.jsx";
import PendingWork from "./pages/PendingWork.jsx";
import ProjectAllocation from "./pages/ProjectAllocation.jsx";
import CourseProjects from "./pages/CourseProjects.jsx";
import DocumentPaymentReturn from "./pages/DocumentPaymentReturn.jsx";
import DocumentRequestForm from "./pages/DocumentRequestForm.jsx";
import DocumentCatalogue from "./pages/DocumentCatalogue.jsx";
import DocumentDetail from "./pages/DocumentDetail.jsx";
import DocumentRequestDetail from "./pages/DocumentRequestDetail.jsx";
import DocumentReview from "./pages/DocumentReview.jsx";
import DocumentReviewDetail from "./pages/DocumentReviewDetail.jsx";
import DocumentVerify from "./pages/DocumentVerify.jsx";
import DocumentTypes from "./pages/DocumentTypes.jsx";
import DocumentTypeEditor from "./pages/DocumentTypeEditor.jsx";
import ProjectGroup from "./pages/ProjectGroup.jsx";
import GroupFinder from "./pages/GroupFinder.jsx";
import BuildSchedule from "./pages/BuildSchedule.jsx";
import SlotChanges from "./pages/SlotChanges.jsx";
import StaffSlotChanges from "./pages/StaffSlotChanges.jsx";
import StaffSlotChangeDetail from "./pages/StaffSlotChangeDetail.jsx";
import DuplicateOfferings from "./pages/DuplicateOfferings.jsx";
import Courses from "./pages/Courses.jsx";
import Terms from "./pages/AcademicTerms.jsx";
import Notifications from "./pages/Notifications.jsx";
import StudentPreferencesList from "./pages/StudentPreferencesList.jsx";

// Advisor pages
import AdvisorStudents from "./pages/AdvisorStudents";
import StudentAdvisingDetails from "./pages/StudentAdvisingDetails";
import DraftSchedule from "./pages/DraftSchedule";

// Member 7 - Graduation plans (Reqs 103-107, 110-114)
import GraduationPlans from "./pages/GraduationPlans.jsx";
import GraduationPlanEditor from "./pages/GraduationPlanEditor.jsx";
import GraduationPlanReview from "./pages/GraduationPlanReview.jsx";
import GraduationPlanReviewDetail from "./pages/GraduationPlanReviewDetail.jsx";
import MyGraduationPlan from "./pages/MyGraduationPlan.jsx";
// Member 7 - Exit exams (Reqs 108, 109, 115)
import ExitExamRequests from "./pages/ExitExamRequests.jsx";
// Sprint 3 - Peer tutoring
import PeerTutoring from "./pages/PeerTutoring.jsx";
import TutorApplications from "./pages/TutorApplications.jsx";
import TutoringOverview from "./pages/TutoringOverview.jsx";
import TutoringMessages from "./pages/TutoringMessages.jsx";
import AssignTutors from "./pages/AssignTutors.jsx";

// Schedule Templates - Req 28 + Req 29
import ScheduleTemplate from "./pages/ScheduleTemplate.jsx";
import ScheduleHistoryPage from "./pages/ScheduleHistoryPage.jsx";
import Sidebar, { SidebarRail } from "./components/Sidebar";
import Accommodations from "./pages/Accommodations.jsx";
import AccommodationForm from "./pages/AccommodationForm.jsx";
import AccommodationReview from "./pages/AccommodationReview.jsx";
import AccommodationDetail from "./pages/AccommodationDetail.jsx";
import ScheduleAccessCheck from "./pages/ScheduleAccessCheck.jsx";
import SchedulePlanner from "./pages/SchedulePlanner.jsx";
import CampusMapPage from "./pages/CampusMapPage.jsx";
import MandatoryRemovalRequests from "./pages/MandatoryRemovalRequests";
import AcademicImprovement from "./pages/AcademicImprovement.jsx";
import AcademicImprovementInbox from "./pages/AcademicImprovementInbox.jsx";
import AcademicImprovementAdvisorDetail from "./pages/AcademicImprovementAdvisorDetail.jsx";
import MyAcademicImprovementPlan from "./pages/MyAcademicImprovementPlan.jsx";
import MyPlanner from "./pages/MyPlanner.jsx";
import AcademicImprovementCoordinatorOverview from "./pages/AcademicImprovementCoordinatorOverview.jsx";
import AcademicImprovementCoordinatorDetail from "./pages/AcademicImprovementCoordinatorDetail.jsx";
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

  // The sidebar can be closed to a slim rail; the choice survives reloads
  const [sidebarOpen, setSidebarOpen] = useState(
    () => localStorage.getItem("sidebarOpen") !== "false"
  );

  useEffect(() => {
    localStorage.setItem("sidebarOpen", String(sidebarOpen));
  }, [sidebarOpen]);


  return (
    <FeedbackProvider>
    <AuthProvider>
      <BrowserRouter>
        <Routes>

          {/* =========================
              PUBLIC PAGES
          ========================== */}

          {/* The first page visitors see, with a Log in button (no sign-up) */}
          <Route
            path="/welcome"
            element={<Landing theme={theme} toggleTheme={toggleTheme} />}
          />
          <Route
            path="/login"
            element={<Login />}
          />

          {/* The check behind the QR code on an official document: no login */}
          <Route path="/verify" element={<DocumentVerify />} />
          <Route path="/verify/:code" element={<DocumentVerify />} />

          <Route
            path="/forgot-password"
            element={<ForgotPassword />}
          />


          {/* =========================
              PROTECTED APPLICATION
          ========================== */}

          <Route
            path="/*"
            element={
              <ProtectedRoute>
                <div
                  className={`app-layout${sidebarOpen ? "" : " sidebar-collapsed"}`}
                >

                  {sidebarOpen ? (
                    <Sidebar
                      theme={theme}
                      toggleTheme={toggleTheme}
                      onClose={() => setSidebarOpen(false)}
                    />
                  ) : (
                    <SidebarRail onOpen={() => setSidebarOpen(true)} />
                  )}

                  <CommandPalette theme={theme} toggleTheme={toggleTheme} />

                  {/* Member 7: explains why a page typed in the address bar was refused */}
                  <AccessDeniedNotice />

                  <main className="main-content">

                    <TopBar />

                    <Routes>

                      {/* =========================
                          MAIN SCHEDULE
                      ========================== */}

                      <Route
                        path="/dashboard"
                        element={<Dashboard />}
                      />

                      <Route
                        path="/"
                        element={<Schedule />}
                      />

                      <Route
                        path="/students/:studentId/schedule"
                        element={<Schedule />}
                      />


                      {/* =========================
                          COURSES
                      ========================== */}

                      <Route
                        path="/courses/:courseId"
                        element={<CourseSlotDetails />}
                      />

                      <Route
                        path="/courses"
                        element={<RegisteredCourses />}
                      />


                      {/* =========================
                          ADVISING / WALLET
                      ========================== */}

                      <Route
                        path="/advising"
                        element={<Advising />}
                      />

                      <Route
                        path="/wallet"
                        element={<Wallet />}
                      />

                      <Route
                        path="/my/financial-history"
                        element={<MyExtraHoursFinancialHistory />}
                      />

                      <Route
                        path="/profile"
                        element={<Profile />}
                      />


                      {/* =========================
                          STUDENT SWAP / GROUP
                      ========================== */}

                      <Route
                        path="/swap-groups"
                        element={<EligibleSwapGroups />}
                      />

                      {/* Member 7 - Whole-schedule swaps (Reqs 35-39) */}
                      <Route
                        path="/swap-requests"
                        element={<SwapRequests />}
                      />

                      <Route
                        path="/slot-change-requests"
                        element={<StaffSlotChanges />}
                      />

                      <Route
                        path="/slot-change-requests/:requestId"
                        element={<StaffSlotChangeDetail />}
                      />

                      <Route
                        path="/slot-changes"
                        element={<SlotChanges />}
                      />

                      <Route
                        path="/advising-schedules/:studentId"
                        element={<BuildSchedule />}
                      />

                      <Route
                        path="/pending-work"
                        element={<PendingWork />}
                      />

                      <Route
                        path="/assign-group"
                        element={<AssignStandardGroup />}
                      />

                      <Route
                        path="/project-allocation"
                        element={<ProjectAllocation />}
                      />

                      <Route
                        path="/course-projects"
                        element={<CourseProjects />}
                      />

                      <Route path="/campus-map" element={<CampusMapPage />} />
                      <Route path="/accessibility/schedule" element={<ScheduleAccessCheck />} />
                      <Route path="/accessibility/schedule/:studentId" element={<ScheduleAccessCheck />} />
                      <Route path="/accessibility/planner/:studentId" element={<SchedulePlanner />} />
                      <Route path="/academic-improvement" element={<AcademicImprovement />} />
                      <Route path="/academic-improvement/inbox" element={<AcademicImprovementInbox />} />
                      <Route path="/academic-improvement/inbox/:requestId" element={<AcademicImprovementAdvisorDetail />} />
                      <Route path="/academic-improvement/plan" element={<MyAcademicImprovementPlan />} />
                      <Route path="/academic-improvement/planner" element={<MyPlanner />} />
                      <Route path="/academic-improvement/coordinator" element={<AcademicImprovementCoordinatorOverview />} />
                      <Route path="/academic-improvement/coordinator/:requestId" element={<AcademicImprovementCoordinatorDetail />} />
                      <Route path="/accommodations" element={<Accommodations />} />
                      <Route path="/accommodations/new" element={<AccommodationForm />} />
                      <Route path="/accommodations/review" element={<AccommodationReview />} />
                      <Route path="/accommodations/:id" element={<AccommodationDetail />} />

                      <Route
                        path="/documents"
                        element={<DocumentCatalogue />}
                      />

                      <Route
                        path="/documents/requests/:id"
                        element={<DocumentRequestDetail />}
                      />

                      <Route
                        path="/documents/mine/:id"
                        element={<DocumentDetail />}
                      />

                      <Route
                        path="/documents/review"
                        element={<DocumentReview />}
                      />

                      <Route
                        path="/documents/review/:id"
                        element={<DocumentReviewDetail />}
                      />

                      <Route
                        path="/documents/payment/:id"
                        element={<DocumentPaymentReturn />}
                      />

                      <Route
                        path="/documents/:key/request"
                        element={<DocumentRequestForm />}
                      />

                      <Route
                        path="/document-types"
                        element={<DocumentTypes />}
                      />

                      <Route
                        path="/document-types/issued/:id"
                        element={<DocumentDetail />}
                      />

                      <Route
                        path="/document-types/new"
                        element={<DocumentTypeEditor />}
                      />

                      <Route
                        path="/document-types/:typeId"
                        element={<DocumentTypeEditor />}
                      />

                      <Route
                        path="/group-finder"
                        element={<GroupFinder />}
                      />

                      <Route
                        path="/course-projects/:projectId"
                        element={<ProjectGroup />}
                      />


                      {/* =========================
                          STUDENT PREFERENCES
                      ========================== */}

                      <Route
                        path="/preferences"
                        element={<MySchedulingPreferences />}
                      />

                      <Route
                        path="/students/:studentId/preferences"
                        element={<StudentPreferences />}
                      />

                      <Route
                        path="/student-preferences"
                        element={<StudentPreferencesList />}
                      />


                      {/* =========================
                          COURSE OFFERINGS
                          Member 5
                      ========================== */}

                      <Route
                        path="/offerings/copy"
                        element={<DuplicateOfferings />}
                      />

                      <Route
                        path="/offerings"
                        element={<CourseOfferings />}
                      />


                      {/* =========================
                          SCHEDULE TEMPLATES
                          Req 28 + Req 29
                      ========================== */}

                      <Route
                        path="/schedule-templates"
                        element={<ScheduleTemplate />}
                      />

                      <Route
                        path="/schedule-history"
                        element={<ScheduleHistoryPage />}
                      />


                      {/* =========================
                          COURSE CATALOGUE
                      ========================== */}

                      <Route
                        path="/course-catalogue"
                        element={<Courses />}
                      />


                      {/* =========================
                          ACADEMIC TERMS
                      ========================== */}

                      <Route
                        path="/terms"
                        element={<Terms />}
                      />


                      {/* =========================
                          NOTIFICATIONS
                      ========================== */}

                      <Route
                        path="/notifications"
                        element={<Notifications />}
                      />


                      {/* =========================
                          STUDENT DIRECTORY
                      ========================== */}

                      <Route
                        path="/students"
                        element={<StudentDirectory />}
                      />

                      <Route
                        path="/financial-records"
                        element={<ExtraHoursFinancialRecords />}
                      />

                      <Route
                        path="/financial-records/:recordId"
                        element={<ExtraHoursFinancialRecordDetails />}
                      />

                      <Route
                        path="/students/:studentId"
                        element={<StudentDetails />}
                      />


                      {/* =========================
                          ADVISOR
                      ========================== */}

                      <Route
                        path="/advisor/students"
                        element={<AdvisorStudents />}
                      />

                      <Route
                        path="/students/:studentId/advising"
                        element={
                          <StudentAdvisingDetails mode="advisor" />
                        }
                      />

                      <Route
                        path="/students/:studentId/draft"
                        element={<DraftSchedule />}
                      />

                      <Route
                        path="/coordinator/students/:studentId/academic"
                        element={
                          <StudentAdvisingDetails mode="coordinator" />
                        }
                      />


                      {/* =========================
                          CURRENT STUDENT HISTORY
                      ========================== */}

                      <Route
                        path="/my/academic-history"
                        element={
                          <StudentAdvisingDetails
                            key="my-history"
                            mode="self"
                            initialTab="history"
                          />
                        }
                      />

                      <Route
                        path="/my/transcript"
                        element={
                          <StudentAdvisingDetails
                            key="my-transcript"
                            mode="self"
                            initialTab="transcript"
                          />
                        }
                      />


                      {/* =========================
                          GRADUATION PLANS
                          Member 7 - Reqs 103-107, 110-114
                      ========================== */}

                      <Route
                        path="/graduation-plans"
                        element={<GraduationPlans />}
                      />

                      <Route
                        path="/graduation-plans/students/:studentId"
                        element={<GraduationPlanEditor />}
                      />

                      <Route
                        path="/graduation-plans/review"
                        element={<GraduationPlanReview />}
                      />

                      <Route
                        path="/graduation-plans/review/:planId"
                        element={<GraduationPlanReviewDetail />}
                      />

                      <Route
                        path="/my/graduation-plan"
                        element={<MyGraduationPlan />}
                      />

                      {/* Member 7 - Exit exams (Req 109) */}
                      <Route
                        path="/exit-exams"
                        element={<ExitExamRequests />}
                      />

                      {/* Sprint 3 - Peer tutoring */}
                      <Route path="/tutoring" element={<PeerTutoring />} />
                      <Route path="/tutoring/applications" element={<TutorApplications />} />
                      <Route path="/tutoring/overview" element={<TutoringOverview />} />
                      <Route path="/tutoring/messages" element={<TutoringMessages />} />
                      <Route path="/tutoring/assign" element={<AssignTutors />} />


                      {/* =========================
                          OTHER PAGES
                      ========================== */}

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
                      <Route path="/coordinator/mandatory-removals" element={<MandatoryRemovalRequests />} />
                      <Route path="/coordinator/mandatory-removals/:requestId" element={<MandatoryRemovalRequests />} />
                      <Route path="/extra-hours-requests" element={<ExtraHoursRequests />} />
                      <Route path="/extra-hours-requests/:requestId" element={<ExtraHoursRequests />} />
                      <Route path="/coordinator/extra-hours/:requestId" element={<ExtraHoursRequests />} />
                      <Route 
                        path="/coordinator/extra-hours" 
                        element={<ExtraHoursRequests />} 
                      />
                      <Route 
                        path="/my/extra-hours" 
                        element={<MyExtraHours />} 
                      />
                      <Route
                        path="/my/extra-hours/return/:requestId"
                        element={<ExtraHoursPaymentReturn />}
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
    </FeedbackProvider>
  );
}

export default App;