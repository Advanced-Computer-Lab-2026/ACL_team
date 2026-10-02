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
import studentDirectoryRoutes from "./routes/studentDirectoryRoutes.js";
import walletRoutes from "./routes/walletRoutes.js";
import academicTermRoutes from "./routes/academicTermRoutes.js";
import notificationRoutes from "./routes/notificationRoutes.js";
import advisingRoutes from "./routes/advisingRoutes.js";
import courseRoutes from "./routes/courseRoutes.js";
import 'dotenv/config';
const app = express();

app.use(cors());
app.use(express.json());
app.use("/api/advising", advisingRoutes);
app.use("/api/student-management", studentDirectoryRoutes);
app.use("/api/course-offerings", courseOfferingRoutes);
app.use("/api/schedules", scheduleRoutes);
app.use("/api/schedules", assignStandardGroupRoutes);
app.use("/api/me/registered-courses", registeredCoursesRoutes);
app.use("/api/me/eligible-swap-groups", eligibleSwapGroupsRoutes);
app.use("/api/me/wallet", walletRoutes);
app.use("/api/me/notifications", notificationRoutes);
app.use("/api/registered-courses", courseSlotRoutes);
app.use("/api/academic-term", academicTermRoutes);
app.use("/api/courses", courseRoutes);
app.get("/", (req, res) => {
  res.json({
    message: "University Schedule Management System API is running"
  });
});

app.get("/api/health", (req, res) => {
  res.json({
    status: "ok"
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

    app.listen(PORT, () => {
      console.log(`Server running on http://localhost:${PORT}`);
    });
  } catch (error) {
    console.error("Server failed to start:", error);
    process.exit(1);
  }
}

startServer();