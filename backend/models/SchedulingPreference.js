import mongoose from "mongoose";

const DAYS = [
  "Saturday",
  "Sunday",
  "Monday",
  "Tuesday",
  "Wednesday",
  "Thursday",
];

const timeRange = {
  _id: false,
  // 24-hour "HH:MM"
  start: { type: String, required: true, match: /^([01]\d|2[0-3]):[0-5]\d$/ },
  end: { type: String, required: true, match: /^([01]\d|2[0-3]):[0-5]\d$/ },
};

// An advising student's scheduling preferences for one term. They are
// wishes, not guarantees: academic and scheduling rules always win.
const schedulingPreferenceSchema = new mongoose.Schema(
  {
    student: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      required: true,
    },
    term: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "AcademicTerm",
      required: true,
    },
    preferredDays: [{ type: String, enum: DAYS }],
    avoidedDays: [{ type: String, enum: DAYS }],
    desiredDaysOff: [{ type: String, enum: DAYS }],
    preferredTimeRanges: [timeRange],
    avoidedTimeRanges: [timeRange],
    // Group numbers, matching Slot.groupNumber
    preferredGroups: [{ type: Number, min: 1 }],
    // The student's ranking of the preference types, most important first
    priorityOrder: [
      {
        type: String,
        enum: [
          "preferredDays",
          "avoidedDays",
          "desiredDaysOff",
          "preferredTimeRanges",
          "avoidedTimeRanges",
          "preferredGroups",
        ],
      },
    ],
    note: { type: String, trim: true, maxlength: 1000 },
  },
  { timestamps: true }
);

// Resubmitting updates the same document; updatedAt is the "last update time"
schedulingPreferenceSchema.index({ student: 1, term: 1 }, { unique: true });

const SchedulingPreference = mongoose.model(
  "SchedulingPreference",
  schedulingPreferenceSchema
);

export default SchedulingPreference;
