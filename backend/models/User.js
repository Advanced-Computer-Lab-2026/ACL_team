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

    // Password reset: the one-time password is stored hashed, like the password
    passwordResetOtp: { type: String },
    passwordResetOtpExpires: { type: Date },
    // Wrong codes entered for the current one-time password
    passwordResetAttempts: { type: Number, default: 0 },

    // Advisor-only: whether the Coordinator has added them to the advising
    // system. Removing sets this to false instead of deleting the account.
    inAdvisingSystem: { type: Boolean, default: false },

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
    academicStanding: {
      type: String,
      enum: ["Good Academic Standing", "Probation"],
    },
    calendar: {
  provider: { type: String, enum: ["google"] },
  refreshToken: { type: String, select: false },
  connectedAt: Date,
  eventIds: [String],
},
        // How many semesters in a row the student has ended on probation
    consecutiveProbationSemesters: { type: Number, default: 0, min: 0 },
    // Set when the two-semester warning email was sent
    probationWarningSentAt: { type: Date },
    assignedAdvisor: { type: mongoose.Schema.Types.ObjectId, ref: "User" },
    // Every assignment and reassignment is kept; the current one has no unassignedAt
    advisorHistory: [
      {
        _id: false,
        advisor: { type: mongoose.Schema.Types.ObjectId, ref: "User" },
        assignedBy: { type: mongoose.Schema.Types.ObjectId, ref: "User" },
        assignedAt: { type: Date, default: Date.now },
        unassignedAt: { type: Date },
      },
    ],

    // Student-only: wallet used for extra-hours payments and refunds
    walletBalance: { type: Number, default: 0, min: 0 },
  },
  { timestamps: true }
);


const User = mongoose.model("User", userSchema);

export default User;
