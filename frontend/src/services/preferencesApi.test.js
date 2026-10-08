import { test } from "node:test";
import assert from "node:assert/strict";
import { normalize } from "./preferencesApi.js";

test("a staff preference response with _id is not treated as empty", () => {
  const updatedAt = "2026-10-06T16:38:00.000Z";
  const result = normalize({
    student: {
      id: "6aba576fdd73e04d961e4857",
      fullName: "Salma Adel",
      studentId: "64-12350",
    },
    submitted: true,
    preferences: {
      _id: "pref123",
      preferredDays: ["Sunday"],
      avoidedDays: [],
      desiredDaysOff: [],
      preferredTimeRanges: [],
      avoidedTimeRanges: [],
      preferredGroups: [],
      priorityOrder: ["preferredDays"],
      note: "Mornings when possible",
      lastUpdatedAt: updatedAt,
      updatedAt,
    },
  });

  assert.ok(result.preferences);
  assert.equal(result.preferences._id, "pref123");
  assert.deepEqual(result.preferences.priorityOrder, ["preferredDays"]);
  assert.equal(result.preferences.updatedAt, updatedAt);
  assert.equal(result.student.studentId, "64-12350");
});

test("a null preferences payload stays the empty state", () => {
  const result = normalize({
    student: {
      id: "student1",
      fullName: "Youssef Samir",
      studentId: "64-12349",
    },
    submitted: false,
    preferences: null,
  });

  assert.equal(result.preferences, null);
  assert.equal(result.student.fullName, "Youssef Samir");
});
