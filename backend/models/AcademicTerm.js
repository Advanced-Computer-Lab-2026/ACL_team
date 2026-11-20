import mongoose from "mongoose";

// One academic term (e.g. Winter 2026/2027) and its deadlines
const academicTermSchema = new mongoose.Schema(
  {
    // e.g. "2026/2027"
    academicYear: {
      type: String,
      required: true,
      match: /^\d{4}\/\d{4}$/,
    },
    season: {
      type: String,
      required: true,
      enum: ["Winter", "Spring", "Summer"],
    },
    termStart: { type: Date, required: true },
    termEnd: { type: Date, required: true },
    teachingStart: { type: Date, required: true },
    teachingEnd: { type: Date, required: true },
    // Advising actions are blocked after this date
    advisingDeadline: { type: Date, required: true },
    // Normal-student whole-schedule swaps are blocked after this date
    swapDeadline: { type: Date, required: true },
    // Set once the probation warning emails for this term have been sent (Req 118)
    probationWarningsSentAt: { type: Date },
  },
  { timestamps: true }
);

academicTermSchema.index({ academicYear: 1, season: 1 }, { unique: true });

academicTermSchema.methods.validateDateLogic = function validateDateLogic() {
  const {
    termStart,
    termEnd,
    teachingStart,
    teachingEnd,
    advisingDeadline,
    swapDeadline,
  } = this;

  if (termStart >= termEnd) {
    throw new Error('Term start must be before term end');
  }
  if (teachingStart >= teachingEnd) {
    throw new Error('Teaching start must be before teaching end');
  }
  if (teachingStart < termStart || teachingEnd > termEnd) {
    throw new Error('Teaching period must fall within the term period');
  }
  if (advisingDeadline < termStart || advisingDeadline > termEnd) {
    throw new Error('Advising deadline must fall within the term period');
  }
  if (swapDeadline > teachingStart ) {
    throw new Error('Swap deadline must be before beginning of teaching period');
  }
};

//check again this function
academicTermSchema.methods.isPastDeadline = function isPastDeadline(type) {
  const now = new Date();
  if (type === 'advising') return now > this.advisingDeadline;
  if (type === 'swap') return now > this.swapDeadline;
  throw new Error(`Unknown deadline type: ${type}`);
};
const AcademicTerm = mongoose.model("AcademicTerm", academicTermSchema);

export default AcademicTerm;
