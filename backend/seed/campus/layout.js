/*
| The demo campus: a simplified redraw of the university map. Coordinates are map units on a 1000 x 720 canvas.
| Gates sit on the edge, buildings are drawn as blocks, and the roads are the edges of a walking network.
| Stair edges are shortcuts that can be walked but not used, so someone who cannot use steps sometimes takes the long way round.
*/
export const LAYOUT = {
  name: "GUC campus",
  width: 1000,
  height: 720,
  metersPerUnit: 0.6,

  gates: [
    { code: "1", name: "Gate 1 (main gate)", x: 320, y: 712, node: "g1", studentGate: true },
    { code: "11", name: "Gate 11 (parking)", x: 500, y: 712, node: "g11", studentGate: true },
    { code: "3", name: "Gate 3", x: 14, y: 300, node: "g3", studentGate: true },
    { code: "4", name: "Gate 4", x: 14, y: 190, node: "g4", studentGate: true },
    { code: "2", name: "Gate 2", x: 14, y: 430, node: "g2", studentGate: false, note: "Not in use" },
    { code: "5", name: "Gate 5", x: 14, y: 90, node: "g5", studentGate: false, note: "Not in use" },
    { code: "6", name: "Gate 6", x: 950, y: 14, node: "g6", studentGate: false, note: "Not in use" },
    { code: "7", name: "Gate 7", x: 986, y: 170, node: "g7", studentGate: false, note: "Visitors" },
    { code: "8", name: "Gate 8", x: 986, y: 300, node: "g8", studentGate: false, note: "Industrial entrance" },
    { code: "9", name: "Gate 9", x: 986, y: 430, node: "g9", studentGate: false, note: "Buses" },
    { code: "10", name: "Gate 10", x: 660, y: 712, node: "g10", studentGate: false, note: "Buses" },
  ],

  buildings: [
    { code: "EX", name: "Examination halls", kind: "exam", x: 110, y: 60, w: 170, h: 70, floors: 1, hasLift: false, entrances: [{ node: "exA", label: "Main door" }] },
    { code: "ADM", name: "Admission", kind: "support", x: 350, y: 60, w: 120, h: 60, floors: 1, hasLift: false, entrances: [{ node: "adm", label: "Main door" }] },
    { code: "SN", name: "Special needs area", kind: "support", x: 190, y: 175, w: 170, h: 45, floors: 1, hasLift: false, entrances: [{ node: "sn", label: "Step-free door" }] },
    { code: "C", name: "Building C", kind: "teaching", x: 90, y: 290, w: 190, h: 170, floors: 4, hasLift: true, entrances: [{ node: "cE", label: "East door" }, { node: "cN", label: "North door" }, { node: "cW", label: "West door (steps)" }, { node: "cS", label: "South door (steps)" }] },
    { code: "B", name: "Building B", kind: "teaching", x: 90, y: 490, w: 180, h: 130, floors: 4, hasLift: true, entrances: [{ node: "bE", label: "East door" }, { node: "bS", label: "South door" }, { node: "bW", label: "West door (steps)" }, { node: "bN", label: "North door (steps)" }] },
    { code: "D", name: "Building D", kind: "teaching", x: 400, y: 290, w: 180, h: 160, floors: 4, hasLift: true, entrances: [{ node: "dW", label: "West door" }, { node: "dS", label: "South door" }, { node: "dN", label: "North door" }] },
    { code: "PL", name: "Platform", kind: "other", x: 335, y: 295, w: 55, h: 70, floors: 1, hasLift: false, entrances: [{ node: "plS", label: "Step-free door" }] },
  ],

  nodes: [
    ["g1", 320, 712], ["g11", 500, 712], ["g10", 660, 712], ["g2", 14, 430], ["g3", 14, 300], ["g4", 14, 190], ["g5", 14, 90],
    ["g6", 950, 14], ["g7", 986, 170], ["g8", 986, 300], ["g9", 986, 430],
    ["pb1", 180, 650], ["pb2", 320, 650], ["pb3", 500, 650], ["pb4", 660, 650],
    ["w1", 50, 90], ["w2", 50, 190], ["w3", 50, 300], ["w4", 50, 375], ["w5", 50, 430], ["w6", 50, 545], ["w7", 50, 650],
    ["s2", 320, 545], ["s3", 320, 460], ["s4", 320, 375], ["s5", 320, 255], ["s6", 320, 160], ["s7", 320, 100],
    ["t1", 150, 150], ["t2", 230, 150], ["e1", 490, 200],
    ["exA", 195, 132], ["adm", 410, 130], ["sn", 275, 225],
    ["cE", 285, 375], ["cN", 190, 288], ["cW", 88, 375], ["cS", 190, 462],
    ["bE", 275, 545], ["bS", 180, 622], ["bW", 88, 545], ["bN", 180, 488],
    ["plS", 362, 368], ["dW", 398, 375], ["dS", 490, 452], ["dN", 490, 288],
  ].map(([key, x, y]) => ({ key, x, y })),

  edges: [
    ["g1", "pb2"], ["g11", "pb3"], ["g10", "pb4"], ["pb1", "pb2"], ["pb2", "pb3"], ["pb3", "pb4"],
    ["g5", "w1"], ["g4", "w2"], ["g3", "w3"], ["g2", "w5"],
    ["w1", "w2"], ["w2", "w3"], ["w3", "w4"], ["w4", "w5"], ["w5", "w6"], ["w6", "w7"], ["w7", "pb1"],
    ["pb2", "s2"], ["s2", "s3"], ["s3", "s4"], ["s4", "s5"], ["s5", "s6"], ["s6", "s7"],
    ["w2", "t1"], ["t1", "t2"], ["t2", "s6"], ["exA", "t2"], ["adm", "s6"], ["sn", "s5"], ["e1", "s6"], ["e1", "adm"],
    ["cE", "s4"], ["cN", "sn"], ["cW", "w4", true], ["cS", "s3", true], ["bN", "s2", true],
    ["bE", "s2"], ["bS", "pb1"], ["bW", "w6", true],
    ["plS", "s4"], ["dW", "s4"], ["dS", "pb3"], ["dN", "e1"],
  ].map(([a, b, stairs]) => ({ a, b, stairs: Boolean(stairs) })),
};

