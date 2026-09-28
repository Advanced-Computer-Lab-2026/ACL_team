import mongoose from "mongoose";

const courseSchema = new mongoose.Schema(
  {
    code: { type: String, required: true, unique: true, trim: true },
    name: { type: String, required: true, trim: true },
    creditHours: { type: Number, required: true, min: 0 },
    courseType: { type: String, enum: ["core", "elective"], default: "core" },
    faculty: { type: String },
    major: { type: String, enum: ["CS", "DMET", "both"], default: "both" },
    recommendedSemester: { type: Number, min: 1, max: 10 },
    offeringSeason: [{ type: String, enum: ["Winter", "Spring", "Summer"] }],

    // Stored as course codes, e.g. ["CSEN 102", "CSEN 202"]
    prerequisites: [{ type: String }],

    lectureHours: { type: Number, default: 0 },
    tutorialHours: { type: Number, default: 0 },
    labHours: { type: Number, default: 0 },
    totalHours: { type: Number, default: 0 },
    active: { type: Boolean, default: true },
  },
  { timestamps: true }
);

const Course = mongoose.model("Course", courseSchema);

export default Course;
