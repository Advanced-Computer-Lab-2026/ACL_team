import "dotenv/config";
import dns from "node:dns";
import mongoose from "mongoose";

import AcademicTerm from "./models/AcademicTerm.js";
import { cairoDateString, parseCairoDate } from "./utils/cairoTime.js";

dns.setServers(["8.8.8.8", "8.8.4.4"]);

/*
| Term dates used to be saved as midnight UTC, which is 02:00 or 03:00 in Cairo,
| so a term "starting on the 11th" only started at three in the morning. This
| moves every such date to the Cairo day it stands for: starts to 00:00 Cairo,
| ends and deadlines to the last moment of that day.
|
|   npm run fix:term-dates               shows what would change (nothing is saved)
|   npm run fix:term-dates -- --apply    saves the changes
|
| Only values that are exactly midnight UTC are touched, so running it again,
| or on dates already entered through the app, changes nothing.
*/
const FIELDS = {
  termStart: false,
  termEnd: true,
  teachingStart: false,
  teachingEnd: true,
  advisingDeadline: true,
  swapDeadline: true,
};

const isUtcMidnight = (date) => date instanceof Date && date.getTime() % (24 * 60 * 60 * 1000) === 0;

async function fixTermDates() {
  const apply = process.argv.includes("--apply");

  try {
    if (!process.env.MONGO_URI) throw new Error("MONGO_URI is missing from your .env file");

    await mongoose.connect(process.env.MONGO_URI);

    let changes = 0;

    for (const term of await AcademicTerm.find()) {
      const set = {};

      for (const [field, endOfDay] of Object.entries(FIELDS)) {
        const value = term[field];
        if (!isUtcMidnight(value)) continue;

        // The stored UTC date is the calendar day the admin meant
        const fixed = parseCairoDate(value.toISOString().slice(0, 10), { endOfDay });
        set[field] = fixed;
        changes += 1;
        console.log(
          `${term.season} ${term.academicYear} ${field}: ${value.toISOString()} -> ${fixed.toISOString()} (Cairo ${cairoDateString(fixed)})`
        );
      }

      if (apply && Object.keys(set).length > 0) {
        await AcademicTerm.updateOne({ _id: term._id }, { $set: set });
      }
    }

    console.log(
      changes === 0
        ? "Nothing to change: every term date is already a Cairo day."
        : apply
        ? `Saved ${changes} date(s).`
        : `${changes} date(s) would change. Run again with --apply to save them.`
    );
  } catch (error) {
    console.error("Fixing the term dates failed");
    console.error(error);
    process.exitCode = 1;
  } finally {
    await mongoose.disconnect();
  }
}

fixTermDates();
