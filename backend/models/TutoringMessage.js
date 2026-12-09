import mongoose from "mongoose";

// Sprint 3 - Peer tutoring
// A message between the tutor and the learner of one session. The thread opens
// when the tutor accepts the session and stays open for a few days after it.
const tutoringMessageSchema = new mongoose.Schema(
  {
    session: { type: mongoose.Schema.Types.ObjectId, ref: "TutoringSession", required: true },
    sender: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true },
    body: { type: String, required: true, trim: true, maxlength: 1000 },
    // When the other student opened the thread after this message was sent
    readAt: { type: Date },
  },
  { timestamps: true }
);

tutoringMessageSchema.index({ session: 1, createdAt: 1 });

const TutoringMessage = mongoose.model("TutoringMessage", tutoringMessageSchema);

export default TutoringMessage;
