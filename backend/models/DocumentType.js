import mongoose from "mongoose";

/*
| Verifiable Official Documents (Milestone 3, feature 4), step 1: what the Administrator configures.
| A document type is one kind of official paper a student can ask for. Everything that decides how it is issued
| lives here, in the database, and nothing about a document is hard coded: its fee, who must approve it, which
| facts about the student must hold first, how long it stays valid and what a public QR scan may reveal.
*/

export const APPROVER_ROLES = ["advisor", "coordinator"];
export const LANGUAGES = ["en", "ar"];

// The facts the system can check about a student before taking any payment (evaluated in step 3)
export const ELIGIBILITY_RULES = {
  activeStudent: { label: "Active student", description: "The student account is active." },
  registeredThisTerm: { label: "Registered this term", description: "The student is registered in at least one course this term." },
  goodStanding: { label: "Good academic standing", description: "The student is not on academic probation." },
  hasGradedCourses: { label: "Has graded courses", description: "The student has at least one graded course on their transcript." },
  acceptedGraduationPlan: { label: "Accepted graduation plan", description: "The student has a graduation plan accepted by the Coordinator." },
  hasAdvisor: { label: "Has an advisor", description: "An advisor is assigned to the student." },
  // Peer tutoring (Sprint 3): for the tutoring certificate
  hasTutored: { label: "Has tutored", description: "The student is an approved peer tutor with at least one completed tutoring session." },
};

// What a public QR scan may show besides the type, issuer and status, which are always shown
export const DISCLOSURE_FIELDS = {
  studentName: "Student name",
  studentId: "Student ID",
  faculty: "Faculty",
  issueDate: "Issue date",
  expiryDate: "Expiry date",
};

const documentTypeSchema = new mongoose.Schema(
  {
    // Stable identifier, never changes after creation (e.g. "enrollment-certificate")
    key: { type: String, required: true, unique: true, trim: true, lowercase: true, match: /^[a-z0-9]+(-[a-z0-9]+)*$/, maxlength: 60 },
    name: { type: String, required: true, trim: true, minlength: 3, maxlength: 80 },
    description: { type: String, trim: true, maxlength: 400, default: "" },
    // Paid from the wallet; 0 means free and the payment step is skipped
    fee: { type: Number, required: true, min: 0, max: 10000, default: 0 },
    eligibility: { type: [{ type: String, enum: Object.keys(ELIGIBILITY_RULES) }], default: [] },
    // The approvals in order. Empty means the system issues the document by itself once the student is eligible and has paid.
    approvalFlow: { type: [{ type: String, enum: APPROVER_ROLES }], default: [] },
    languages: { type: [{ type: String, enum: LANGUAGES }], default: ["en"] },
    // null: the document never expires
    validityDays: { type: Number, min: 1, max: 3650, default: null },
    requiresPurpose: { type: Boolean, default: true },
    disclosedFields: { type: [{ type: String, enum: Object.keys(DISCLOSURE_FIELDS) }], default: ["studentName", "issueDate"] },
    // The wording of the PDF: the active version of this template is used each time a document is issued
    templateKey: { type: String, required: true, trim: true, lowercase: true },
    // An inactive type is hidden from the catalogue; documents already issued stay valid
    active: { type: Boolean, default: true },
    createdBy: { type: mongoose.Schema.Types.ObjectId, ref: "User" },
    updatedBy: { type: mongoose.Schema.Types.ObjectId, ref: "User" },
  },
  { timestamps: true },
);

documentTypeSchema.virtual("autoIssue").get(function autoIssue() {
  return this.approvalFlow.length === 0;
});

export default mongoose.model("DocumentType", documentTypeSchema);
