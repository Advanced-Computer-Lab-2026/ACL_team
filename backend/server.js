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
import authRoutes from "./routes/authRoutes.js";
import authenticate from "./middleware/authenticate.js";
const app = express();

app.use(cors());
app.use(express.json());

// Login does not need a logged-in user, so it is mounted before authenticate
app.use("/api/auth", authRoutes);

// Sets req.user from the login token for every route below
app.use(authenticate);

app.use("/api/student-management", studentDirectoryRoutes);


app.use("/api/course-offerings", courseOfferingRoutes);

app.use("/api/schedules", scheduleRoutes);
app.use("/api/schedules", assignStandardGroupRoutes);
app.use("/api/me/registered-courses", registeredCoursesRoutes);
app.use("/api/me/eligible-swap-groups", eligibleSwapGroupsRoutes);
app.use("/api/me/wallet", walletRoutes);
app.use("/api/registered-courses", courseSlotRoutes);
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


// Feature routes go here, e.g.:
// import courseRoutes from "./routes/courseRoutes.js";
// app.use("/api/courses", courseRoutes);

const PORT = process.env.PORT || 5000;

async function startServer() {
  try {
    if (!process.env.MONGO_URI) {
      throw new Error("MONGO_URI is missing");
    }

    if (!process.env.JWT_SECRET) {
      throw new Error(
        "JWT_SECRET is missing from backend/.env (see .env.example)"
      );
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
