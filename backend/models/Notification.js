import mongoose from "mongoose";

// An in-app notification shown to one user
const notificationSchema = new mongoose.Schema(
  {
    recipient: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      required: true,
    },
    title: { type: String, required: true, trim: true },
    message: { type: String, required: true, trim: true },
    // What the notification is about, e.g. "advisorAssigned", "schedulePublished"
    type: { type: String, required: true },
    // Optional frontend path to open when the notification is clicked
    link: { type: String },
    dedupeKey: { type: String, select: false },
    read: { type: Boolean, default: false },
    readAt: { type: Date },
  },
  { timestamps: true }
);

// Loading a user's notifications, newest first
notificationSchema.index({ recipient: 1, createdAt: -1 });
notificationSchema.index({ dedupeKey: 1 }, { unique: true, sparse: true });

const Notification = mongoose.model("Notification", notificationSchema);

export default Notification;
