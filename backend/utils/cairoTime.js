/*
| The university is in Cairo, so a term date such as "11 October" means that
| calendar day in Cairo time, not in UTC. Date-only values used to be saved as
| midnight UTC, which is 02:00 or 03:00 in Cairo, so a term "starting on the
| 11th" did not start until three in the morning.
|
|   parseCairoDate("2026-10-11")                       -> 00:00 Cairo on 11 Oct (start of the day)
|   parseCairoDate("2026-10-11", { endOfDay: true })    -> 23:59:59.999 Cairo on 11 Oct
|   cairoDateString(any instant)                        -> "YYYY-MM-DD" in Cairo
|
| Anything that is not a plain "YYYY-MM-DD" (a full ISO timestamp, a Date) is
| used exactly as given, so callers that already send exact instants are not
| changed.
*/

export const CAIRO = "Africa/Cairo";

const formatter = new Intl.DateTimeFormat("en-US", {
  timeZone: CAIRO,
  hourCycle: "h23",
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
  hour: "2-digit",
  minute: "2-digit",
  second: "2-digit",
});

// Cairo's offset from UTC (in ms) at an instant. It changes with daylight saving time.
function cairoOffset(ms) {
  const parts = Object.fromEntries(formatter.formatToParts(new Date(ms)).map((p) => [p.type, p.value]));
  const asIfUtc = Date.UTC(+parts.year, +parts.month - 1, +parts.day, +parts.hour, +parts.minute, +parts.second);

  return asIfUtc - Math.floor(ms / 1000) * 1000;
}

// The instant it is 00:00 in Cairo on this calendar day
function cairoMidnight(year, month, day) {
  const guess = Date.UTC(year, month - 1, day);
  const first = guess - cairoOffset(guess);

  // Re-check the offset at that instant, in case daylight saving changes on this day
  return new Date(guess - cairoOffset(first));
}

export function parseCairoDate(value, { endOfDay = false } = {}) {
  if (value instanceof Date) return value;

  if (typeof value === "string" && /^\d{4}-\d{2}-\d{2}$/.test(value.trim())) {
    const [year, month, day] = value.trim().split("-").map(Number);

    return endOfDay
      ? new Date(cairoMidnight(year, month, day + 1).getTime() - 1)
      : cairoMidnight(year, month, day);
  }

  return new Date(value);
}

// "YYYY-MM-DD" for the Cairo calendar day an instant falls on
export function cairoDateString(value) {
  return new Date(value).toLocaleDateString("en-CA", { timeZone: CAIRO });
}
