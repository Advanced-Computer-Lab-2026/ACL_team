import "dotenv/config";
import mongoose from "mongoose";

import ProjectTopic from "../../models/ProjectTopic.js";
import Supervisor from "../../models/Supervisor.js";
import { SUPERVISORS, TOPICS } from "./catalogue.js";

/*
| Adds the supervisors (doctors) and the bachelor-project topics to the database. Only what is missing is
| added, so it is safe to run again. Nothing else in the database is touched.   npm run seed:projects
*/

mongoose.set("autoIndex", false);
await mongoose.connect(process.env.MONGO_URI ?? process.env.MONGODB_URI);

const idByKey = new Map();
let supervisors = 0;
let topics = 0;

for (const { key, ...fields } of SUPERVISORS) {
  let doc = await Supervisor.findOne({ email: fields.email });
  if (!doc) {
    doc = await Supervisor.create({ ...fields, active: true });
    supervisors += 1;
  }
  idByKey.set(key, doc._id);
}

for (const topic of TOPICS) {
  if (await ProjectTopic.findOne({ title: topic.title })) continue;
  await ProjectTopic.create({
    title: topic.title,
    description: topic.description,
    supervisor: idByKey.get(topic.supervisor),
    tags: topic.tags,
    difficulty: topic.difficulty,
    capacity: topic.capacity,
    requiredCourses: topic.requiredCourses.map(([courseCode, minGrade]) => ({ courseCode, minGrade })),
    minGpa: topic.minGpa,
    programs: topic.programs,
    status: "Closed",
  });
  topics += 1;
}

console.log(`Added ${supervisors} supervisors and ${topics} topics (${await Supervisor.countDocuments()} / ${await ProjectTopic.countDocuments()} in total).`);
await mongoose.disconnect();
