export const DAYS = ["Saturday", "Sunday", "Monday", "Tuesday", "Wednesday", "Thursday"];

// Keys match the backend SchedulingPreference model exactly
export const TYPES = {
  preferredDays: "Preferred days",
  avoidedDays: "Avoided days",
  desiredDaysOff: "Desired days off",
  preferredTimeRanges: "Preferred time ranges",
  avoidedTimeRanges: "Avoided time ranges",
  preferredGroups: "Preferred groups",
};
export const TYPE_KEYS = Object.keys(TYPES);

export const EMPTY_PREFS = {
  preferredDays: [], avoidedDays: [], desiredDaysOff: [],
  preferredTimeRanges: [], avoidedTimeRanges: [], preferredGroups: [],
  priorityOrder: [], note: "",
};

export const withDefaults = (p) => ({ ...EMPTY_PREFS, ...(p || {}) });
export const usedTypes = (p) => TYPE_KEYS.filter((t) => p[t]?.length > 0);

// Ranked types that actually have content: saved order first, then any others
export function rankedTypes(p) {
  const used = usedTypes(p);
  const saved = (p.priorityOrder || []).filter((t) => used.includes(t));
  return [...saved, ...used.filter((t) => !saved.includes(t))];
}

export function valuesFor(type, p) {
  return (p[type] || []).map((v) =>
    type.endsWith("TimeRanges") ? `${v.start} to ${v.end}` : type === "preferredGroups" ? `Group ${v}` : v
  );
}

export const formatDateTime = (iso) =>
  iso ? new Date(iso).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" }) : "";

// Which of the 3 day lists a day is in ("" if none)
export function dayChoice(p, day) {
  if (p.preferredDays.includes(day)) return "preferredDays";
  if (p.avoidedDays.includes(day)) return "avoidedDays";
  if (p.desiredDaysOff.includes(day)) return "desiredDaysOff";
  return "";
}

// A day can only be in one list, so contradictions are impossible
export function setDayChoice(p, day, choice) {
  const next = { ...p };
  for (const k of ["preferredDays", "avoidedDays", "desiredDaysOff"]) {
    next[k] = p[k].filter((d) => d !== day);
  }
  if (choice) next[choice] = [...next[choice], day];
  return next;
}