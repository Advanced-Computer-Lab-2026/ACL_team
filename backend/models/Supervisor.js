import mongoose from "mongoose";

/*
| A bachelor-project supervisor (a doctor). Supervisors are part of the project catalogue and are not user
| accounts: a student only ever sees their name, area and contact details.
*/
const supervisorSchema = new mongoose.Schema(
  {
    fullName: { type: String, required: true, trim: true, maxlength: 80 },
    title: { type: String, enum: ["Prof.", "Dr."], default: "Dr." },
    email: { type: String, required: true, trim: true, lowercase: true, unique: true },
    department: { type: String, required: true, trim: true, maxlength: 80 },
    // What the supervisor works on: used to filter the catalogue and to colour the topic cards
    researchAreas: { type: [String], default: [] },
    officeHours: { type: String, trim: true, maxlength: 120, default: "" },
    // The most bachelor students this supervisor can take in one round
    maxStudents: { type: Number, required: true, min: 1, max: 20, default: 6 },
    active: { type: Boolean, default: true },
  },
  { timestamps: true }
);

export default mongoose.model("Supervisor", supervisorSchema);
