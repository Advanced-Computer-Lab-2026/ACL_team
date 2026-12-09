import "dotenv/config";
import express from "express";
import mongoose from "mongoose";
import cors from "cors";
import "dotenv/config";
// Course / scheduling routes
import courseOfferingRoutes from "./routes/courseOfferingRoutes.js";
import assignStandardGroupRoutes from "./routes/assignStandardGroupRoutes.js";
import eligibleSwapGroupsRoutes from "./routes/eligibleSwapGroupsRoutes.js";
import registeredCoursesRoutes from "./routes/registeredCoursesRoutes.js";
import scheduleRoutes from "./routes/scheduleRoutes.js";
import courseSlotRoutes from "./routes/courseSlotRoutes.js";
import scheduleTemplateRoutes from "./routes/scheduleTemplateRoutes.js";
import schedulingPreferenceRoutes from "./routes/schedulingPreferenceRoutes.js";
import scheduleHistoryRoutes from "./routes/scheduleHistoryRoutes.js";
// Main branch routes
import studentDirectoryRoutes from "./routes/studentDirectoryRoutes.js";
import walletRoutes from "./routes/walletRoutes.js";
import extraHoursFinancialRecordRoutes from "./routes/extraHoursFinancialRecordRoutes.js";
import myExtraHoursFinancialHistoryRoutes from "./routes/myExtraHoursFinancialHistoryRoutes.js";
import academicTermRoutes from "./routes/academicTermRoutes.js";
import notificationRoutes from "./routes/notificationRoutes.js";
import dashboardRoutes from "./routes/dashboardRoutes.js";
import pendingWorkRoutes from "./routes/pendingWorkRoutes.js";
import slotChangeRequestRoutes from "./routes/slotChangeRequestRoutes.js";
import projectAllocationRoutes from "./routes/projectAllocationRoutes.js";
import courseProjectRoutes from "./routes/courseProjectRoutes.js";
import documentRoutes from "./routes/documentRoutes.js";
import swapRequestRoutes from "./routes/swapRequestRoutes.js";
import advisingScheduleRoutes from "./routes/advisingScheduleRoutes.js";
import advisingRoutes from "./routes/advisingRoutes.js";
import draftScheduleRoutes from "./routes/draftScheduleRoutes.js";
import courseRoutes from "./routes/courseRoutes.js";
import currentTermRoutes from "./routes/currentTermRoutes.js";
// Member 7 - Graduation plans (Reqs 103-107, 110-114)
import graduationPlanRoutes from "./routes/graduationPlanRoutes.js";
// Member 7 - Exit exams (Reqs 108, 109, 115)
import exitExamRoutes from "./routes/exitExamRoutes.js";
// Sprint 3 - Peer tutoring
import peerTutoringRoutes from "./routes/peerTutoringRoutes.js";
import academicImprovementRoutes from "./routes/academicImprovementRoutes.js";

import calendarRoutes from "./routes/calendarRoutes.js";
// Login
import authRoutes from "./routes/authRoutes.js";
import { issuePendingApproved, sweepExpiry } from "./services/documentIssueService.js";
import accommodationRoutes from "./routes/accommodationRoutes.js";
import accessibilityRoutes from "./routes/accessibilityRoutes.js";
import campusRoutes from "./routes/campusRoutes.js";
import verifyPage from "./routes/verifyPage.js";
import verifyRoutes from "./routes/verifyRoutes.js";
import paymobCallbackRoutes from "./routes/paymobCallbackRoutes.js";
import authenticate from "./middleware/authenticate.js";
import { sendProbationWarningsForNewTerm } from "./services/probationService.js";
import { closeTutoringSessions, sendTutoringReminders } from "./services/peerTutoringService.js";
import { syncProjectStatuses } from "./services/courseProjectService.js";
import dns from "node:dns";
const app = express();
dns.setServers(["8.8.8.8", "8.8.4.4"]);

app.use(cors());
app.use(express.json());

// =========================
// Auth
// =========================
// Login does not need a logged-in user, so it is mounted before authenticate
app.use("/api/auth", authRoutes);

// Paymob's server calls this without a student session. The handler verifies HMAC.
app.use("/api/payments/paymob", paymobCallbackRoutes);

// Sets req.user from the login token for every route below
app.use(authenticate);

// =========================
// Course Offerings
// =========================
app.use("/api/course-offerings", courseOfferingRoutes);
// =========================
// Current Term
// =========================
app.use("/api/current-term", currentTermRoutes);
// =========================
// Schedules
// =========================
app.use("/api/schedules", scheduleRoutes);
app.use("/api/schedules", assignStandardGroupRoutes);
app.use("/api/scheduling-preferences", schedulingPreferenceRoutes);
// =========================
// Registered Courses
// =========================
app.use("/api/me/registered-courses", registeredCoursesRoutes);

// =========================
// Eligible Swap Groups
// =========================
app.use("/api/me/eligible-swap-groups", eligibleSwapGroupsRoutes);

// =========================
// Course Slots
// =========================
app.use("/api/registered-courses", courseSlotRoutes);

// =========================
// Schedule Templates
// =========================
app.use("/api/schedule-templates", scheduleTemplateRoutes);

// =========================
// Student Management
// =========================
app.use("/api/student-management", studentDirectoryRoutes);

// =========================
// Advising
// =========================
app.use("/api/advising", advisingRoutes);

// =========================
// Advising Drafts (building an advising student's schedule)
// =========================
app.use("/api/drafts", draftScheduleRoutes);

// =========================
// Academic Terms
// =========================
app.use("/api/terms", academicTermRoutes);

// =========================
// Notifications
// =========================
app.use("/api/notifications", notificationRoutes);

