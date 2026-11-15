/*
 * Describes the schedule plan after the safety gate accepts the database.
 * It does not insert schedules. Those rows are created by the application
 * services, which the test harness runs against an in-memory database.
 */

import { SeedSafetyError, buildPlan } from "./safety.js";
import { buildFoundation } from "./fixtures/foundation.js";
import { buildScheduling } from "./fixtures/scheduling.js";
import { buildSchedulePlan } from "./fixtures/schedules.js";

export async function writeSchedules(options, deps = {}) {
  const env = deps.env ?? {};
  const plan = buildPlan({
    mode: options.mode,
    databaseName: options.databaseName,
    scenario: options.scenario,
    yes: options.yes,
    mongoUri: options.mongoUri,
  }, env);

  if (plan.mode !== "dry-run") {
    throw new SeedSafetyError(
      "Schedules are created through the application services. This module does not insert them and does not open a database connection."
    );
  }

  const foundation = buildFoundation();
  const scheduling = buildScheduling(foundation);
  const schedules = buildSchedulePlan(foundation, scheduling);

  return {
    mode: plan.mode,
    databaseName: plan.databaseName,
    wrote: false,
    dropped: false,
    counts: schedules.counts,
  };
}
