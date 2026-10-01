import mongoose from "mongoose";

const courseSchema = new mongoose.Schema(
  {
    code: { type: String, required: true, unique: true, trim: true },
    name: { type: String, required: true, trim: true },
    // Equal to the course's total weekly hours (lecture + tutorial + lab)
    creditHours: { type: Number, required: true, min: 0 },
    courseType: {
      type: String,
      enum: ["core", "elective", "huma"],
      default: "core",
    },
    faculty: { type: String },
    // "both" when the course is in the CS and the DMET curriculum
    major: { type: String, enum: ["CS", "DMET", "both"], default: "both" },
    // Earliest semester the course is taken in, for display and filtering
    recommendedSemester: { type: Number, min: 1, max: 10 },
    // Where the course sits in each major's curriculum. Usually the same
    // semester for both majors, but not always (DMET 502 is semester 5 for
    // DMET and semester 7 for CS).
    curriculum: [
      {
        _id: false,
        major: { type: String, enum: ["CS", "DMET"], required: true },
        semester: { type: Number, min: 1, max: 10, required: true },
      },
    ],
    offeringSeason: [{ type: String, enum: ["Winter", "Spring", "Summer"] }],

    // Stored as course codes, e.g. ["CSEN 102", "CSEN 202"]
    prerequisites: [{ type: String }],
/* ? */
    lectureHours: { type: Number, default: 0 },
    tutorialHours: { type: Number, default: 0 },
    labHours: { type: Number, default: 0 },
    totalHours: { type: Number, default: 0 },
    active: { type: Boolean, default: true },
/* ? */    
  },
  { timestamps: true }
);

const Course = mongoose.model("Course", courseSchema);

export default Course;
