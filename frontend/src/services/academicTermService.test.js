import { test } from "node:test";
import assert from "node:assert/strict";

import { ACADEMIC_TERMS_PATH, academicTermLabel } from "./academicTermService.js";

test("schedule templates load terms from the existing terms API", () => {
  assert.equal(ACADEMIC_TERMS_PATH, "/terms");
});

test("a term label is its season and academic year", () => {
  assert.equal(
    academicTermLabel({ season: "Winter", academicYear: "2026/2027" }),
    "Winter 2026/2027"
  );
  assert.equal(
    academicTermLabel({ season: "Spring", academicYear: "2026/2027" }),
    "Spring 2026/2027"
  );
});
