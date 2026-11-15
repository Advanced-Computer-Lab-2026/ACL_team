import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

import {
  APPROVED_DATABASES,
  SCENARIO_DATABASES,
  SeedSafetyError,
  assertApprovedDatabaseName,
  buildPlan,
  parseArgs,
  readDatabaseName,
  resolveTargetUri,
  runUnifiedSeed,
} from "../seed/unified/safety.js";

const SOURCE_URI = "mongodb://user:s3cret-password@localhost:27017/scheduleDB?retryWrites=true";
const SRV_URI = "mongodb+srv://user:s3cret-password@cluster.example.net/scheduleDB?retryWrites=true&w=majority";
const ENV_FILE = fileURLToPath(new URL("../.env", import.meta.url));

function fakeConnection(databaseName, collections = []) {
  return {
    databaseName,
    collections: [...collections],
    dropped: false,
    closed: false,
    async listCollections() {
      return this.collections;
    },
    async dropDatabase() {
      this.dropped = true;
      this.collections = [];
    },
    async close() {
      this.closed = true;
    },
  };
}

function connector(connection) {
  const calls = [];

  return {
    calls,
    connection,
    async connect(uri) {
      calls.push(uri);
      return connection;
    },
  };
}

test("scheduleDB is rejected before a connection is opened", async () => {
  const gate = connector(fakeConnection("scheduleDB"));

  await assert.rejects(
    () => runUnifiedSeed(
      { mode: "init", databaseName: "scheduleDB", mongoUri: SOURCE_URI },
      { connect: gate.connect, env: {} }
    ),
    (error) => error instanceof SeedSafetyError && error.message === "Refusing to use scheduleDB."
  );
  assert.equal(gate.calls.length, 0);
  assert.equal(errorText(() => assertApprovedDatabaseName("scheduleDB")).includes("s3cret-password"), false);
});

test("an arbitrary database name is rejected", async () => {
  const gate = connector(fakeConnection("production"));

  await assert.rejects(
    () => runUnifiedSeed(
      { mode: "reset", databaseName: "production", yes: true, mongoUri: SOURCE_URI },
      { connect: gate.connect, env: {} }
    ),
    (error) => error instanceof SeedSafetyError
      && error.message === "Refusing to use a database outside the approved development list."
  );
  assert.equal(gate.calls.length, 0);
});

test("every approved database name is accepted by the allowlist", () => {
  for (const name of APPROVED_DATABASES) {
    assert.equal(assertApprovedDatabaseName(name), name);
  }

  for (const name of Object.values(SCENARIO_DATABASES)) {
    assert.equal(APPROVED_DATABASES.includes(name), true);
  }
});

test("reset without confirmation does not connect or drop", async () => {
  const connection = fakeConnection("scheduleDB_v2");
  const gate = connector(connection);

  await assert.rejects(
    () => runUnifiedSeed(
      { mode: "reset", databaseName: "scheduleDB_v2", mongoUri: SOURCE_URI },
      { connect: gate.connect, env: {} }
    ),
    (error) => error instanceof SeedSafetyError
      && error.message === "Refusing to reset without confirmation. Pass --yes or set UNIFIED_SEED_RESET=confirm."
  );
  assert.equal(gate.calls.length, 0);
  assert.equal(connection.dropped, false);
});

test("a dry run validates the resolved database and writes nothing", async () => {
  const connection = fakeConnection("scheduleDB_v2");
  const gate = connector(connection);
  const env = { MONGO_URI: SOURCE_URI };

  const result = await runUnifiedSeed(
    { mode: "dry-run", databaseName: "scheduleDB_v2" },
    { connect: gate.connect, env }
  );

  assert.equal(result.connected, false);
  assert.equal(result.wrote, false);
  assert.equal(result.dropped, false);
  assert.equal(result.resolvedDatabaseName, "scheduleDB_v2");
  assert.equal(gate.calls.length, 0);
  assert.equal(connection.dropped, false);
  assert.equal(env.MONGO_URI, SOURCE_URI);
});

test("the resolved connection database is checked before a write", async () => {
  const srv = resolveTargetUri(SRV_URI, "scheduleDB_v2_wallet");
  assert.equal(readDatabaseName(srv.uri), "scheduleDB_v2_wallet");
  assert.equal(srv.uri.includes("s3cret-password"), true);
  assert.equal(readDatabaseName(resolveTargetUri(SOURCE_URI, "scheduleDB_v2").uri), "scheduleDB_v2");

  const wrong = fakeConnection("scheduleDB");
  const gate = connector(wrong);

  await assert.rejects(
    () => runUnifiedSeed(
      { mode: "reset", databaseName: "scheduleDB_v2", yes: true, mongoUri: SOURCE_URI },
      { connect: gate.connect, env: {} }
    ),
    (error) => error instanceof SeedSafetyError && error.message === "Refusing to use scheduleDB."
  );
  assert.equal(readDatabaseName(gate.calls[0]), "scheduleDB_v2");
  assert.equal(wrong.dropped, false);
  assert.equal(wrong.closed, true);

  const otherApproved = fakeConnection("scheduleDB_v2_wallet");
  const otherGate = connector(otherApproved);
  await assert.rejects(
    () => runUnifiedSeed(
      { mode: "init", databaseName: "scheduleDB_v2", mongoUri: SOURCE_URI },
      { connect: otherGate.connect, env: {} }
    ),
    (error) => error instanceof SeedSafetyError
      && error.message === "The connected database does not match the approved target."
  );
  assert.equal(otherApproved.dropped, false);
});

