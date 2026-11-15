/*
 * Mariam Hassan's scheduling preferences for Winter 2026/2027.
 * The approved design records that preferences exist and that Mohamed can
 * read them. The values use only the fields and enums on SchedulingPreference.
 */

export const MARIAM_HASSAN_PREFERENCES = Object.freeze({
  studentId: "64-12346",
  termKey: "2026/2027:Winter",
  preferredDays: Object.freeze(["Sunday", "Monday"]),
  avoidedDays: Object.freeze(["Thursday"]),
  desiredDaysOff: Object.freeze(["Thursday"]),
  preferredTimeRanges: Object.freeze([Object.freeze({ start: "08:15", end: "11:30" })]),
  avoidedTimeRanges: Object.freeze([Object.freeze({ start: "15:45", end: "17:15" })]),
  preferredGroups: Object.freeze([1]),
  priorityOrder: Object.freeze([
    "desiredDaysOff",
    "preferredDays",
    "avoidedDays",
    "preferredTimeRanges",
    "avoidedTimeRanges",
    "preferredGroups",
  ]),
  note: "Prefers Sunday and Monday mornings, and Thursday off.",
});
