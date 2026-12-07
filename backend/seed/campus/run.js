import "dotenv/config";
import mongoose from "mongoose";

import CampusMap from "../../models/CampusMap.js";
import Room from "../../models/Room.js";
import Slot from "../../models/Slot.js";
import { EXAM_HALLS, LAYOUT, placeRoom } from "./layout.js";

/*
| Loads the demo campus: the map and its walking network, and a Room for every room code the timetable already uses.
| Safe to run again: it replaces the map and the rooms with the same content.
*/
await mongoose.connect(process.env.MONGODB_URI || process.env.MONGO_URI);

const buildings = LAYOUT.buildings;
await CampusMap.findOneAndUpdate({ name: LAYOUT.name }, { ...LAYOUT, buildings }, { upsert: true, returnDocument: "after", overwriteDiscriminatorKey: true });

const codes = [...new Set((await Slot.distinct("room")).map((r) => String(r).split(" (group")[0]))];
const unknown = [];
const rooms = [...EXAM_HALLS];
for (const code of codes) {
  const place = placeRoom(code);
  if (place) rooms.push({ code, ...place });
  else unknown.push(code);
}
await Room.deleteMany({});
await Room.insertMany(rooms);

const accessible = rooms.filter((r) => r.floor === 0 || r.liftAccess).length;
console.log(`Campus loaded: ${LAYOUT.gates.length} gates, ${LAYOUT.buildings.length} buildings, ${LAYOUT.edges.length} paths.`);
console.log(`${rooms.length} rooms (${accessible} wheelchair-accessible).${unknown.length ? ` Not placed: ${unknown.join(", ")}` : ""}`);
await mongoose.disconnect();