/*
| Where each room code that the timetable already uses sits on the campus. Rooms are demo data: the floor, the lift
| and the entrances are invented so that some rooms are easy to reach in a stepfree and some are not.
*/
export function placeRoom(code) {
  let m;
  if ((m = /^C(\d)\.(\d)(\d{2})$/.exec(code))) {
    const floor = Number(m[2]);
    return { building: "C", floor, kind: "Tutorial room", entrances: ["cE", "cN", "cW"], liftAccess: true, capacity: 30 };
  }
  if ((m = /^H(\d+)$/.exec(code))) {
    const n = Number(m[1]);
    if (n <= 5) return { building: "B", floor: 0, kind: "Lecture hall", entrances: ["bE", "bS", "bW"], liftAccess: true, capacity: 150 };
    if (n <= 11) return { building: "B", floor: 1, kind: "Lecture hall", entrances: n % 2 ? ["bW", "bE"] : ["bE", "bS"], liftAccess: n % 3 !== 0, capacity: 120 };
    if (n <= 15) return { building: "C", floor: n - 12 > 1 ? 1 : 0, kind: "Lecture hall", entrances: ["cE", "cN", "cW"], liftAccess: true, capacity: 120 };
    if (n <= 19) return { building: "D", floor: 0, kind: "Lecture hall", entrances: ["dW", "dS", "dN"], liftAccess: true, capacity: 140 };
    return { building: "D", floor: 2, kind: "Lecture hall", entrances: ["dW", "dS", "dN"], liftAccess: n % 2 === 0, capacity: 110 };
  }
  if ((m = /^LAB(\d+)$/.exec(code))) {
    const n = Number(m[1]);
    if (n <= 10) return { building: "D", floor: 1 + (n % 2), kind: "Lab", entrances: ["dW", "dS", "dN"], liftAccess: true, capacity: 30 };
    if (n <= 20) return { building: "C", floor: 2 + (n % 2), kind: "Lab", entrances: ["cE", "cN", "cW"], liftAccess: n % 4 !== 0, capacity: 30 };
    return { building: "B", floor: 1 + (n % 2), kind: "Lab", entrances: n % 2 ? ["bW", "bE"] : ["bE", "bS"], liftAccess: n % 3 !== 0, capacity: 30 };
  }
  if ((m = /^T(\d+)$/.exec(code))) {
    const n = Number(m[1]);
    const building = ["B", "C", "D"][n % 3];
    const floor = Math.floor(n / 3) % 4;
    const entrances = { B: n % 2 ? ["bW", "bE"] : ["bE", "bS"], C: ["cE", "cN", "cW"], D: ["dW", "dS", "dN"] }[building];
    // the old wing of B has no lift above the first floor
    const liftAccess = building === "B" && floor >= 2 && n % 2 ? false : building === "D" && floor === 3 ? false : true;
    return { building, floor, kind: "Tutorial room", entrances, liftAccess, capacity: 28 };
  }
  return null;
}

// The three halls of the examination building
export const EXAM_HALLS = [
  { code: "EH1", building: "EX", floor: 0, kind: "Exam hall", entrances: ["exA"], liftAccess: true, capacity: 300 },
  { code: "EH2", building: "EX", floor: 0, kind: "Exam hall", entrances: ["exA"], liftAccess: true, capacity: 240 },
  { code: "EH3", building: "EX", floor: 0, kind: "Exam hall", entrances: ["exA"], liftAccess: true, capacity: 200 },
];
