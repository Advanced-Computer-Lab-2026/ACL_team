import { buildFoundation } from "./fixtures/foundation.js";
import { buildScheduling } from "./fixtures/scheduling.js";
import { buildSchedulePlan } from "./fixtures/schedules.js";

export function expectedBaseline() {
  const foundation = buildFoundation();
  const scheduling = buildScheduling(foundation);
  const schedules = buildSchedulePlan(foundation, scheduling);

  return {
    foundation,
    scheduling,
    schedules,
    counts: {
      users: foundation.counts.users,
      courses: foundation.counts.courses,
      terms: foundation.counts.terms,
      records: foundation.counts.records,
      offerings: scheduling.counts.offerings,
      slots: scheduling.counts.slots,
      templates: scheduling.counts.templates,
      schedules: schedules.counts.schedules,
      preferences: schedules.counts.preferences,
      walletTransactions: 1,
      // one per normal student's assigned group, plus the ready-for-review notice sent when Salma's schedule is marked ready (Req 117)
      notifications: schedules.normal.length + 1,
    },
  };
}
