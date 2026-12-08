import mongoose from "mongoose";

/*
| The wording of an official document (feature 4). A template is never edited in place: saving a change creates
| a new version and makes it the active one, so a document issued earlier can always be traced to the exact
| wording it was generated from.
*/

// Every {{name}} a template may use, what it means, and what the document type must provide for it to make sense
export const PLACEHOLDERS = {
  studentName: { label: "Student name", sample: "Ahmed Hassan" },
  studentId: { label: "Student ID", sample: "64-12345" },
  faculty: { label: "Faculty", sample: "Media Engineering and Technology" },
  currentTerm: { label: "Current term", sample: "Winter 2026/2027" },
  issueDate: { label: "Issue date", sample: "7 December 2026" },
  documentId: { label: "Document ID", sample: "GUC-2026-000123" },
  purpose: { label: "Purpose of the request", sample: "Visa application" },
  gpa: { label: "Cumulative GPA", sample: "1.85", needsRule: "hasGradedCourses" },
  standing: { label: "Academic standing", sample: "Good Academic Standing", needsRule: "goodStanding" },
  registeredCourses: { label: "Registered courses", sample: "CSEN 501, CSEN 503, DMET 501", needsRule: "registeredThisTerm" },
  transcriptTable: { label: "Transcript table", sample: "(course, grade and credit hours, term by term)", needsRule: "hasGradedCourses" },
  expectedGraduation: { label: "Expected graduation term", sample: "Summer 2027", needsRule: "acceptedGraduationPlan" },
  advisorName: { label: "Advisor name", sample: "Dr. Sara Mahmoud", needsRule: "hasAdvisor" },
  recommendationText: { label: "Text written by the advisor", sample: "(the advisor's recommendation)", needsApprover: "advisor" },
  // Peer tutoring (Sprint 3): the tutor's completed sessions, as on their tutoring record
  tutoringCourses: { label: "Courses tutored", sample: "CSEN 301 (Data Structures and Algorithms), CSEN 403 (Algorithms)", needsRule: "hasTutored" },
  tutoringSessions: { label: "Tutoring sessions completed", sample: "11", needsRule: "hasTutored" },
  tutoringHours: { label: "Hours tutored", sample: "16.5", needsRule: "hasTutored" },
  tutoringRating: { label: "Average learner rating", sample: "4.5 out of 5 from 4 ratings", needsRule: "hasTutored" },
};

const documentTemplateSchema = new mongoose.Schema(
  {
    key: { type: String, required: true, trim: true, lowercase: true, match: /^[a-z0-9]+(-[a-z0-9]+)*$/ },
    version: { type: Number, required: true, min: 1 },
    title: { type: String, required: true, trim: true, minlength: 3, maxlength: 120 },
    // Paragraphs separated by a blank line; {{placeholders}} are filled from the records when the PDF is made
    body: { type: String, required: true, trim: true, minlength: 20, maxlength: 4000 },
    // Only the latest version is active
    active: { type: Boolean, default: true },
    createdBy: { type: mongoose.Schema.Types.ObjectId, ref: "User" },
    note: { type: String, trim: true, maxlength: 200, default: "" },
  },
  { timestamps: true },
);

documentTemplateSchema.index({ key: 1, version: 1 }, { unique: true });
// At most one active version per template
documentTemplateSchema.index({ key: 1 }, { unique: true, partialFilterExpression: { active: true } });

export default mongoose.model("DocumentTemplate", documentTemplateSchema);
