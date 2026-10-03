import "dotenv/config";
import express from "express";
import mongoose from "mongoose";
import cors from "cors";

import courseOfferingRoutes from "./routes/courseOfferingRoutes.js";
import assignStandardGroupRoutes from "./routes/assignStandardGroupRoutes.js";
import eligibleSwapGroupsRoutes from "./routes/eligibleSwapGroupsRoutes.js";
import registeredCoursesRoutes from "./routes/registeredCoursesRoutes.js";
import scheduleRoutes from "./routes/scheduleRoutes.js";
import courseSlotRoutes from "./routes/courseSlotRoutes.js";
import scheduleTemplateRoutes from "./routes/scheduleTemplateRoutes.js";

import studentDirectoryRoutes from "./routes/studentDirectoryRoutes.js";
import walletRoutes from "./routes/walletRoutes.js";
import academicTermRoutes from "./routes/academicTermRoutes.js";
import notificationRoutes from "./routes/notificationRoutes.js";
import advisingRoutes from "./routes/advisingRoutes.js";
import courseRoutes from "./routes/courseRoutes.js";

const app = express();

app.use(cors());
app.use(express.json());

// Course offerings
app.use("/api/course-offerings", courseOfferingRoutes);

// Student schedules
app.use("/api/schedules", scheduleRoutes);
app.use("/api/schedules", assignStandardGroupRoutes);

// Registered courses
app.use("/api/me/registered-courses", registeredCoursesRoutes);

// Eligible swap groups
app.use("/api/me/eligible-swap-groups", eligibleSwapGroupsRoutes);

// Course slots
app.use("/api/registered-courses", courseSlotRoutes);

// Standard schedule templates
app.use("/api/schedule-templates", scheduleTemplateRoutes);

// Student management
app.use("/api/student-management", studentDirectoryRoutes);

// Advising
app.use("/api/advising", advisingRoutes);

// Academic terms
app.use("/api/academic-terms", academicTermRoutes);

// Notifications
app.use("/api/notifications", notificationRoutes);

// Courses
app.use("/api/courses", courseRoutes);

// Wallet
app.use("/api/wallet", walletRoutes);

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

const PORT = process.env.PORT || 5000;

async function startServer() {
  try {
    if (!process.env.MONGO_URI) {
      throw new Error("MONGO_URI is missing");
    }

    await mongoose.connect(process.env.MONGO_URI);

    console.log("MongoDB connected");
    console.log("Database:", mongoose.connection.name);

    const testOfferings = await mongoose.connection.db
      .collection("courseofferings")
      .find({})
      .toArray();

    console.log("Course offerings found:", testOfferings.length);
    console.log("Course offerings:", testOfferings);

    app.listen(PORT, () => {
      console.log(`Server running on http://localhost:${PORT}`);
    });
  } catch (error) {
    console.error("Server failed to start:", error);
    process.exit(1);
  }
}

startServer();