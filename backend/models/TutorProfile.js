import mongoose from "mongoose";

export const TUTOR_COURSE_STATUSES = ["Pending", "Approved", "Rejected"];

// Sprint 3 - Peer tutoring
// A student's application to tutor other students. One profile per student; each
// course in it is approved or rejected on its own by the Coordinator, who also sets
// how many hours a week the tutor may give.
const tutorCourseSchema = new mongoose.Schema(
  {
    course: { type: mongoose.Schema.Types.ObjectId, ref: "Course", required: true },
    courseCode: { type: String, required: true },
    // The tutor's best grade in the course when they applied, as shown to the Coordinator
    grade: { type: String, required: true },
    status: { type: String, enum: TUTOR_COURSE_STATUSES, default: "Pending", required: true },
    appliedAt: { type: Date, default: Date.now },
    decidedAt: { type: Date },
    decidedBy: { type: mongoose.Schema.Types.ObjectId, ref: "User" },
    note: { type: String, trim: true, maxlength: 500 },
  },
  { _id: false }
);

const tutorProfileSchema = new mongoose.Schema(
  {
    student: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true, unique: true },
    intro: { type: String, trim: true, maxlength: 600, default: "" },
    // Hours a week the student offered, and the limit the Coordinator set
    requestedHours: { type: Number, min: 1, max: 6, required: true },
    maxHours: { type: Number, min: 1, max: 6 },
    courses: { type: [tutorCourseSchema], default: [] },
    // Set once the Coordinator has been told about a low average rating
    lowRatingFlaggedAt: { type: Date },
    // The Coordinator's latest message after following up on low ratings, shown to the tutor
    followUp: {
      note: { type: String, trim: true, maxlength: 500 },
      sentAt: { type: Date },
    },
  },
  { timestamps: true }
);

tutorProfileSchema.index({ "courses.courseCode": 1, "courses.status": 1 });

const TutorProfile = mongoose.model("TutorProfile", tutorProfileSchema);

export default TutorProfile;