test("confirmed reset drops only after the live database name matches", async () => {
  const connection = fakeConnection("scheduleDB_v2", ["courses"]);
  const gate = connector(connection);

  const result = await runUnifiedSeed(
    { mode: "reset", databaseName: "scheduleDB_v2", mongoUri: SOURCE_URI },
    { connect: gate.connect, env: { UNIFIED_SEED_RESET: "confirm" } }
  );

  assert.equal(result.dropped, true);
  assert.equal(result.wrote, true);
  assert.equal(connection.dropped, true);
  assert.equal(connection.closed, true);
  assert.equal(readDatabaseName(gate.calls[0]), "scheduleDB_v2");
  assert.equal(gate.calls[0].includes("/scheduleDB?"), false);
});

test("initialization refuses a non-empty database without dropping it", async () => {
  const connection = fakeConnection("scheduleDB_v2", ["users"]);
  const gate = connector(connection);

  await assert.rejects(
    () => runUnifiedSeed(
      { mode: "init", databaseName: "scheduleDB_v2", yes: true, mongoUri: SOURCE_URI },
      { connect: gate.connect, env: {} }
    ),
    (error) => error instanceof SeedSafetyError
      && error.message === "Refusing to initialize a database that already contains collections."
  );
  assert.equal(connection.dropped, false);
  assert.deepEqual(connection.collections, ["users"]);
});

test("scenario mode uses only the matching approved database", async () => {
  const connection = fakeConnection("scheduleDB_v2_advisors");
  const gate = connector(connection);
  const result = await runUnifiedSeed(
    { mode: "scenario", scenario: "advisors", mongoUri: SOURCE_URI },
    { connect: gate.connect, env: {} }
  );

  assert.equal(result.databaseName, "scheduleDB_v2_advisors");
  assert.equal(result.wrote, false);
  assert.equal(result.dropped, false);
  assert.equal(readDatabaseName(gate.calls[0]), "scheduleDB_v2_advisors");

  await assert.rejects(
    async () => buildPlan({ mode: "scenario", scenario: "production", mongoUri: SOURCE_URI }, {}),
    (error) => error instanceof SeedSafetyError
      && error.message === "Refusing to use a scenario outside the approved development list."
  );
  await assert.rejects(
    async () => buildPlan({
      mode: "scenario",
      scenario: "wallet",
      databaseName: "scheduleDB_v2",
      mongoUri: SOURCE_URI,
    }, {}),
    (error) => error instanceof SeedSafetyError
      && error.message === "The requested database does not match the selected scenario."
  );
});

test("the safety runner preserves the environment it was given", async () => {
  const existed = existsSync(ENV_FILE);
  const beforeFile = existed ? readFileSync(ENV_FILE, "utf8") : null;
  const beforeUri = process.env.MONGO_URI;
  const env = { MONGO_URI: SOURCE_URI, UNIFIED_SEED_DATABASE: "scheduleDB_v2" };

  await runUnifiedSeed({ mode: "dry-run" }, { env, connect: () => { throw new Error("connect called"); } });

  assert.equal(env.MONGO_URI, SOURCE_URI);
  assert.equal(env.UNIFIED_SEED_DATABASE, "scheduleDB_v2");
  assert.equal(process.env.MONGO_URI, beforeUri);
  assert.equal(existsSync(ENV_FILE), existed);
  if (existed) {
    assert.equal(readFileSync(ENV_FILE, "utf8"), beforeFile);
  }
});

test("the command parser accepts one mode and requires a database", () => {
  assert.equal(parseArgs(["--dry-run", "--database", "scheduleDB_v2"]).mode, "dry-run");
  assert.equal(parseArgs(["--scenario", "wallet"]).scenario, "wallet");
  assert.equal(parseArgs(["--reset", "--yes"]).yes, true);

  assert.throws(
    () => parseArgs(["--init", "--reset"]),
    (error) => error instanceof SeedSafetyError
  );
  assert.throws(
    () => buildPlan(parseArgs(["--dry-run"]), {}),
    (error) => error instanceof SeedSafetyError
      && error.message === "Set --database to an approved name. The seed does not choose a database on its own."
  );
});

function errorText(fn) {
  try {
    fn();
    return "";
  } catch (error) {
    return String(error.message);
  }
}
