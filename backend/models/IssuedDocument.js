import mongoose from "mongoose";

export const ISSUED_STATUSES = ["Active", "Revoked", "Replaced"];

/*
| An official document that has been issued (feature 4). The wording and the facts it states are copied here at the
| moment of issue, so the document can always be shown exactly as it was, whatever changes in the records later.
| Expired is never stored: it follows from expiresAt, so nothing has to run for a document to stop being valid.
*/
const issuedDocumentSchema = new mongoose.Schema(
  {
    // Shown on the paper and typed by people, e.g. GUC-2026-000123
    documentId: { type: String, required: true, unique: true },
    // Long and random: this is what the QR code carries, so a document ID alone cannot be used to browse documents
    verificationCode: { type: String, required: true, unique: true },
    request: { type: mongoose.Schema.Types.ObjectId, ref: "DocumentRequest", required: true },
    student: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true },
    typeKey: { type: String, required: true },
    typeName: { type: String, required: true },
    templateKey: { type: String, required: true },
    templateVersion: { type: Number, required: true },
    language: { type: String, default: "en" },
    title: { type: String, required: true },
    // The finished paragraphs, as printed
    paragraphs: { type: [String], default: [] },
    // The transcript table, when the document has one
    table: { type: [[String]], default: undefined },
    // What a person scanning the QR code may be told, decided by the document type at issue time
    disclosed: { type: [{ _id: false, label: String, value: String }], default: [] },
    issuer: { type: String, required: true },
    issuedAt: { type: Date, required: true },
    expiresAt: { type: Date, default: null },

    status: { type: String, enum: ISSUED_STATUSES, default: "Active" },
    statusReason: { type: String, trim: true, default: "" },
    statusChangedAt: { type: Date },
    statusChangedBy: { type: mongoose.Schema.Types.ObjectId, ref: "User" },
    replacedBy: { type: mongoose.Schema.Types.ObjectId, ref: "IssuedDocument" },
    replaces: { type: mongoose.Schema.Types.ObjectId, ref: "IssuedDocument" },

    // The PDF itself and its SHA-256 fingerprint: proof that the file has not been altered
    pdf: { type: Buffer, select: false },
    pdfHash: { type: String, required: true },
    expiryWarned: { type: Boolean, default: false },
    expiredNotified: { type: Boolean, default: false },
  },
  { timestamps: true },
);

issuedDocumentSchema.index({ student: 1, issuedAt: -1 });
issuedDocumentSchema.index({ request: 1 });
issuedDocumentSchema.index({ expiresAt: 1 });

export default mongoose.model("IssuedDocument", issuedDocumentSchema);
