import "dotenv/config";
import mongoose from "mongoose";

import CourseOffering from "../../models/CourseOffering.js";
import Slot from "../../models/Slot.js";

/*
| Gives every group an instructor. An offering lists its instructors; lecture group N gets the Nth of them (round and round),
| and its tutorials and labs get the same one. Safe to run again.
*/
await mongoose.connect(process.env.MONGODB_URI || process.env.MONGO_URI);
const operations = [];
for (const offering of await CourseOffering.find({ "instructors.0": { $exists: true } }).select("instructors").lean()) {
  const list = offering.instructors;
  const slots = await Slot.find({ offering: offering._id }).select("type groupNumber lectureGroup").lean();
  for (const slot of slots) {
    const group = slot.type === "Lecture" ? slot.groupNumber : slot.lectureGroup ?? slot.groupNumber;
    operations.push({ updateOne: { filter: { _id: slot._id }, update: { $set: { instructor: list[(group - 1) % list.length] } } } });
  }
}
if (operations.length) await Slot.bulkWrite(operations);
console.log(`Instructors set on ${operations.length} groups.`);
await mongoose.disconnect();
