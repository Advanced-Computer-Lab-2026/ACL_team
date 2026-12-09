import mongoose from "mongoose";

// The student's own planner: goals and targets written as a private draft, before or alongside an advisor's plan
const studentPlannerSchema = new mongoose.Schema(
  {
    student: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true, unique: true },
    entries: {
      type: [
        new mongoose.Schema(
          {
            goal: { type: String, required: true, trim: true, maxlength: 200 },
            target: { type: String, default: "", trim: true, maxlength: 60 },
            done: { type: Boolean, default: false },
          },
          { _id: false }
        ),
      ],
      default: [],
    },
  },
  { timestamps: true }
);

export default mongoose.model("StudentPlanner", studentPlannerSchema);
