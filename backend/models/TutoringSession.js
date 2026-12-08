import mongoose from "mongoose";

export const TUTORING_SESSION_STATUSES = ["Requested", "Accepted", "Declined", "Cancelled", "Completed", "No-show"];

// Sprint 3 - Peer tutoring
// One booked session between a learner and an approved tutor, held in one of the
// five GUC periods on a given day. It counts towards the tutor's hours only when
// both sides confirm it took place.
const tutoringSessionSchema = new mongoose.Schema(
  {
    tutor: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true },
    learner: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true },
    course: { type: mongoose.Schema.Types.ObjectId, ref: "Course", required: true },
    courseCode: { type: String, required: true },
    topic: { type: String, trim: true, maxlength: 300, default: "" },

    // Cairo calendar date "YYYY-MM-DD", the GUC period (1-5) and its start/end as dates
    date: { type: String, required: true },
    period: { type: Number, min: 1, max: 5, required: true },
    startsAt: { type: Date, required: true },
    endsAt: { type: Date, required: true },

    status: { type: String, enum: TUTORING_SESSION_STATUSES, default: "Requested", required: true },
    responseNote: { type: String, trim: true, maxlength: 300 },
    respondedAt: { type: Date },
    cancelledBy: { type: mongoose.Schema.Types.ObjectId, ref: "User" },

    // After the session each side says whether it took place
    tutorConfirmation: { type: String, enum: ["held", "absent"] },
    learnerConfirmation: { type: String, enum: ["held", "absent"] },
    // Who did not come, when a session ended as a no-show
    noShowBy: { type: mongoose.Schema.Types.ObjectId, ref: "User" },
    completedAt: { type: Date },

    // The learner's rating of a completed session
    rating: { type: Number, min: 1, max: 5 },
    ratingComment: { type: String, trim: true, maxlength: 500 },
    ratedAt: { type: Date },

    reminderSentAt: { type: Date },
    // When both sides were asked to confirm the session after it ended
    confirmRequestSentAt: { type: Date },
  },
  { timestamps: true }
);

tutoringSessionSchema.index({ tutor: 1, startsAt: 1 });
tutoringSessionSchema.index({ learner: 1, startsAt: 1 });
tutoringSessionSchema.index({ status: 1, startsAt: 1 });

const TutoringSession = mongoose.model("TutoringSession", tutoringSessionSchema);

export default TutoringSession;
