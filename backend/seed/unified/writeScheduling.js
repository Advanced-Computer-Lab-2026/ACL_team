/*
 * Writes offerings, slots and templates only after the safety gate accepts
 * the resolved database. This module does not open a connection of its own
 * and it does not reset or drop a database.
 */

import { SeedSafetyError, assertLiveDatabase, buildPlan } from "./safety.js";
import { buildScheduling } from "./fixtures/scheduling.js";

const SCHEDULING_COLLECTIONS = new Set(["courseofferings", "slots", "scheduletemplates"]);

function collectionName(entry) {
  return String(typeof entry === "string" ? entry : entry?.name ?? "").toLowerCase();
}

function documents(scheduling) {
  return {
    offerings: scheduling.offerings.map((offering) => ({
      courseCode: offering.courseCode,
      termKey: offering.termKey,
      instructors: [...offering.instructors],
      eligibleGroups: offering.eligibleGroups.map((group) => ({ ...group })),
      published: offering.published,
    })),
    slots: scheduling.slots.map((slot) => ({
      key: slot.key,
      offeringKey: slot.offeringKey,
      courseCode: slot.courseCode,
      termKey: slot.termKey,
      type: slot.type,
      groupNumber: slot.groupNumber,
      ...(slot.lectureGroup ? { lectureGroup: slot.lectureGroup } : {}),
      day: slot.day,
      startTime: slot.startTime,
      endTime: slot.endTime,
      room: slot.room,
      maxCapacity: slot.maxCapacity,
      assignedCount: slot.assignedCount,
    })),
    templates: scheduling.templates.map((template) => ({
      key: template.key,
      termKey: template.termKey,
      major: template.major,
      semester: template.semester,
      groupNumber: template.groupNumber,
      tutorialNumber: template.tutorialNumber,
      slotKeys: [...template.slotKeys],
      published: template.published,
    })),
  };
}

export async function writeScheduling(options, deps = {}) {
  const env = deps.env ?? {};
  const plan = buildPlan({
    mode: options.mode,
    databaseName: options.databaseName,
    scenario: options.scenario,
    yes: options.yes,
    mongoUri: options.mongoUri,
  }, env);

  if (plan.mode !== "dry-run" && plan.mode !== "init") {
    throw new SeedSafetyError("Scheduling fixtures are written with --dry-run or --init. This module does not reset a database.");
  }

  const scheduling = buildScheduling();

  if (plan.mode === "dry-run") {
    return {
      mode: plan.mode,
      databaseName: plan.databaseName,
      wrote: false,
      dropped: false,
      counts: scheduling.counts,
    };
  }

  if (typeof deps.connect !== "function" || typeof deps.insert !== "function") {
    throw new SeedSafetyError("This checkpoint does not open a database connection.");
  }

  let connection;

  try {
    connection = await deps.connect(plan.uri);
    const actual = typeof connection.databaseName === "function"
      ? connection.databaseName()
      : connection.databaseName;

    assertLiveDatabase(actual, plan.databaseName);

    const collections = await connection.listCollections();
    const names = collections.map(collectionName);

    if (names.some((name) => SCHEDULING_COLLECTIONS.has(name))) {
      throw new SeedSafetyError("Refusing to write scheduling fixtures into a database that already has them.");
    }

    await deps.insert(connection, documents(scheduling));

    return {
      mode: plan.mode,
      databaseName: plan.databaseName,
      wrote: true,
      dropped: false,
      counts: scheduling.counts,
    };
  } finally {
    await connection?.close?.();
  }
}
