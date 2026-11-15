import { pathToFileURL } from "node:url";

import { parseArgs, runUnifiedSeed, SeedSafetyError } from "./safety.js";

function safeMessage(error) {
  const message = String(error?.message ?? "");

  if (/mongodb(?:\+srv)?:\/\//i.test(message) || message.includes("@")) {
    return "The unified seed stopped before using a database.";
  }

  return message || "The unified seed stopped before using a database.";
}

export async function main(argv = process.argv.slice(2), env = process.env) {
  const result = await runUnifiedSeed(parseArgs(argv), { env });
  const counts = result.counts ? ` counts=${JSON.stringify(result.counts)}` : "";
  const integrity = result.integrity?.ok ? " integrity=ok" : "";
  console.log(
    `mode=${result.mode} database=${result.databaseName} connected=${result.connected} wrote=${result.wrote} dropped=${result.dropped}${counts}${integrity}`
  );
  return result;
}

const invokedDirectly = process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href;

if (invokedDirectly) {
  main().catch((error) => {
    const message = error instanceof SeedSafetyError
      ? safeMessage(error)
      : safeMessage(error);
    console.error(message || "The unified seed stopped before using a database.");
    if (Array.isArray(error?.partial) && error.partial.length) {
      console.error(`partial=${error.partial.join(" | ")}`);
    }
    process.exitCode = 1;
  });
}
