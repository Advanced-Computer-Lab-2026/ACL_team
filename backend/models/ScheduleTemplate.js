import mongoose from "mongoose";

// A standard schedule for normal students of one major, semester and group
// in a term (e.g. CS semester 5, group 3). Students assigned to the group
// get their processed schedule from its published template.
const scheduleTemplateSchema = new mongoose.Schema(
  {
    term: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "AcademicTerm",
      required: true,
    },
    major: { type: String, required: true, enum: ["CS", "DMET"] },
    semester: { type: Number, required: true, min: 1, max: 10 },
    // The lecture group (study group) this template belongs to
    groupNumber: { type: Number, required: true, min: 1 },
    // The tutorial / lab number all of its tutorials and labs share. A lecture
    // group can have one template per tutorial number, so students can pick
    // among its tutorial options. Taken from the chosen slots; empty when the
    // template has no tutorial or lab.
    tutorialNumber: { type: Number, min: 1 },
    slots: [{ type: mongoose.Schema.Types.ObjectId, ref: "Slot" }],
    published: { type: Boolean, default: false },
  },
  { timestamps: true }
);

scheduleTemplateSchema.index(
  { term: 1, major: 1, semester: 1, groupNumber: 1, tutorialNumber: 1 },
  { unique: true }
);

const ScheduleTemplate = mongoose.model(
  "ScheduleTemplate",
  scheduleTemplateSchema
);

export default ScheduleTemplate;
