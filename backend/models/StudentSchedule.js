import mongoose from "mongoose";

export const NORMAL_STUDENT_STATUSES = [
  "Schedule Assigned",
  "Swap Request Open",
  "Swap Completed",
  "Swap Withdrawn",
  "Swap Expired",
];

export const ADVISING_STUDENT_STATUSES = [
  "Not Started",
  "Draft",
  "Ready for Student Review",
  "Change Request Pending",
  "Pending Approval",
  "Awaiting Payment Choice",
  "Deferred to Next Installment",
  "Ready to Process",
  "Processed",
  "Reopened",
];

// A student's schedule for one term. The status is set by the system as
// workflow actions complete; there is no manual status edit.
const studentScheduleSchema = new mongoose.Schema(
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
    studentType: {
      type: String,
      required: true,
      enum: ["normal", "advising"],
    },
    // Normal students only: the standard group the schedule comes from
    template: { type: mongoose.Schema.Types.ObjectId, ref: "ScheduleTemplate" },
    // Chosen courses. Kept separate from slots because advising schedules
    // select courses first and assign their slots afterwards.
    courses: [{ type: mongoose.Schema.Types.ObjectId, ref: "Course" }],
    slots: [{ type: mongoose.Schema.Types.ObjectId, ref: "Slot" }],
    status: {
      type: String,
      required: true,
      enum: [...NORMAL_STUDENT_STATUSES, ...ADVISING_STUDENT_STATUSES],
    },
    // What the schedule is waiting on, e.g. "Pending slot-change request"
    blockingStep: { type: String },
    // Increases every time the schedule is reopened
    version: { type: Number, default: 1, min: 1 },
    processedAt: { type: Date },
    processedBy: { type: mongoose.Schema.Types.ObjectId, ref: "User" },
    // True when the system placed the student in a random template with free seats
    autoAssigned: { type: Boolean, default: false },
    // Advising drafts: the mandatory courses (failed / unattended) chosen first.
    // Always a subset of `courses`; they cannot be removed as normal courses.
    mandatoryCourses: [{ type: mongoose.Schema.Types.ObjectId, ref: "Course" }],
    // Set once the mandatory selection is saved; other courses come after it
    mandatorySelectedAt: { type: Date },
    // Hours above the allowance approved through the extra-hours flow
    // (Requirements 64-69). Other courses may only go over the allowance by this much.
    approvedExtraHours: { type: Number, default: 0, min: 0 },
    // Req 60: the bachelor project, done in Winter or Spring. Up to four other
    // courses (two core, two humanities) go with it, all as extra hours.
    bachelorProject: {
      season: { type: String, enum: ["Winter", "Spring"] },
      addedAt: { type: Date },
      addedBy: { type: mongoose.Schema.Types.ObjectId, ref: "User" },
    },
    // Advising drafts: who opened the draft and who last saved a change
    createdBy: { type: mongoose.Schema.Types.ObjectId, ref: "User" },
    updatedBy: { type: mongoose.Schema.Types.ObjectId, ref: "User" },
    // Advising drafts: an incomplete draft saved to continue later (Req 74)
    draftNotes: { type: String, trim: true, maxlength: 2000 },
    savedAt: { type: Date },
    savedBy: { type: mongoose.Schema.Types.ObjectId, ref: "User" },
  },
  { timestamps: true }
);

// One schedule per student per term
studentScheduleSchema.index({ student: 1, term: 1 }, { unique: true });

const StudentSchedule = mongoose.model(
  "StudentSchedule",
  studentScheduleSchema
);

export default StudentSchedule;
