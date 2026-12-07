import mongoose from "mongoose";

/*
| The university campus as a drawn map plus a walking network (accessibility feature, step 1).
| Everything is in map units on a width x height canvas; metersPerUnit turns a distance on the map into real metres.
| The walking network is made of nodes (gates, entrances, road corners) joined by edges. An edge marked `stairs`
| can be used on foot but not in a wheelchair, which is how "the long way round" appears for a wheelchair user.
*/
const point = { x: { type: Number, required: true }, y: { type: Number, required: true } };

const campusMapSchema = new mongoose.Schema(
  {
    name: { type: String, required: true, unique: true },
    width: { type: Number, required: true },
    height: { type: Number, required: true },
    metersPerUnit: { type: Number, required: true, min: 0.01 },
    gates: [
      {
        _id: false,
        code: { type: String, required: true },
        name: { type: String, required: true },
        ...point,
        // node of the walking network where this gate opens
        node: { type: String, required: true },
        // Students may choose it as their entry gate; the others are shown but closed to students
        studentGate: { type: Boolean, default: false },
        note: { type: String, default: "" },
      },
    ],
    buildings: [
      {
        _id: false,
        code: { type: String, required: true },
        name: { type: String, required: true },
        kind: { type: String, enum: ["teaching", "exam", "support", "other"], default: "teaching" },
        ...point,
        w: { type: Number, required: true },
        h: { type: Number, required: true },
        // every door of the building, each a node of the walking network
        entrances: [{ _id: false, node: { type: String, required: true }, label: { type: String, default: "" } }],
        hasLift: { type: Boolean, default: false },
        floors: { type: Number, default: 1 },
      },
    ],
    nodes: [{ _id: false, key: { type: String, required: true }, ...point }],
    edges: [{ _id: false, a: { type: String, required: true }, b: { type: String, required: true }, stairs: { type: Boolean, default: false }, label: { type: String, default: "" } }],
  },
  { timestamps: true },
);

export default mongoose.model("CampusMap", campusMapSchema);
