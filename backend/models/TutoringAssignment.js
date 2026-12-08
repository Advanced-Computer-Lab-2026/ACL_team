import mongoose from "mongoose";

// Sprint 3 - Peer tutoring
// An Advisor asks one of their students to attend a number of tutoring sessions in
// a course. Progress is counted from the student's completed sessions in that course
// since the assignment was made.
const tutoringAssignmentSchema = new mongoose.Schema(
  {
    student: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true },
    advisor: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true },
    course: { type: mongoose.Schema.Types.ObjectId, ref: "Course", required: true },
    courseCode: { type: String, required: true },
    targetSessions: { type: Number, min: 1, max: 10, required: true },
    note: { type: String, trim: true, maxlength: 500, default: "" },
    dueDate: { type: Date },
    active: { type: Boolean, default: true },
    // Set once the student reaches the target (the Advisor is told then)
    completedAt: { type: Date },
    // Set when the Advisor closes the assignment before it is done
    closedAt: { type: Date },
    closedBy: { type: mongoose.Schema.Types.ObjectId, ref: "User" },
    closeNote: { type: String, trim: true, maxlength: 300 },
    // Set when the Advisor was told the due date passed before the target was met
    overdueNotifiedAt: { type: Date },
  },
  { timestamps: true }
);

// One open assignment per student and course
tutoringAssignmentSchema.index(
  { student: 1, courseCode: 1 },
  { unique: true, partialFilterExpression: { active: true } }
);

const TutoringAssignment = mongoose.model("TutoringAssignment", tutoringAssignmentSchema);

export default TutoringAssignment;
