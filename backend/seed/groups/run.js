import "dotenv/config";
import mongoose from "mongoose";

import AcademicTerm from "../../models/AcademicTerm.js";
import Course from "../../models/Course.js";
import CourseProject from "../../models/CourseProject.js";
import User from "../../models/User.js";

/*
| Adds the team projects of the current term to the database (feature 3): the course, the title, the group size
| limits, the opening date and the formation deadline all live in the database, nothing is typed by hand. Only
| missing projects are added, so it is safe to run again.   npm run seed:groups
|
| Nobody opens or closes a project: the server does it on the dates. Projects whose opening date has passed are
| Open; the others are Scheduled and appear to their students on their opening date.
| Projects saved by the first version (no opening date, status Draft) are brought up to date.
*/

const day = 24 * 60 * 60 * 1000;

// Courses that students really take this term, so every project reaches someone
const PROJECTS = [
  { code: "CSEN 501", title: "Database design and implementation project", description: "Design, normalise and implement a database for a real scenario, with a report on query performance.", min: 2, max: 4, opens: -1, days: 10 },
  { code: "CSEN 503", title: "Network application project", description: "Build a small network application and measure its behaviour under load.", min: 2, max: 4, opens: -2, days: 14 },
  { code: "CSEN 605", title: "Digital system design project", description: "Design, simulate and document a digital system, from specification to a working hardware description.", min: 2, max: 3, opens: -3, days: 12 },
  { code: "CSEN 703", title: "Algorithms design project", description: "Solve a set of hard problems, compare algorithms experimentally and present the results.", min: 2, max: 3, opens: -2, days: 21 },
  { code: "DMET 501", title: "Media engineering project", description: "Create an interactive media piece and document the technical decisions.", min: 3, max: 5, opens: 2, days: 16 },
  { code: "CSEN 901", title: "Artificial Intelligence project", description: "Train and evaluate a model on a dataset of your choice and explain its behaviour.", min: 3, max: 4, opens: 4, days: 20 },
];

// Projects of the first seed for courses nobody takes this term; removed so they do not clutter the list
const RETIRED = ["CSEN 603", "CSEN 604", "CSEN 702", "DMET 603"];

mongoose.set("autoIndex", false);
await mongoose.connect(process.env.MONGO_URI ?? process.env.MONGODB_URI);

const now = new Date();
const term = (await AcademicTerm.findOne({ termStart: { $lte: now }, termEnd: { $gte: now } }).sort({ termStart: -1 })) ?? (await AcademicTerm.findOne().sort({ termStart: -1 }));
const coordinator = await User.findOne({ role: "coordinator" });
if (!term || !coordinator) throw new Error("There is no academic term or Coordinator in this database.");

const retired = (await CourseProject.deleteMany({ courseCode: { $in: RETIRED }, createdBy: coordinator._id, term: term._id })).deletedCount;
let added = 0;
let migrated = 0;
const missingCourses = [];
for (const p of PROJECTS) {
  const course = await Course.findOne({ code: p.code });
  if (!course) { missingCourses.push(p.code); continue; }
  const opensAt = new Date(now.getTime() + p.opens * day);
  const existing = await CourseProject.collection.findOne({ course: course._id, term: term._id });
  if (existing) {
    // a project saved before opening dates existed: give it one and the status that goes with it
    if (!existing.formationOpensAt) {
      await CourseProject.collection.updateOne({ _id: existing._id }, { $set: { formationOpensAt: opensAt, status: opensAt <= now ? "Open" : "Scheduled", openedAt: opensAt <= now ? opensAt : null } });
      migrated += 1;
    }
    continue;
  }

  await CourseProject.create({
    course: course._id,
    courseCode: course.code,
    term: term._id,
    title: p.title,
    description: p.description,
    minTeamSize: p.min,
    maxTeamSize: p.max,
    formationOpensAt: opensAt,
    formationDeadline: new Date(now.getTime() + p.days * day),
    requireLeaderApproval: true,
    status: opensAt <= now ? "Open" : "Scheduled",
    openedAt: opensAt <= now ? opensAt : undefined,
    createdBy: coordinator._id,
  });
  added += 1;
}

console.log(`Added ${added} projects (${migrated} brought up to date, ${retired} retired) for ${term.season} ${term.academicYear} (${await CourseProject.countDocuments()} in total).${missingCourses.length ? ` Courses not in the database: ${missingCourses.join(", ")}.` : ""}`);
await mongoose.disconnect();
