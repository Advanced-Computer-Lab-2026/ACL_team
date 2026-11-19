/*
 * One-time fix for the tutorial / lab numbering. Numbers must CONTINUE across lecture groups:
 * lecture group 1 has tutorials 1-4, group 2 has 5-8, group 3 has 9-12 ... (labs the same).
 * Slots and standard schedule templates that still restart at 1 in a later group are renumbered
 * (number + 4 x (group - 1)); anything already numbered correctly is left alone, so it is safe to re-run.
 * English / German tutorials (no lecture group) get their extra numbers from seedSpareSlots.js:
 *   node seed/renumberTutorials.js --write
 *   node seed/seedSpareSlots.js --write --spare=0
 */
import "dotenv/config";
import mongoose from "mongoose";
import Slot from "../models/Slot.js";
import ScheduleTemplate from "../models/ScheduleTemplate.js";

const TARGET_DB = "scheduleDB_courses";
const WRITE = process.argv.includes("--write");
const PER_GROUP = 4;

const uri = process.env.MONGO_URI;
const dbName = (uri?.match(/^mongodb(?:\+srv)?:\/\/[^/?]+\/([^?]*)/i) ?? [])[1];
if (dbName !== TARGET_DB) throw new Error(`MONGO_URI points at "${dbName}", expected ${TARGET_DB}.`);
await mongoose.connect(uri);
try {
  const slots = await Slot.find({ type: { $ne: "Lecture" }, lectureGroup: { $gt: 1 }, groupNumber: { $lte: PER_GROUP } }).select("lectureGroup groupNumber").lean();
  const templates = await ScheduleTemplate.find({ groupNumber: { $gt: 1 }, tutorialNumber: { $gte: 1, $lte: PER_GROUP } }).select("groupNumber tutorialNumber").lean();
  console.log(`${slots.length} slot(s) and ${templates.length} template(s) to renumber`);
  if (WRITE) {
    if (slots.length) {
      await Slot.bulkWrite(slots.map((s) => ({ updateOne: { filter: { _id: s._id }, update: { $set: { groupNumber: s.groupNumber + (s.lectureGroup - 1) * PER_GROUP } } } })));
    }
    if (templates.length) {
      await ScheduleTemplate.collection.bulkWrite(templates.map((t) => ({ updateOne: { filter: { _id: t._id }, update: { $set: { tutorialNumber: t.tutorialNumber + (t.groupNumber - 1) * PER_GROUP } } } })));
    }
    console.log("done");
  } else console.log("Plan only; re-run with --write.");
} finally {
  await mongoose.disconnect();
}
