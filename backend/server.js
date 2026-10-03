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
const app = express();

app.use(cors());
app.use(express.json());


app.use("/api/course-offerings", courseOfferingRoutes);

app.use("/api/schedules", scheduleRoutes);
app.use("/api/schedules", assignStandardGroupRoutes);
app.use("/api/me/registered-courses", registeredCoursesRoutes);
app.use("/api/me/eligible-swap-groups", eligibleSwapGroupsRoutes);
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
