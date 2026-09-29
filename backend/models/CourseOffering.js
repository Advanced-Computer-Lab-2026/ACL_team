import mongoose from "mongoose";

// A catalogue course delivered in one academic term. Its lecture, tutorial
// and lab groups are stored in the Slot collection.
const courseOfferingSchema = new mongoose.Schema(
  {
    course: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Course",
      required: true,
    },
    term: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "AcademicTerm",
      required: true,
    },
    // Instructors are not system users, so they are stored by name
    instructors: [{ type: String, trim: true }],
    // Which major/semester groups may take this offering
    eligibleGroups: [
      {
        _id: false,
        major: { type: String, enum: ["CS", "DMET"], required: true },
        semester: { type: Number, min: 1, max: 10, required: true },
      },
    ],
    // Only published offerings can be used for scheduling
    published: { type: Boolean, default: false },
  },
  { timestamps: true }
);

// A course is offered at most once per term
courseOfferingSchema.index({ course: 1, term: 1 }, { unique: true });

const CourseOffering = mongoose.model("CourseOffering", courseOfferingSchema);

export default CourseOffering;
