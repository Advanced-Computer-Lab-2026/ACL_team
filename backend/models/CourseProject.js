import mongoose from "mongoose";

// Scheduled: waiting for its opening date. Open: students form groups. Closed: the deadline passed.
export const PROJECT_STATUSES = ["Scheduled", "Open", "Closed"];
export const MAX_TEAM_LIMIT = 10;

/*
| A team project of one course in one term, the thing students form groups for (Milestone 3, feature 3).
| The Coordinator sets the group size limits and the opening and closing dates. The system does the rest: the
| project appears to students on its opening date and closes by itself at the deadline (see
| courseProjectService.syncProjectStatuses), after which nobody can change a group any more and the system
| settles anyone left without a complete group (groupFinalizeService).
*/
const courseProjectSchema = new mongoose.Schema(
  {
    course: { type: mongoose.Schema.Types.ObjectId, ref: "Course", required: true },
    courseCode: { type: String, required: true, trim: true },
    term: { type: mongoose.Schema.Types.ObjectId, ref: "AcademicTerm", required: true },
    title: { type: String, required: true, trim: true, maxlength: 120 },
    description: { type: String, trim: true, maxlength: 1000, default: "" },
    minTeamSize: { type: Number, required: true, min: 1, max: MAX_TEAM_LIMIT, default: 3 },
    maxTeamSize: { type: Number, required: true, min: 2, max: MAX_TEAM_LIMIT, default: 5 },
    // From this moment the project is shown to the students taking the course
    formationOpensAt: { type: Date, required: true },
    // After this moment the form closes by itself
    formationDeadline: { type: Date, required: true },
    // Does a request to join need the group leader's approval?
    requireLeaderApproval: { type: Boolean, default: true },
    status: { type: String, enum: PROJECT_STATUSES, default: "Scheduled" },
    openedAt: { type: Date },
    closedAt: { type: Date },
    // Who closed it: the deadline passing, or the Coordinator
    closedBy: { type: String, enum: ["deadline", "coordinator"] },
    // Set when the system has settled the groups after formation ended (see groupFinalizeService)
    finalizedAt: { type: Date },
    finalization: {
      type: new mongoose.Schema({ mergedGroups: Number, studentsAdded: Number, leftoverGroups: Number, leftoverStudents: Number, stillIncomplete: Number, ranAt: Date }, { _id: false }),
    },
    createdBy: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true },
  },
  { timestamps: true }
);

courseProjectSchema.index({ course: 1, term: 1 }, { unique: true });
courseProjectSchema.index({ status: 1, formationDeadline: 1 });

export default mongoose.model("CourseProject", courseProjectSchema);
