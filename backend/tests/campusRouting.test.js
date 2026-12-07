import assert from "node:assert/strict";
import test from "node:test";

import { findRoute } from "../services/campusRouting.js";
import { LAYOUT, placeRoom } from "../seed/campus/layout.js";

const rooms = [{ code: "G1", ...placeRoom("C1.101") }, { code: "H14", ...placeRoom("H14") }, { code: "T5", ...placeRoom("T5") }].filter((r) => r.building);
const map = LAYOUT;

test("walking route from a student gate to a building exists", () => {
  const r = findRoute(map, rooms, "gate:1", "building:C", "walk");
  assert.equal(r.ok, true);
  assert.ok(r.meters > 0 && r.points.length >= 2);
});

test("wheelchair route is never shorter than the walking route", () => {
  for (const g of ["1", "3", "4", "11"]) for (const b of ["C", "B", "D", "EX"]) {
    const w = findRoute(map, rooms, `gate:${g}`, `building:${b}`, "walk");
    const c = findRoute(map, rooms, `gate:${g}`, `building:${b}`, "wheelchair");
    if (w.ok && c.ok) assert.ok(c.meters >= w.meters, `${g}->${b}`);
  }
});

test("an unknown place is reported, not thrown", () => {
  assert.equal(findRoute(map, rooms, "gate:1", "room:NOPE", "walk").ok, false);
});

test("a room above ground floor without a lift refuses wheelchair", () => {
  const upper = { code: "X1", building: "C", floor: 3, entrances: ["cS"], liftAccess: false };
  const r = findRoute(map, [upper], "gate:1", "room:X1", "wheelchair");
  assert.equal(r.ok, false);
  assert.equal(findRoute(map, [upper], "gate:1", "room:X1", "walk").ok, true);
});
