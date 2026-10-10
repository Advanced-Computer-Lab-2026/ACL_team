import { test } from "node:test";
import assert from "node:assert/strict";

import { cairoDateString, parseCairoDate } from "../utils/cairoTime.js";

test("a date-only value starts at 00:00 Cairo time, not at midnight UTC", () => {
  // Cairo is UTC+3 in October (daylight saving) and UTC+2 in winter
  assert.equal(parseCairoDate("2026-10-11").toISOString(), "2026-10-10T21:00:00.000Z");
  assert.equal(parseCairoDate("2027-01-31").toISOString(), "2027-01-30T22:00:00.000Z");
});

test("an end date or deadline is the last moment of that Cairo day", () => {
  assert.equal(parseCairoDate("2026-10-11", { endOfDay: true }).toISOString(), "2026-10-11T20:59:59.999Z");
  assert.equal(parseCairoDate("2027-01-31", { endOfDay: true }).toISOString(), "2027-01-31T21:59:59.999Z");
  // Month and year rollover
  assert.equal(parseCairoDate("2026-12-31", { endOfDay: true }).toISOString(), "2026-12-31T21:59:59.999Z");
});

test("a term starting on the 11th has started once it is the 11th in Cairo", () => {
  const start = parseCairoDate("2026-10-11");
  const elevenPastMidnightInCairo = new Date("2026-10-10T21:10:00.000Z"); // 00:10 Cairo, 11 Oct
  const lateOnTheTenth = new Date("2026-10-10T20:50:00.000Z"); // 23:50 Cairo, 10 Oct

  assert.ok(start <= elevenPastMidnightInCairo);
  assert.ok(start > lateOnTheTenth);
});

test("the Cairo day of an instant round-trips for starts and ends", () => {
  for (const day of ["2026-10-11", "2027-01-31", "2026-12-31", "2027-06-30"]) {
    assert.equal(cairoDateString(parseCairoDate(day)), day);
    assert.equal(cairoDateString(parseCairoDate(day, { endOfDay: true })), day);
  }
});

test("a full timestamp or a Date is used exactly as given", () => {
  assert.equal(parseCairoDate("2026-10-11T05:00:00.000Z").toISOString(), "2026-10-11T05:00:00.000Z");

  const date = new Date("2026-10-11T05:00:00.000Z");
  assert.equal(parseCairoDate(date), date);
});
