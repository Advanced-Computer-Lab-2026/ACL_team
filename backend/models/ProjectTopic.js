import mongoose from "mongoose";

export const TOPIC_STATUSES = ["Closed", "Open"];
export const GRADES = ["A+", "A", "A-", "B+", "B", "B-", "C+", "C", "C-", "D+", "D"];
export const DIFFICULTIES = ["Introductory", "Intermediate", "Advanced"];

/*
| A bachelor-project topic in the catalogue, owned by one supervisor. The topics are stored data: the
| Coordinator does not write descriptions, they open or close a topic for a round, set its capacity and its
| eligibility rule. A topic that is Open belongs to the round it was opened for.
*/
const projectTopicSchema = new mongoose.Schema(
  {
    title: { type: String, required: true, trim: true, maxlength: 140, unique: true },
    description: { type: String, required: true, trim: true, maxlength: 1200 },
    supervisor: { type: mongoose.Schema.Types.ObjectId, ref: "Supervisor", required: true },
    // The first tag is the topic's main area
    tags: { type: [String], default: [] },
    difficulty: { type: String, enum: DIFFICULTIES, default: "Intermediate" },
    capacity: { type: Number, required: true, min: 1, max: 10, default: 2 },

    // Eligibility rule shown to students exactly as saved
    requiredCourses: {
      type: [{ _id: false, courseCode: { type: String, required: true }, minGrade: { type: String, enum: GRADES, default: "D" } }],
      default: [],
    },
    minGpa: { type: Number, min: 0, max: 4, default: 0 },
    programs: { type: [String], default: ["CS", "DMET"] },

    status: { type: String, enum: TOPIC_STATUSES, default: "Closed", required: true },
    round: { type: mongoose.Schema.Types.ObjectId, ref: "AllocationRound" },
  },
  { timestamps: true }
);

projectTopicSchema.index({ supervisor: 1, status: 1 });
projectTopicSchema.index({ round: 1, status: 1 });

export default mongoose.model("ProjectTopic", projectTopicSchema);
