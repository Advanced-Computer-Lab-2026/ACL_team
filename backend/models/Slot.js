import mongoose from "mongoose";

// Default maximum capacity for each kind of group
export const DEFAULT_CAPACITY = { Lecture: 120, Tutorial: 25, Lab: 25 };

// One lecture, tutorial or lab group of a course offering
const slotSchema = new mongoose.Schema(
  {
    offering: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "CourseOffering",
      required: true,
    },
    // Copied from the offering so timetable-clash and capacity checks
    // can query slots directly without loading every offering
    course: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Course",
      required: true,
    },
    term: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "AcademicTerm",
      required: true,
    },
    type: {
      type: String,
      required: true,
      enum: ["Lecture", "Tutorial", "Lab"],
    },
    // For a lecture this is the lecture group number. For a tutorial or lab it
    // is the tutorial / lab number (unique per offering and type).
    groupNumber: { type: Number, required: true, min: 1 },
    // Tutorials and labs only: the lecture group they belong to. A template
    // for group N lists the tutorials and labs of lecture group N.
    lectureGroup: { type: Number, min: 1 },
    // The GUC week runs Saturday to Thursday
    day: {
      type: String,
      required: true,
      enum: [
        "Saturday",
        "Sunday",
        "Monday",
        "Tuesday",
        "Wednesday",
        "Thursday",
      ],
    },
    // 24-hour "HH:MM", e.g. "08:15"
    startTime: { type: String, required: true, match: /^([01]\d|2[0-3]):[0-5]\d$/ },
    endTime: { type: String, required: true, match: /^([01]\d|2[0-3]):[0-5]\d$/ },
    room: { type: String, required: true, trim: true },
    // The instructor of this group. Needed so that someone who attends another group for a while can stay with the same instructor
    instructor: { type: String, trim: true, default: "" },
    maxCapacity: { type: Number, required: true, min: 1 },
    assignedCount: { type: Number, default: 0, min: 0 },
  },
  {
    timestamps: true,
    toJSON: { virtuals: true },
    toObject: { virtuals: true },
  }
);

// Calculated, never stored, so it cannot drift out of sync
slotSchema.virtual("remainingCapacity").get(function () {
  return this.maxCapacity - this.assignedCount;
});

// Tutorials and labs are numbered inside their lecture group (every lecture group has its own
// tutorial 1, 2, 3, ...), so the lecture group is part of a section's identity.
slotSchema.index({ offering: 1, type: 1, lectureGroup: 1, groupNumber: 1, day: 1, startTime: 1 }, { unique: true });
// Room and timetable clash checks within a term
slotSchema.index({ term: 1, day: 1, room: 1 });

/*
| SEATS AND OVERFLOW GROUPS
| Call these from the code that assigns / removes a student's schedule.
*/

const HAS_ROOM = { $expr: { $lt: ["$assignedCount", "$maxCapacity"] } };

// A full slot gets a twin: same type, day, time and capacity, next group number.
// The room gets a suffix so two groups never share a room name; the admin can
// change it afterwards with "update slot". The twin shows up in the template
// dropdown on the next load because it is a normal slot.
slotSchema.statics.createOverflowGroup = async function (fullSlot) {
  for (let attempt = 0; attempt < 3; attempt++) {
    const sameGroup = fullSlot.type === "Lecture" ? {} : { lectureGroup: fullSlot.lectureGroup ?? null };
    const last = await this.findOne({ offering: fullSlot.offering, type: fullSlot.type, ...sameGroup })
      .sort({ groupNumber: -1 })
      .select("groupNumber")
      .lean();
    const groupNumber = (last?.groupNumber || 0) + 1;

    try {
      return await this.create({
        offering: fullSlot.offering,
        course: fullSlot.course,
        term: fullSlot.term,
        type: fullSlot.type,
        groupNumber,
        lectureGroup: fullSlot.lectureGroup,
        day: fullSlot.day,
        startTime: fullSlot.startTime,
        endTime: fullSlot.endTime,
        room: `${String(fullSlot.room).split(" (group")[0]} (group ${groupNumber})`,
        maxCapacity: fullSlot.maxCapacity,
        assignedCount: 0,
      });
    } catch (error) {
      if (error?.code !== 11000) throw error; // group number taken: try the next one
    }
  }

  throw new Error("Could not create a new group for the full slot.");
};

// When a slot has just filled up and no twin with free seats exists, create one.
// Returns the new group, or null when none was needed.
slotSchema.statics.ensureOverflowGroup = async function (slot) {
  if (slot.assignedCount < slot.maxCapacity) return null;

  const spare = await this.exists({
    offering: slot.offering,
    type: slot.type,
    ...(slot.type === "Lecture" ? {} : { lectureGroup: slot.lectureGroup ?? null }),
    day: slot.day,
    startTime: slot.startTime,
    _id: { $ne: slot._id },
    ...HAS_ROOM,
  });

  return spare ? null : this.createOverflowGroup(slot);
};

// Take one seat atomically: two students at once can never exceed maxCapacity.
// If that seat fills the slot and no twin with free seats exists, create one.
// Inside a transaction (options.session) the overflow group is NOT created, because a
// failed insert would abort the transaction: the caller runs ensureOverflowGroup after commit.
slotSchema.statics.reserveSeat = async function (slotId, { session } = {}) {
  const slot = await this.findOneAndUpdate(
    { _id: slotId, ...HAS_ROOM },
    { $inc: { assignedCount: 1 } },
    { returnDocument: "after", session }
  );

  if (!slot) return { ok: false };

  const overflowGroup = session ? null : await this.ensureOverflowGroup(slot);

  return { ok: true, slot, overflowGroup };
};

slotSchema.statics.releaseSeat = async function (slotId, { session } = {}) {
  await this.updateOne(
    { _id: slotId, assignedCount: { $gt: 0 } },
    { $inc: { assignedCount: -1 } },
    { session }
  );
};

slotSchema.statics.releaseSeats = async function (slotIds) {
  for (const id of slotIds) await this.releaseSeat(id);
};

// All or nothing for a whole schedule: if any slot is full, the seats
// already taken are given back and { ok: false, fullSlotId } is returned.
slotSchema.statics.reserveSeats = async function (slotIds) {
  const reserved = [];
  const overflowGroups = [];

  for (const id of slotIds) {
    const result = await this.reserveSeat(id);

    if (!result.ok) {
      await this.releaseSeats(reserved);
      return { ok: false, fullSlotId: id };
    }

    reserved.push(id);
    if (result.overflowGroup) overflowGroups.push(result.overflowGroup);
  }

  return { ok: true, overflowGroups };
};

const Slot = mongoose.model("Slot", slotSchema);

export default Slot;