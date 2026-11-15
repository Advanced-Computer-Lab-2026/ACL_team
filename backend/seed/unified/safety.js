/*
 * Safety gate for the unified development database.
 * This module does not seed courses, people, or terms.
 * It never reads or writes an environment file.
 */

export class SeedSafetyError extends Error {
  constructor(message) {
    super(message);
    this.name = "SeedSafetyError";
  }
}

export const FORBIDDEN_DATABASE = "scheduleDB";

// Canonical baseline plus one database per isolated scenario.
// The list is fixed in code so an environment variable cannot widen it.
export const APPROVED_DATABASES = Object.freeze([
  "scheduleDB_v2",
  "scheduleDB_v2_wallet",
  "scheduleDB_v2_gateway",
  "scheduleDB_v2_installment",
  "scheduleDB_v2_swap",
  "scheduleDB_v2_slot",
  "scheduleDB_v2_plan",
  "scheduleDB_v2_account",
  "scheduleDB_v2_advisors",
]);

export const SCENARIO_DATABASES = Object.freeze({
  wallet: "scheduleDB_v2_wallet",
  gateway: "scheduleDB_v2_gateway",
  installment: "scheduleDB_v2_installment",
  swap: "scheduleDB_v2_swap",
  slot: "scheduleDB_v2_slot",
  plan: "scheduleDB_v2_plan",
  account: "scheduleDB_v2_account",
  advisors: "scheduleDB_v2_advisors",
});

const APPROVED = new Set(APPROVED_DATABASES);
const MODES = new Set(["dry-run", "init", "reset", "integrity", "scenario"]);
const URI_PATTERN = /^(mongodb(?:\+srv)?:\/\/[^/?]+)(?:\/([^?]*))?(\?.*)?$/i;

export function assertApprovedDatabaseName(name) {
  const databaseName = String(name ?? "").trim();

  if (databaseName === FORBIDDEN_DATABASE) {
    throw new SeedSafetyError("Refusing to use scheduleDB.");
  }

  if (!APPROVED.has(databaseName)) {
    throw new SeedSafetyError("Refusing to use a database outside the approved development list.");
  }

  return databaseName;
}

export function readDatabaseName(uri) {
  const match = String(uri ?? "").match(URI_PATTERN);

  if (!match) {
    throw new SeedSafetyError("The connection string is not a MongoDB URI.");
  }

  return decodeURIComponent(match[2] ?? "");
}

export function rewriteDatabaseName(uri, databaseName) {
  const approved = assertApprovedDatabaseName(databaseName);
  const match = String(uri ?? "").match(URI_PATTERN);

  if (!match) {
    throw new SeedSafetyError("The connection string is not a MongoDB URI.");
  }

  return `${match[1]}/${encodeURIComponent(approved)}${match[3] ?? ""}`;
}

export function resolveTargetUri(mongoUri, databaseName) {
  const approved = assertApprovedDatabaseName(databaseName);

  if (typeof mongoUri !== "string" || mongoUri.trim() === "") {
    throw new SeedSafetyError("A MongoDB connection string is required. None was read from the environment.");
  }

  const uri = rewriteDatabaseName(mongoUri, approved);
  const resolved = readDatabaseName(uri);

  if (resolved !== approved) {
    throw new SeedSafetyError("The resolved database name does not match the requested database.");
  }

  return { uri, databaseName: resolved };
}

export function resetIsConfirmed(options = {}, env = {}) {
  return options.yes === true || env.UNIFIED_SEED_RESET === "confirm";
}

function assignMode(current, next) {
  if (current && current !== next) {
    throw new SeedSafetyError("Choose only one mode.");
  }

  return next;
}

export function parseArgs(argv) {
  const options = { yes: false };

  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index];

    if (arg === "--yes") {
      options.yes = true;
    } else if (arg === "--dry-run") {
      options.mode = assignMode(options.mode, "dry-run");
    } else if (arg === "--init") {
      options.mode = assignMode(options.mode, "init");
    } else if (arg === "--reset") {
      options.mode = assignMode(options.mode, "reset");
    } else if (arg === "--integrity") {
      options.mode = assignMode(options.mode, "integrity");
    } else if (arg === "--scenario") {
      options.mode = assignMode(options.mode, "scenario");
      options.scenario = argv[index + 1];
      index += 1;
    } else if (arg === "--database") {
      options.databaseName = argv[index + 1];
      index += 1;
    } else {
      throw new SeedSafetyError("Unknown argument.");
    }
  }

  if (!MODES.has(options.mode)) {
    throw new SeedSafetyError("Choose one mode: --dry-run, --init, --reset, --integrity, or --scenario.");
  }

  if (options.mode === "scenario" && !options.scenario) {
    throw new SeedSafetyError("Name the scenario after --scenario.");
  }

  return options;
}

function databaseFor(options, env) {
  const requested = String(options.databaseName ?? env.UNIFIED_SEED_DATABASE ?? "").trim();
  const scenarioName = options.scenario ? String(options.scenario).trim() : "";
  const scenarioDatabase = scenarioName ? SCENARIO_DATABASES[scenarioName] : "";

  if (scenarioName && !scenarioDatabase) {
    throw new SeedSafetyError("Refusing to use a scenario outside the approved development list.");
  }

  if (requested && scenarioDatabase && requested !== scenarioDatabase) {
    throw new SeedSafetyError("The requested database does not match the selected scenario.");
  }

  const databaseName = scenarioDatabase || requested;

  if (!databaseName) {
    throw new SeedSafetyError("Set --database to an approved name. The seed does not choose a database on its own.");
  }

  return assertApprovedDatabaseName(databaseName);
}

