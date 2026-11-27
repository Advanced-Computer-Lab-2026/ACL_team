import { MongoMemoryReplSet } from "mongodb-memory-server";
import { spawnSync } from "node:child_process";

const repl = await MongoMemoryReplSet.create({ replSet: { count: 1 } });
const env = { ...process.env, MONGO_URI: repl.getUri("finalcheck") };
const first = spawnSync(process.execPath, ["seed.js"], { env, encoding: "utf8" });
console.log(first.status === 0 ? "RUN 1 exit 0" : "RUN 1 FAILED\n" + first.stderr);
console.log((first.stdout.split("Top-ups")[1] || "").split("Seed finished")[0].trim());
console.log((first.stdout.split("Checking the data")[1] || "").split("\n").filter((l) => /MISSING|checks have/.test(l)).join("\n"));
const second = spawnSync(process.execPath, ["seed.js", "--no-check"], { env, encoding: "utf8" });
console.log(second.status === 0 ? "RUN 2 exit 0" : "RUN 2 FAILED\n" + second.stderr);
console.log((second.stdout.split("Top-ups")[1] || "").split("Seed finished")[0].trim());
await repl.stop();
