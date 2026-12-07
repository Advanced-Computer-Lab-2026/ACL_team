import mongoose from "mongoose";

// A named counter that only goes up, used for request numbers
const documentCounterSchema = new mongoose.Schema({
  name: { type: String, required: true, unique: true },
  seq: { type: Number, default: 0 },
});

export default mongoose.model("DocumentCounter", documentCounterSchema);
