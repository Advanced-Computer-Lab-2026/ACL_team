/*
 * Adds test students and request records to the shared baseline database. Additive only.
 *
 *   npm run seed:topup -- --database scheduleDB_v2                 show what would be added (connects to nothing)
 *   npm run seed:topup -- --database scheduleDB_v2 --apply         add it
 *
 * --apply needs two things in the shell: MONGO_URI (the cluster; this command swaps in the database name)
 * and UNIFIED_SEED_PASSWORD (the shared development password, at least 8 characters, hashed for the new
 * students). It also needs TOPUP_CONFIRM=confirm-<database>.
 *
 * It refuses the original `scheduleDB` and any name outside the approved list of the baseline seed.
 * It never drops, deletes or edits anything that is already there.
 */

import { pathToFileURL } from "node:url";
import mongoose from "mongoose";

import { APPROVED_DATABASES, FORBIDDEN_DATABASE } from "../unified/safety.js";
import { applyTopup } from "./apply.js";
import { ALL_NEW_STUDENTS } from "./profiles.js";

function fail(message) {
  console.error(message);
  process.exitCode = 1;
}

function targetUri(uri, database) {
  const url = new URL(uri);

  url.pathname = `/${database}`;

  return url.toString();
}

export async function main(argv = process.argv.slice(2), env = process.env) {
  const flag = (name) => argv.includes(name);
  const database = argv[argv.indexOf("--database") + 1];
  const apply = flag("--apply");

  if (!database || database.startsWith("--")) return fail("Say which database: --database scheduleDB_v2");
  if (database === FORBIDDEN_DATABASE) return fail(`${FORBIDDEN_DATABASE} is the original application database and is never changed by this command.`);
  if (!APPROVED_DATABASES.includes(database)) return fail(`${database} is not one of the approved databases: ${APPROVED_DATABASES.join(", ")}.`);

  if (!apply) {
    console.log(`Dry run for ${database}. Nothing is read or written. --apply would add:\n`);
    for (const s of ALL_NEW_STUDENTS) console.log(`  ${s.studentId} ${s.fullName.padEnd(16)} ${s.studentType.padEnd(8)} ${s.major} sem ${String(s.currentSemester).padEnd(2)} ${s.advisor ? `advisor ${s.advisor.padEnd(8)}` : "                "} ${s.use ?? ""}`);
    console.log(`\n${ALL_NEW_STUDENTS.length} students, their transcripts, schedules and requests (slot changes, swaps, exit exams, extra hours, removals).`);
    return;
  }

  if (env.TOPUP_CONFIRM !== `confirm-${database}`) return fail(`Set TOPUP_CONFIRM=confirm-${database} in the shell to confirm you want to add data to ${database}.`);
  if (!env.MONGO_URI) return fail("MONGO_URI is not set in the shell.");
  if (!env.UNIFIED_SEED_PASSWORD || env.UNIFIED_SEED_PASSWORD.length < 8) return fail("UNIFIED_SEED_PASSWORD must be set in the shell (at least 8 characters).");

  await mongoose.connect(targetUri(env.MONGO_URI, database), { serverSelectionTimeoutMS: 20000 });

  try {
    console.log(`Connected to ${mongoose.connection.name}. Adding records (nothing is deleted)...`);

    const { report, created } = await applyTopup({ password: env.UNIFIED_SEED_PASSWORD });

    for (const line of report) console.log(`${line.ok ? "  ok     " : "  FAILED "} ${line.name}${line.detail ? `  ${line.detail}` : ""}`);

    const failed = report.filter((line) => !line.ok).length;
    console.log(`\n${created.length} students created. ${report.length - failed} steps ok, ${failed} failed.`);
    if (failed) process.exitCode = 2;
  } finally {
    await mongoose.disconnect();
  }
}

const invokedDirectly = process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href;

if (invokedDirectly) {
  main().catch((error) => fail(String(error?.message ?? error).replace(/mongodb(\+srv)?:\/\/\S+/g, "<uri>")));
}
