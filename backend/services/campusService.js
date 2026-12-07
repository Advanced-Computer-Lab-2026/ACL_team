import CampusMap from "../models/CampusMap.js";
import Room from "../models/Room.js";
import { findRoute } from "./campusRouting.js";

export class CampusError extends Error {
  constructor(status, code, message) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

const NAME = "GUC campus";

async function load() {
  const [map, rooms] = await Promise.all([CampusMap.findOne({ name: NAME }).lean(), Room.find().sort({ code: 1 }).lean()]);
  if (!map) throw new CampusError(404, "NO_MAP", "The campus map has not been loaded yet. Run: npm run seed:campus");
  return { map, rooms };
}

const roomView = (r) => ({ code: r.code, building: r.building, floor: r.floor, kind: r.kind, liftAccess: r.liftAccess || r.floor === 0, accessible: r.floor === 0 || r.liftAccess, capacity: r.capacity ?? null });

// Everything the map page needs to draw the campus
export async function getCampus() {
  const { map, rooms } = await load();
  return {
    width: map.width,
    height: map.height,
    metersPerUnit: map.metersPerUnit,
    gates: map.gates,
    buildings: map.buildings,
    nodes: map.nodes,
    edges: map.edges,
    rooms: rooms.map(roomView),
  };
}

// The same trip on foot and in a wheelchair, so the difference can be seen
export async function compareRoutes(from, to) {
  const { map, rooms } = await load();
  const walk = findRoute(map, rooms, from, to, "walk");
  const wheelchair = findRoute(map, rooms, from, to, "wheelchair");
  if (!walk.ok && walk.reason === "One of the two places is not on the map.") throw new CampusError(400, "UNKNOWN_PLACE", walk.reason);
  return { walk, wheelchair };
}
