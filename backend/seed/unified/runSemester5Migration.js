/*
 * Command runner for the semester-5 subgroup migration. It rewrites only the
 * database name in the caller's connection string, then asks the migration
 * module to authorize that connection. It does not read an environment file
 * and it does not print the connection string or password hashes.
 */

import { pathToFileURL } from "node:url";

import mongoose from "mongoose";

import { resolveTargetUri, SeedSafetyError } from "./safety.js";
import {
  MigrationError,
  migrateSemester5,
  rollbackSemester5,
} from "./migrateSemester5.js";

function redact(value) {
  return String(value ?? "").replace(/mongodb(?:\+srv)?:\/\/\S+/gi, "[redacted]");
}

export function parseMigrationArgs(argv = []) {
  const options = {
    databaseName: "",
    confirmSharedMigration: false,
    confirmSharedRollback: false,
    rollback: false,
  };

  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index];

    if (arg === "--database") {
      options.databaseName = String(argv[index + 1] ?? "").trim();
      index += 1;
    } else if (arg === "--confirm-shared-migration") {
      options.confirmSharedMigration = true;
    } else if (arg === "--confirm-shared-rollback") {
      options.confirmSharedRollback = true;
    } else if (arg === "--rollback") {
      options.rollback = true;
    } else {
      throw new MigrationError("The migration command received an unknown argument.", "UNKNOWN_ARGUMENT");
    }
  }

  if (!options.databaseName) {
    throw new MigrationError("An explicit database name is required.", "DATABASE_REQUIRED");
  }

  if (options.databaseName === "scheduleDB") {
    throw new MigrationError("Refusing to migrate scheduleDB.", "FORBIDDEN_DATABASE");
  }

  if (options.confirmSharedMigration && (options.rollback || options.confirmSharedRollback)) {
    throw new MigrationError("Migration and rollback authorization conflict.", "CONFLICTING_FLAGS");
  }

  if (options.confirmSharedRollback && !options.rollback) {
    throw new MigrationError("Rollback confirmation requires --rollback.", "CONFLICTING_FLAGS");
  }

  return options;
}

export function assertConnectedName(requestedName) {
  const connected = mongoose.connection?.db?.databaseName;

  if (!connected || mongoose.connection.readyState !== 1 || connected !== requestedName) {
    throw new MigrationError("The connected database does not match the requested database.", "DATABASE_MISMATCH");
  }

  return connected;
}

export async function runSemester5Migration(argv = process.argv.slice(2), env = process.env) {
  const options = parseMigrationArgs(argv);
  let target;

  try {
    target = resolveTargetUri(env.MONGO_URI, options.databaseName);
  } catch (error) {
    const code = options.databaseName === "scheduleDB" ? "FORBIDDEN_DATABASE" : "UNSUPPORTED_DATABASE";
    throw new MigrationError(redact(error instanceof Error ? error.message : error), error instanceof SeedSafetyError ? code : "MIGRATION_REFUSED");
  }

  const authorization = {
    databaseName: target.databaseName,
    confirmSharedMigration: options.confirmSharedMigration,
    confirmSharedRollback: options.confirmSharedRollback,
    env,
  };

  try {
    await mongoose.connect(target.uri);
    assertConnectedName(target.databaseName);
    return options.rollback
      ? await rollbackSemester5({ authorization })
      : await migrateSemester5({ authorization });
  } catch (error) {
    const message = redact(error instanceof Error ? error.message : error);
    if (error instanceof MigrationError) {
      error.message = message;
      throw error;
    }
    throw new MigrationError(message || "The migration stopped.", "MIGRATION_REFUSED");
  } finally {
    if (mongoose.connection.readyState !== 0) await mongoose.disconnect();
  }
}

function publicResult(result) {
  return [
    `database=${result.databaseName}`,
    `wrote=${result.wrote ?? false}`,
    `rolledBack=${result.rolledBack ?? false}`,
    `alreadyMigrated=${result.alreadyMigrated ?? false}`,
  ].join(" ");
}

const invokedDirectly = process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href;

if (invokedDirectly) {
  runSemester5Migration().then((result) => {
    console.log(publicResult(result));
  }).catch((error) => {
    console.error(redact(error?.message) || "The migration stopped.");
    process.exitCode = 1;
  });
}
