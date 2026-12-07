/*
| Walking routes on the campus network (accessibility feature, step 1). Pure functions: no database, so the same
| rules are easy to test. A route is the shortest path over the network; for the step-free option the stair edges are left
| out, a room with no lift above the ground floor is refused, and a lift adds its waiting time.
*/

export const SPEED = { walk: 1.35, stepfree: 0.9 }; // metres per second
const LIFT_WAIT_SECONDS = 60;
const LIFT_PER_FLOOR_SECONDS = 15;
const INDOOR_BASE_METERS = 25;
const INDOOR_PER_FLOOR_METERS = 12;

const distance = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);

function adjacency(map, mode) {
  const at = new Map(map.nodes.map((n) => [n.key, n]));
  const adj = new Map(map.nodes.map((n) => [n.key, []]));
  for (const e of map.edges) {
    if (mode === "stepfree" && e.stairs) continue;
    const a = at.get(e.a);
    const b = at.get(e.b);
    if (!a || !b) continue;
    const meters = distance(a, b) * map.metersPerUnit;
    adj.get(e.a).push({ to: e.b, meters });
    adj.get(e.b).push({ to: e.a, meters });
  }
  return { adj, at };
}

// Shortest distances from several possible starting nodes at once
function dijkstra(adj, starts) {
  const dist = new Map();
  const prev = new Map();
  const open = new Set();
  for (const s of starts) {
    dist.set(s, 0);
    open.add(s);
  }
  while (open.size) {
    let current = null;
    for (const k of open) if (current === null || dist.get(k) < dist.get(current)) current = k;
    open.delete(current);
    for (const { to, meters } of adj.get(current) ?? []) {
      const d = dist.get(current) + meters;
      if (!dist.has(to) || d < dist.get(to)) {
        dist.set(to, d);
        prev.set(to, current);
        open.add(to);
      }
    }
  }
  return { dist, prev };
}

// "gate:1", "building:C" or "room:H14" -> where it is, which network nodes reach it, and what is inside
export function resolvePlace(map, rooms, ref) {
  const [kind, id] = String(ref ?? "").split(":");
  if (kind === "gate") {
    const g = map.gates.find((x) => x.code === id);
    return g ? { kind, label: g.name, nodes: [g.node], x: g.x, y: g.y, floor: 0, liftAccess: true, indoorMeters: 0 } : null;
  }
  if (kind === "building") {
    const b = map.buildings.find((x) => x.code === id);
    return b ? { kind, label: b.name, nodes: b.entrances.map((e) => e.node), x: b.x + b.w / 2, y: b.y + b.h / 2, floor: 0, liftAccess: true, indoorMeters: 0 } : null;
  }
  if (kind === "room") {
    const r = rooms.find((x) => x.code === id);
    const b = r && map.buildings.find((x) => x.code === r.building);
    if (!r || !b) return null;
    return { kind, label: `${r.code} (${b.name}${r.floor ? `, floor ${r.floor}` : ""})`, nodes: r.entrances, x: b.x + b.w / 2, y: b.y + b.h / 2, floor: r.floor, liftAccess: r.liftAccess || r.floor === 0, indoorMeters: INDOOR_BASE_METERS + INDOOR_PER_FLOOR_METERS * r.floor, room: r };
  }
  return null;
}

const label = (map, nodeKey) => {
  for (const b of map.buildings) {
    const e = b.entrances.find((x) => x.node === nodeKey);
    if (e) return `${b.name}, ${e.label.toLowerCase()}`;
  }
  const g = map.gates.find((x) => x.node === nodeKey);
  return g ? g.name : nodeKey;
};

export function findRoute(map, rooms, fromRef, toRef, mode = "walk") {
  const from = resolvePlace(map, rooms, fromRef);
  const to = resolvePlace(map, rooms, toRef);
  if (!from || !to) return { ok: false, mode, reason: "One of the two places is not on the map." };
  const stepfree = mode === "stepfree";

  if (stepfree && to.floor > 0 && !to.liftAccess) return { ok: false, mode, reason: `No lift reaches floor ${to.floor} where ${to.room.code} is.` };

  if (stepfree && from.floor > 0 && !from.liftAccess) return { ok: false, mode, reason: `No lift reaches floor ${from.floor} where ${from.room.code} is.` };

  const { adj, at } = adjacency(map, mode);
  const { dist, prev } = dijkstra(adj, from.nodes);
  let best = null;
  for (const n of to.nodes) if (dist.has(n) && (best === null || dist.get(n) < dist.get(best))) best = n;
  if (best === null) return { ok: false, mode, reason: stepfree ? "There is no step-free way to get there." : "There is no way to get there." };

  const path = [best];
  while (prev.has(path[0])) path.unshift(prev.get(path[0]));
  const outdoorMeters = dist.get(best);
  const lift = to.floor > 0 && stepfree;
  const liftSeconds = (lift ? LIFT_WAIT_SECONDS + LIFT_PER_FLOOR_SECONDS * to.floor : 0) + (from.floor > 0 && stepfree ? LIFT_WAIT_SECONDS + LIFT_PER_FLOOR_SECONDS * from.floor : 0);
  const meters = outdoorMeters + to.indoorMeters + from.indoorMeters;
  const seconds = Math.round(meters / SPEED[mode] + liftSeconds);

  const steps = [{ text: `Start at ${from.label}.` }, { text: `Walk ${Math.round(outdoorMeters)} m to ${label(map, best)}.` }];
  if (to.floor > 0) steps.push({ text: lift ? `Take the lift to floor ${to.floor} (about ${Math.round(liftSeconds)} s with the wait).` : `Go up to floor ${to.floor}.` });
  steps.push({ text: `Arrive at ${to.label}.` });

  return { ok: true, mode, meters: Math.round(meters), outdoorMeters: Math.round(outdoorMeters), seconds, minutes: Math.max(1, Math.round(seconds / 60)), points: path.map((k) => ({ x: at.get(k).x, y: at.get(k).y })), entrance: best, steps };
}
