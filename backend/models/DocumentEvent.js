import mongoose from "mongoose";

/*
| The record of everything that happens in the documents system (feature 4): configuration changes now, and later
| requests, approvals, issuance, downloads, verifications, revocations and replacements. Entries are never edited.
| A missing actor means the system acted (for example an expiry).
*/
const documentEventSchema = new mongoose.Schema(
  {
    documentType: { type: mongoose.Schema.Types.ObjectId, ref: "DocumentType" },
    // Set from step 3 onwards, for events about one request or one issued document
    request: { type: mongoose.Schema.Types.ObjectId },
    document: { type: mongoose.Schema.Types.ObjectId },
    eventType: { type: String, required: true, trim: true },
    actor: { type: mongoose.Schema.Types.ObjectId, ref: "User" },
    summary: { type: String, required: true, trim: true, maxlength: 600 },
    metadata: { type: mongoose.Schema.Types.Mixed },
  },
  { timestamps: { createdAt: true, updatedAt: false } },
);

documentEventSchema.index({ createdAt: -1 });

export default mongoose.model("DocumentEvent", documentEventSchema);
