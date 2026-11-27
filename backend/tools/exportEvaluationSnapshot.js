/*
 * Saves the evaluation database as the files `node seed.js` loads (backend/seed/evaluation/data).
 * It is READ-ONLY: it only reads the database named by MONGO_URI and writes files on this computer.
 *
 *   node tools/exportEvaluationSnapshot.js            (or: npm run export:snapshot)
 *
 * Run it again whenever the database holds data you want the seed to keep. What is left out:
 *   - passwords (seed.js hashes the demo password when it adds a user)
 *   - the Google Calendar sync state of each student
 *   - any e-mail that is not a GUC address (it becomes firstname.lastname@student.guc.edu.eg), so no personal address is saved
 */

import "dotenv/config";
import dns from "node:dns";
import fs from "node:fs";
import path from "node:path";
import zlib from "node:zlib";
import { fileURLToPath } from "node:url";
import { EJSON } from "bson";
import mongoose from "mongoose";

dns.setServers(["8.8.8.8", "8.8.4.4"]);

const OUT = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "seed", "evaluation", "data");

if (!process.env.MONGO_URI) {
  console.error("MONGO_URI is missing from backend/.env");
  process.exit(1);
}

await mongoose.connect(process.env.MONGO_URI, { serverSelectionTimeoutMS: 20000 });

const db = mongoose.connection.db;
const names = (await db.listCollections().toArray()).map((c) => c.name).filter((n) => !n.startsWith("system.")).sort();

fs.mkdirSync(OUT, { recursive: true });
for (const old of fs.readdirSync(OUT)) fs.unlinkSync(path.join(OUT, old));

let total = 0;

for (const name of names) {
  const docs = await db.collection(name).find({}).toArray();

  if (name === "users") {
    for (const doc of docs) {
      delete doc.password;
      delete doc.calendar;

      if (!/@(student\.)?guc\.edu\.eg$/.test(doc.email || "")) {
        const handle = String(doc.fullName || "user").toLowerCase().replace(/[^a-z]+/g, ".").replace(/^\.|\.$/g, "");
        doc.email = `${handle}@${doc.role === "student" ? "student." : ""}guc.edu.eg`;
      }
    }
  }

  fs.writeFileSync(path.join(OUT, `${name}.json.gz`), zlib.gzipSync(EJSON.stringify(docs, { relaxed: false })));
  total += docs.length;
  console.log(`${name.padEnd(28)} ${String(docs.length).padStart(6)} documents`);
}

console.log(`\nSaved ${total} documents from ${db.databaseName} to seed/evaluation/data`);

await mongoose.disconnect();