// Dashboards: one summary per role
app.use("/api/dashboard", dashboardRoutes);
app.use("/api/pending-work", pendingWorkRoutes);
app.use("/api/schedule-history", scheduleHistoryRoutes);
app.use("/api/slot-change-requests", slotChangeRequestRoutes);
app.use("/api/project-allocation", projectAllocationRoutes);
app.use("/api/course-projects", courseProjectRoutes);
app.use("/api/documents", documentRoutes);
app.use("/api/verify", verifyRoutes);
app.use("/api/campus", campusRoutes);
app.use("/api/accessibility", accessibilityRoutes);
app.use("/api/accommodations", accommodationRoutes);
app.use("/verify", verifyPage);
app.use("/api/advising-schedules", advisingScheduleRoutes);

// =========================
// Whole-schedule swaps (Member 7 - Reqs 35-39)
// =========================
app.use("/api/swap-requests", swapRequestRoutes);

// =========================
// Courses
// =========================
app.use("/api/courses", courseRoutes);

// =========================
// Wallet
// =========================
app.use("/api/me/wallet", walletRoutes);
app.use("/api/calendar", calendarRoutes);

// =========================
// Peer tutoring (Sprint 3)
// =========================
app.use("/api/tutoring", peerTutoringRoutes);
app.use("/api/academic-improvement", academicImprovementRoutes);
// =========================
// Extra-hours financial records (Req 98 list, Req 99 search)
// =========================
app.use("/api/extra-hours/financial-records", extraHoursFinancialRecordRoutes);

// =========================
// My extra-hours history (Req 97)
// =========================
app.use(
  "/api/me/extra-hours/financial-records",
  myExtraHoursFinancialHistoryRoutes
);

// =========================
// Graduation plans (Member 7 - Reqs 103-107, 110-114)
// =========================
app.use("/api/graduation-plans", graduationPlanRoutes);

// =========================
// Exit exams (Member 7 - Reqs 108, 109, 115)
// =========================
app.use("/api/exit-exams", exitExamRoutes);
// =========================
// Basic routes
// =========================
app.get("/", (req, res) => {
  res.json({
    message: "University Schedule Management System API is running",
  });
});

app.get("/api/health", (req, res) => {
  res.json({
    status: "ok",
  });
});

// =========================
// Start Server
// =========================

const PORT = process.env.PORT || 5000;

async function startServer() {
  try {
    console.log("Starting server...");
    if (!process.env.MONGO_URI) {
      throw new Error("MONGO_URI is missing");
    }

    if (!process.env.JWT_SECRET) {
      throw new Error(
        "JWT_SECRET is missing from backend/.env (see .env.example)"
      );
    }
    console.log("Connecting to MongoDB...");
    await mongoose.connect(process.env.MONGO_URI);

    console.log("MongoDB connected");
    console.log("Database:", mongoose.connection.name);

    // Advising-deadline reminders (Req 121) are shown on the dashboard, not sent as notifications

    // A lecture group can have one template per tutorial number, so the old unique
    // index on (term, major, semester, groupNumber) has to go. The new index, which
    // also includes tutorialNumber, is created from the model.
    try {
      await mongoose.connection
        .collection("scheduletemplates")
        .dropIndex("term_1_major_1_semester_1_groupNumber_1");
      console.log("Dropped outdated scheduletemplates index term_1_major_1_semester_1_groupNumber_1");
    } catch (error) {
      if (error?.codeName !== "IndexNotFound" && error?.codeName !== "NamespaceNotFound") {
        console.warn("Could not check the scheduletemplates index:", error.message);
      }
    }

    // Older databases still have a unique index on (offering, type, groupNumber).
    // A group can meet more than once a week (2 hours = 1 slot), so only the
    // index that also includes day and startTime may stay.
    try {
      await mongoose.connection
        .collection("slots")
        .dropIndex("offering_1_type_1_groupNumber_1");
      console.log("Dropped outdated slots index offering_1_type_1_groupNumber_1");
    } catch (error) {
      // Index (or collection) not there: nothing to do
      if (error?.codeName !== "IndexNotFound" && error?.codeName !== "NamespaceNotFound") {
        console.warn("Could not check the slots index:", error.message);
      }
    }


    // Probation warning email (Req 118): when a new term starts, warn advising
    // students on probation for 2 consecutive terms.
    const runProbationJob = () =>
      sendProbationWarningsForNewTerm().catch((error) =>
        console.error("Probation standings job failed:", error.message)
      );
    runProbationJob();
    setInterval(runProbationJob, 60 * 60 * 1000);

    // Peer tutoring: remind both sides of an accepted session in the next 24 hours,
    // close unanswered requests, and ask both sides to confirm sessions that ended
    const runTutoringReminders = () =>
      sendTutoringReminders()
        .then(() => closeTutoringSessions())
        .catch((error) => console.error("Tutoring sessions job failed:", error.message));
    runTutoringReminders();
    setInterval(runTutoringReminders, 15 * 60 * 1000);

    // Team formation opens and closes by itself on its dates (feature 3)
    const closeProjects = () => syncProjectStatuses().catch((error) => console.error("Updating course projects failed:", error.message));
    closeProjects();
    setInterval(closeProjects, 60 * 1000);

    // Official documents: warn before one expires, and finish issuing any that were approved but not made yet
    const documentsSweep = () =>
      sweepExpiry()
        .then(() => issuePendingApproved())
        .catch((error) => console.error("Documents sweep failed:", error.message));
    documentsSweep();
    setInterval(documentsSweep, 60 * 60 * 1000);

    app.listen(PORT, () => {
      console.log(`Server running on http://localhost:${PORT}`);
    });
  } catch (error) {
    console.error("Server failed to start:", error);
    process.exit(1);
  }
}


startServer();