export function buildPlan(options = {}, env = {}) {
  const mode = options.mode;

  if (!MODES.has(mode)) {
    throw new SeedSafetyError("Choose one mode: --dry-run, --init, --reset, --integrity, or --scenario.");
  }

  const databaseName = databaseFor(options, env);
  const confirmed = resetIsConfirmed(options, env);

  if (mode === "reset" && !confirmed) {
    throw new SeedSafetyError("Refusing to reset without confirmation. Pass --yes or set UNIFIED_SEED_RESET=confirm.");
  }

  const plan = {
    mode,
    databaseName,
    scenario: options.scenario ? String(options.scenario).trim() : null,
    resetConfirmed: mode === "reset" && confirmed,
    uri: null,
    resolvedDatabaseName: null,
  };

  const mongoUri = options.mongoUri ?? env.MONGO_URI;

  if (typeof mongoUri === "string" && mongoUri.trim() !== "") {
    const resolved = resolveTargetUri(mongoUri, databaseName);
    plan.uri = resolved.uri;
    plan.resolvedDatabaseName = resolved.databaseName;
  } else if (mode !== "dry-run") {
    throw new SeedSafetyError("A MongoDB connection string is required. None was read from the environment.");
  }

  return plan;
}

export function assertLiveDatabase(actualName, expectedName) {
  const expected = assertApprovedDatabaseName(expectedName);
  const actual = String(actualName ?? "").trim();

  if (actual === FORBIDDEN_DATABASE) {
    throw new SeedSafetyError("Refusing to use scheduleDB.");
  }

  if (actual !== expected || !APPROVED.has(actual)) {
    throw new SeedSafetyError("The connected database does not match the approved target.");
  }

  return actual;
}

function publicPlan(plan, extra) {
  return {
    mode: plan.mode,
    databaseName: plan.databaseName,
    scenario: plan.scenario,
    resolvedDatabaseName: plan.resolvedDatabaseName,
    resetConfirmed: plan.resetConfirmed,
    ...extra,
  };
}

async function defaultConnect(uri) {
  const mongoose = (await import("mongoose")).default;
  await mongoose.connect(uri);

  return {
    get databaseName() {
      return mongoose.connection.db?.databaseName ?? mongoose.connection.name;
    },
    async listCollections() {
      const collections = await mongoose.connection.db.listCollections().toArray();
      return collections.map((collection) => collection.name);
    },
    async dropDatabase() {
      await mongoose.connection.dropDatabase();
    },
    async close() {
      await mongoose.disconnect();
    },
  };
}

export async function runUnifiedSeed(options = {}, deps = {}) {
  const env = deps.env ?? process.env;
  const plan = buildPlan(options, env);

  if (plan.mode === "dry-run") {
    return publicPlan(plan, { connected: false, wrote: false, dropped: false, collections: [] });
  }

  const connect = deps.connect ?? defaultConnect;
  let connection;

  try {
    connection = await connect(plan.uri);
    const actual = typeof connection.databaseName === "function"
      ? connection.databaseName()
      : connection.databaseName;

    assertLiveDatabase(actual, plan.databaseName);

    const collections = await connection.listCollections();

    if (plan.mode === "reset") {
      await connection.dropDatabase();
      return publicPlan(plan, { connected: true, wrote: true, dropped: true, collections: [] });
    }

    if (plan.mode === "integrity") {
      if (connect !== defaultConnect) {
        return publicPlan(plan, { connected: true, wrote: false, dropped: false, collections, integrity: null });
      }

      const { validateBaseline } = await import("./integrity.js");
      const integrity = await validateBaseline();
      return publicPlan(plan, { connected: true, wrote: false, dropped: false, collections, integrity });
    }

    if ((plan.mode === "init" || plan.mode === "scenario") && collections.length > 0) {
      throw new SeedSafetyError("Refusing to initialize a database that already contains collections.");
    }

    if (plan.mode === "init" && connect === defaultConnect) {
      const password = options.password ?? env.UNIFIED_SEED_PASSWORD;

      if (typeof password !== "string" || password.length < 8) {
        throw new SeedSafetyError("Set UNIFIED_SEED_PASSWORD to at least 8 characters. It is hashed before it is stored.");
      }

      const completed = [];

      try {
        const { installUnifiedFixtures } = await import("./install.js");
        const { applyBaselineSchedules } = await import("./applySchedules.js");
        const { expectedBaseline } = await import("./expectedBaseline.js");
        const installed = await installUnifiedFixtures(password);
        completed.push("catalogue, stakeholders, terms, records, advisors, offerings, slots, templates");
        await applyBaselineSchedules(installed);
        completed.push("normal schedules, advising schedules, preferences, opening balance");

        return publicPlan(plan, {
          connected: true,
          wrote: true,
          dropped: false,
          collections,
          counts: expectedBaseline().counts,
          partial: completed,
        });
      } catch (error) {
        error.partial = completed;
        throw error;
      }
    }

    return publicPlan(plan, { connected: true, wrote: false, dropped: false, collections });
  } finally {
    await connection?.close?.();
  }
}
