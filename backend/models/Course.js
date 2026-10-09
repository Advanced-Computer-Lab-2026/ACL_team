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
    possibleInstructors: [{ type: String, trim: true }],
    prerequisites: [{ type: String }],
    // Weekly hours per component from the curriculum sheet (2 hours = one
    // session). Used to know which components a course has, e.g. whether it
    // needs a tutorial or lab slot (Req 33). 0 means the course has none.
    lectureHours: { type: Number, default: 0, min: 0 },
    tutorialHours: { type: Number, default: 0, min: 0 },
    labHours: { type: Number, default: 0, min: 0 },
    totalHours: { type: Number, default: 0, min: 0 },
    active: { type: Boolean, default: true },
  },
  { timestamps: true }
);

const Course = mongoose.model("Course", courseSchema);
export default Course;