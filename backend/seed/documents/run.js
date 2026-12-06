import "dotenv/config";
import mongoose from "mongoose";

import DocumentEvent from "../../models/DocumentEvent.js";
import DocumentTemplate from "../../models/DocumentTemplate.js";
import DocumentType from "../../models/DocumentType.js";
import User from "../../models/User.js";
import { DOCUMENTS } from "./catalogue.js";

/*
| Adds the six official documents (feature 4) with their templates. Only what is missing is added, so it is safe
| to run again and it never overwrites what the Administrator changed.   npm run seed:documents
*/

mongoose.set("autoIndex", false);
await mongoose.connect(process.env.MONGO_URI ?? process.env.MONGODB_URI);
await Promise.all([DocumentType.syncIndexes(), DocumentTemplate.syncIndexes()]);

const admin = await User.findOne({ role: "administrator" });
let types = 0;
let templates = 0;

for (const d of DOCUMENTS) {
  const { template, ...config } = d;
  if (!(await DocumentTemplate.exists({ key: d.key }))) {
    await DocumentTemplate.create({ key: d.key, version: 1, title: template.title, body: template.body, createdBy: admin?._id });
    templates += 1;
  }
  if (!(await DocumentType.exists({ key: d.key }))) {
    await DocumentType.create({ ...config, templateKey: d.key, createdBy: admin?._id, updatedBy: admin?._id });
    await DocumentEvent.create({ eventType: "Document type created", actor: admin?._id, summary: `Created "${d.name}" from the starting catalogue.` });
    types += 1;
  }
}

console.log(`Added ${types} document types and ${templates} templates (${await DocumentType.countDocuments()} types in total).`);
await mongoose.disconnect();
