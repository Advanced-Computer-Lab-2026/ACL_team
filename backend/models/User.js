import mongoose from "mongoose";

const userSchema = new mongoose.Schema(
  {
    fullName: { type: String, required: true, trim: true },
    email: {
      type: String,
      required: true,
      unique: true,
      lowercase: true,
      trim: true,
    },
    password: { type: String, required: true },
    role: {
      type: String,
      required: true,
      enum: ["student", "advisor", "coordinator", "administrator"],
    },
    active: { type: Boolean, default: true },

    // Student-only fields
    studentType: { type: String, enum: ["normal", "advising"] },
    studentId: { type: String, unique: true, sparse: true },
    faculty: { type: String },
    major: { type: String, enum: ["CS", "DMET"] },
    currentSemester: { type: Number, min: 1, max: 10 },
    // Display label from the Evaluation DB sheet, e.g. "3rd semester"
    studyGroup: { type: String },
    // GUC scale: 0.7 is the best grade, 5.0 is a fail; 3.70 or above means probation
    gpa: { type: Number, min: 0.7, max: 5 },
    academicStanding: {
      type: String,
      enum: ["Good Academic Standing", "Probation"],
    },
    enrollmentStatus: { type: String, enum: ["active", "inactive"] },

    // Advising-student-only fields
    advisingReason: {
      type: String,
      enum: [
        "probation",
        "failedCourses",
        "unattendedCourses",
        "undeclaredMajor",
        "transfer",
      ],
    },
    assignedAdvisor: { type: mongoose.Schema.Types.ObjectId, ref: "User" },
  },
  { timestamps: true }
);

const User = mongoose.model("User", userSchema);

export default User;
