import mongoose from "mongoose";

const courseSchema = new mongoose.Schema(
  {
    code: { type: String, required: true, unique: true, trim: true },
    name: { type: String, required: true, trim: true },
    creditHours: { type: Number, required: true, min: 0 },
    courseType: { type: String, enum: ["core", "elective", "huma"], default: "core" },
    faculty: { type: String },
    major: { type: String, enum: ["CS", "DMET", "both"], default: "both" },
    recommendedSemester: { type: Number, min: 1, max: 10 },
    curriculum: [
      {
        _id: false,
        major: { type: String, enum: ["CS", "DMET"], required: true },
        semester: { type: Number, min: 1, max: 10, required: true },
      },
    ],
    offeringSeason: [{ type: String, enum: ["Winter", "Spring", "Summer"] }],
    prerequisites: [{ type: String }],
    active: { type: Boolean, default: true },
  },
  { timestamps: true }
);

const Course = mongoose.model("Course", courseSchema);
export default Course;