import "dotenv/config";
import mongoose from "mongoose";

import AcademicTerm from "../../models/AcademicTerm.js";
import Course from "../../models/Course.js";
import CourseProject from "../../models/CourseProject.js";
import User from "../../models/User.js";

/*
| Adds the team projects of the current term to the database (feature 3): the course, the title, the group size
| limits and the formation deadline all live in the database, nothing is typed by hand. Only missing projects are
| added, so it is safe to run again.   npm run seed:groups
|
| Projects marked open are Open with a deadline in the future; the Draft ones wait for the Coordinator.
*/

const day = 24 * 60 * 60 * 1000;

const PROJECTS = [
  { code: "CSEN 603", title: "Software Engineering team project", description: "Build and demo a complete web application in sprints, with a product backlog, tests and a final presentation.", min: 3, max: 5, days: 14, open: true },
  { code: "CSEN 604", title: "Database Systems project", description: "Design, normalise and implement a database for a real scenario, with a report on query performance.", min: 2, max: 4, days: 10, open: true },
  { code: "CSEN 703", title: "Algorithms design project", description: "Solve a set of hard problems, compare algorithms experimentally and present the results.", min: 2, max: 3, days: 21, open: true },
  { code: "CSEN 901", title: "Artificial Intelligence project", description: "Train and evaluate a model on a dataset of your choice and explain its behaviour.", min: 3, max: 4, days: 12, open: false },
  { code: "CSEN 702", title: "Computer Networks project", description: "Build a small network application and measure its behaviour under load.", min: 2, max: 4, days: 18, open: false },
  { code: "DMET 603", title: "Media Engineering project", description: "Create an interactive media piece and document the technical decisions.", min: 3, max: 5, days: 16, open: false },
];

mongoose.set("autoIndex", false);
await mongoose.connect(process.env.MONGO_URI ?? process.env.MONGODB_URI);

const now = new Date();
const term = (await AcademicTerm.findOne({ termStart: { $lte: now }, termEnd: { $gte: now } }).sort({ termStart: -1 })) ?? (await AcademicTerm.findOne().sort({ termStart: -1 }));
const coordinator = await User.findOne({ role: "coordinator" });
if (!term || !coordinator) throw new Error("There is no academic term or Coordinator in this database.");

let added = 0;
const missingCourses = [];
for (const p of PROJECTS) {
  const course = await Course.findOne({ code: p.code });
  if (!course) { missingCourses.push(p.code); continue; }
  if (await CourseProject.exists({ course: course._id, term: term._id })) continue;

  await CourseProject.create({
    course: course._id,
    courseCode: course.code,
    term: term._id,
    title: p.title,
    description: p.description,
    minTeamSize: p.min,
    maxTeamSize: p.max,
    formationDeadline: new Date(now.getTime() + p.days * day),
    requireLeaderApproval: true,
    status: p.open ? "Open" : "Draft",
    openedAt: p.open ? now : undefined,
    createdBy: coordinator._id,
  });
  added += 1;
}

console.log(`Added ${added} projects for ${term.season} ${term.academicYear} (${await CourseProject.countDocuments()} in total).${missingCourses.length ? ` Courses not in the database: ${missingCourses.join(", ")}.` : ""}`);
await mongoose.disconnect();
