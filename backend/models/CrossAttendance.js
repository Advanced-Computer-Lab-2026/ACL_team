import mongoose from "mongoose";

/*
| Cross attendance (accessibility feature, step 6): while an approved arrangement lasts, a student attends another
| group of the same course with the SAME instructor instead of the group they are registered in. Their registered
| schedule is not changed; this record only says where they sit for the period.
*/
const crossAttendanceSchema = new mongoose.Schema(
  {
    student: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true, index: true },
    request: { type: mongoose.Schema.Types.ObjectId, ref: "AccommodationRequest", required: true },
    slot: { type: mongoose.Schema.Types.ObjectId, ref: "Slot", required: true },
    altSlot: { type: mongoose.Schema.Types.ObjectId, ref: "Slot", required: true, index: true },
    course: { type: mongoose.Schema.Types.ObjectId, ref: "Course", required: true },
    instructor: { type: String, required: true },
    why: { type: String, default: "" },
    startDate: { type: Date, required: true },
    endDate: { type: Date, required: true },
    status: { type: String, enum: ["Active", "Cancelled"], default: "Active" },
    cancelledBy: { type: mongoose.Schema.Types.ObjectId, ref: "User" },
    cancelledAt: Date,
  },
  { timestamps: true },
);

export default mongoose.model("CrossAttendance", crossAttendanceSchema);
