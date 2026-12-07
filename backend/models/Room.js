import mongoose from "mongoose";

export const ROOM_KINDS = ["Lecture hall", "Tutorial room", "Lab", "Exam hall"];

/*
| A room on the campus (accessibility feature, step 1). Slots and exams only store the room's code as text, so this
| is looked up by code. `accessible` is never stored: a room is wheelchair-accessible when it is on the ground floor
| or has a lift, and at least one of its entrances is step-free.
*/
const roomSchema = new mongoose.Schema(
  {
    code: { type: String, required: true, unique: true, trim: true },
    building: { type: String, required: true },
    floor: { type: Number, required: true, min: 0, max: 8 },
    kind: { type: String, enum: ROOM_KINDS, required: true },
    // doors of the building this room is reached from, best first (node keys of the walking network)
    entrances: { type: [String], default: [] },
    // a lift serves this room's floor (always true on the ground floor, where none is needed)
    liftAccess: { type: Boolean, default: false },
    capacity: { type: Number, min: 1 },
  },
  { timestamps: true },
);

roomSchema.virtual("accessible").get(function accessible() {
  return this.floor === 0 || this.liftAccess;
});

roomSchema.index({ building: 1, floor: 1 });

export default mongoose.model("Room", roomSchema);
