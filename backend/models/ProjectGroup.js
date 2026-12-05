import mongoose from "mongoose";

/*
| A team a student formed for a course project. memberCount is kept in step with the members and is what the
| capacity guard updates in ONE atomic step, so two students taking the last seat at the same moment cannot
| both get it (see groupService.takeSeat).
*/
const projectGroupSchema = new mongoose.Schema(
  {
    project: { type: mongoose.Schema.Types.ObjectId, ref: "CourseProject", required: true },
    name: { type: String, required: true, trim: true, maxlength: 40 },
    leader: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true },
    status: { type: String, enum: ["Active", "Disbanded"], default: "Active" },
    // students: formed by students. merged: grew by an automatic merge. leftover: formed by the system from students left without a group.
    origin: { type: String, enum: ["students", "merged", "leftover"], default: "students" },
    memberCount: { type: Number, default: 0, min: 0 },
    // When a member last left, so the Group Finder can highlight a seat that just opened
    seatOpenedAt: { type: Date },
  },
  { timestamps: true }
);

projectGroupSchema.index({ project: 1, status: 1 });

export default mongoose.model("ProjectGroup", projectGroupSchema);
