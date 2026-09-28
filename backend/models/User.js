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
      enum: ["advisingStudent", "advisor", "coordinator", "administrator"],
    },
    active: { type: Boolean, default: true },

    // Student-only fields
    studentType: { type: String },
    studentId: { type: String, unique: true, sparse: true },
    faculty: { type: String },
    major: { type: String, enum: ["CS", "DMET"] },
    gpa: { type: Number, min: 0, max: 5 },
    academicStanding: { type: String },
    studyGroup: { type: String },
    enrollmentStatus: { type: String, enum: ["active", "inactive"] },
  },
  { timestamps: true }
);

const User = mongoose.model("User", userSchema);

export default User;
