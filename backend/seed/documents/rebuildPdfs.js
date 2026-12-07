import "dotenv/config";
import mongoose from "mongoose";

import { rebuildPdfs } from "../../services/documentIssueService.js";

await mongoose.connect(process.env.MONGODB_URI || process.env.MONGO_URI);
console.log(`Rebuilt ${await rebuildPdfs()} document PDF(s).`);
await mongoose.disconnect();
