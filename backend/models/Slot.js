import mongoose from "mongoose";

// One lecture, tutorial or lab group of a course offering
const slotSchema = new mongoose.Schema(
  {
    offering: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "CourseOffering",
      required: true,
    },
    // Copied from the offering so timetable-clash and capacity checks
    // can query slots directly without loading every offering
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
    type: {
      type: String,
      required: true,
      enum: ["Lecture", "Tutorial", "Lab"],
    },
    groupNumber: { type: Number, required: true, min: 1 },
    // The GUC week runs Saturday to Thursday
    day: {
      type: String,
      required: true,
      enum: [
        "Saturday",
        "Sunday",
        "Monday",
        "Tuesday",
        "Wednesday",
        "Thursday",
      ],
    },
    // 24-hour "HH:MM", e.g. "08:15"
    startTime: { type: String, required: true, match: /^([01]\d|2[0-3]):[0-5]\d$/ },
    endTime: { type: String, required: true, match: /^([01]\d|2[0-3]):[0-5]\d$/ },
    room: { type: String, required: true, trim: true },
    maxCapacity: { type: Number, required: true, min: 1 },
    assignedCount: { type: Number, default: 0, min: 0 },
  },
  {
    timestamps: true,
    toJSON: { virtuals: true },
    toObject: { virtuals: true },
  }
);

// Calculated, never stored, so it cannot drift out of sync
slotSchema.virtual("remainingCapacity").get(function () {
  return this.maxCapacity - this.assignedCount;
});

// e.g. only one "Tutorial 3" per offering
slotSchema.index({ offering: 1, type: 1, groupNumber: 1 }, { unique: true });
// Room and timetable clash checks within a term
slotSchema.index({ term: 1, day: 1, room: 1 });

const Slot = mongoose.model("Slot", slotSchema);

export default Slot;
