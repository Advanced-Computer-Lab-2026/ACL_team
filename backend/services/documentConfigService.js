import DocumentEvent from "../models/DocumentEvent.js";
import DocumentTemplate, { PLACEHOLDERS } from "../models/DocumentTemplate.js";
import DocumentType, { APPROVER_ROLES, DISCLOSURE_FIELDS, ELIGIBILITY_RULES, LANGUAGES } from "../models/DocumentType.js";

/*
| Feature 4, step 1: the Administrator configures the document types and the templates they use.
| Nothing here issues a document. It decides how documents WILL be issued, and every change is recorded.
*/

export class DocumentError extends Error {
  constructor(status, code, message) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

const fail = (code, message, status = 400) => {
  throw new DocumentError(status, code, message);
};

const idOf = (value) => String(value?._id ?? value ?? "");
const slug = (text) => String(text ?? "").toLowerCase().trim().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 60);
const TOKEN = /\{\{\s*([A-Za-z0-9_]+)\s*\}\}/g;

export const placeholdersIn = (text) => [...new Set([...String(text ?? "").matchAll(TOKEN)].map((m) => m[1]))];

const log = (user, eventType, summary, documentType, metadata) =>
  DocumentEvent.create({ documentType: documentType?._id ?? documentType, eventType, actor: user?._id, summary, metadata });

/* ---------------------------------------------------------------------------------------- meta */

// What the form may offer: the rules, the approvers and the placeholders that exist
export function configMeta() {
  return {
    eligibilityRules: Object.entries(ELIGIBILITY_RULES).map(([key, r]) => ({ key, ...r })),
    approverRoles: APPROVER_ROLES,
    languages: LANGUAGES,
    disclosureFields: Object.entries(DISCLOSURE_FIELDS).map(([key, label]) => ({ key, label })),
    placeholders: Object.entries(PLACEHOLDERS).map(([key, p]) => ({ key, label: p.label, sample: p.sample, needsRule: p.needsRule ?? null, needsApprover: p.needsApprover ?? null })),
  };
}

/* ------------------------------------------------------------------------------------- checks */

// A template may only use data the document type guarantees: e.g. {{gpa}} needs graded courses to exist
function templateProblems(template, type) {
  const problems = [];
  for (const name of placeholdersIn(`${template.title} ${template.body}`)) {
    const p = PLACEHOLDERS[name];
    if (!p) continue;
    if (p.needsRule && !type.eligibility.includes(p.needsRule)) problems.push(`{{${name}}} needs the rule "${ELIGIBILITY_RULES[p.needsRule].label}" on "${type.name}"`);
    if (p.needsApprover && !type.approvalFlow.includes(p.needsApprover)) problems.push(`{{${name}}} is written by the ${p.needsApprover}, so "${type.name}" needs the ${p.needsApprover} in its approvals`);
  }
  return problems;
}

function checkTemplateText({ title, body }) {
  if (!title || String(title).trim().length < 3) fail("TEMPLATE_TITLE_REQUIRED", "The template needs a title of at least 3 characters.");
  if (!body || String(body).trim().length < 20) fail("TEMPLATE_BODY_REQUIRED", "The template text must be at least 20 characters.");
  if (String(body).length > 4000) fail("TEMPLATE_TOO_LONG", "The template text can be at most 4000 characters.");
  const text = `${title}\n${body}`;
  const unknown = placeholdersIn(text).filter((name) => !PLACEHOLDERS[name]);
  if (unknown.length) fail("UNKNOWN_PLACEHOLDER", `Unknown placeholder${unknown.length > 1 ? "s" : ""}: ${unknown.map((n) => `{{${n}}}`).join(", ")}.`);
  const stripped = text.replace(TOKEN, "");
  if (/\{\{|\}\}/.test(stripped)) fail("BROKEN_PLACEHOLDER", "A placeholder is not closed. Write it like {{studentName}}.");
  if (!placeholdersIn(text).includes("studentName")) fail("STUDENT_NAME_REQUIRED", "An official document must name the student: include {{studentName}}.");
}

function cleanType(body, current) {
  const out = {};
  const has = (k) => body[k] !== undefined;

  if (has("name") || !current) {
    const name = String(body.name ?? "").trim();
    if (name.length < 3 || name.length > 80) fail("INVALID_NAME", "The name must be 3 to 80 characters.");
    out.name = name;
  }
  if (has("description")) out.description = String(body.description ?? "").trim().slice(0, 400);
  if (has("fee") || !current) {
    const fee = Number(body.fee ?? 0);
    if (!Number.isFinite(fee) || fee < 0 || fee > 10000) fail("INVALID_FEE", "The fee must be a number from 0 to 10,000 EGP.");
    out.fee = Math.round(fee * 100) / 100;
  }
  if (has("eligibility")) {
    const rules = [...new Set(body.eligibility ?? [])];
    const bad = rules.filter((r) => !ELIGIBILITY_RULES[r]);
    if (bad.length) fail("INVALID_RULE", `Unknown eligibility rule: ${bad.join(", ")}.`);
    out.eligibility = rules;
  }
  if (has("approvalFlow")) {
    const flow = body.approvalFlow ?? [];
    if (!Array.isArray(flow) || flow.some((r) => !APPROVER_ROLES.includes(r))) fail("INVALID_APPROVAL_FLOW", "Approvals can only be by the advisor or the coordinator.");
    if (new Set(flow).size !== flow.length) fail("INVALID_APPROVAL_FLOW", "The same role cannot approve twice.");
    out.approvalFlow = flow;
  }
  if (has("languages")) {
    const languages = [...new Set(body.languages ?? [])];
    if (languages.length === 0 || languages.some((l) => !LANGUAGES.includes(l))) fail("INVALID_LANGUAGES", "Choose English, Arabic or both.");
    out.languages = languages;
  }
  if (has("validityDays")) {
    if (body.validityDays === null || body.validityDays === "") out.validityDays = null;
    else {
      const days = Number(body.validityDays);
      if (!Number.isInteger(days) || days < 1 || days > 3650) fail("INVALID_VALIDITY", "Validity must be a whole number of days from 1 to 3650, or empty for no expiry.");
      out.validityDays = days;
    }
  }
  if (has("requiresPurpose")) out.requiresPurpose = Boolean(body.requiresPurpose);
  if (has("disclosedFields")) {
    const fields = [...new Set(body.disclosedFields ?? [])];
    const bad = fields.filter((f) => !DISCLOSURE_FIELDS[f]);
    if (bad.length) fail("INVALID_DISCLOSURE", `A public scan cannot show: ${bad.join(", ")}.`);
    out.disclosedFields = fields;
  }
  return out;
}

/* -------------------------------------------------------------------------------------- views */

async function activeTemplates() {
  const templates = await DocumentTemplate.find({ active: true }).lean();
  return new Map(templates.map((t) => [t.key, t]));
}

const typeView = (t, template) => ({
  id: String(t._id),
  key: t.key,
  name: t.name,
  description: t.description,
  fee: t.fee,
  eligibility: t.eligibility,
  approvalFlow: t.approvalFlow,
  autoIssue: t.approvalFlow.length === 0,
  languages: t.languages,
  validityDays: t.validityDays ?? null,
  requiresPurpose: t.requiresPurpose,
  disclosedFields: t.disclosedFields,
  templateKey: t.templateKey,
  template: template ? { version: template.version, title: template.title, body: template.body } : null,
  active: t.active,
  updatedAt: t.updatedAt,
});

// Administrators see every type; everyone else only the ones students can ask for
export async function listTypes(user) {
  const filter = user?.role === "administrator" ? {} : { active: true };
  const [types, templates] = await Promise.all([DocumentType.find(filter).sort({ name: 1 }).lean(), activeTemplates()]);
  return types.map((t) => typeView(t, templates.get(t.templateKey)));
}

export async function listTemplates() {
  const [templates, counts] = await Promise.all([
    activeTemplates(),
    DocumentTemplate.aggregate([{ $group: { _id: "$key", versions: { $sum: 1 } } }]),
  ]);
  const versions = new Map(counts.map((c) => [c._id, c.versions]));
  const used = await DocumentType.find().select("key name templateKey").lean();
  return [...templates.values()].map((t) => ({
    key: t.key,
    version: t.version,
    versions: versions.get(t.key) ?? 1,
    title: t.title,
    body: t.body,
    updatedAt: t.createdAt,
    usedBy: used.filter((u) => u.templateKey === t.key).map((u) => u.name),
  }));
}

export async function listTemplateVersions(key) {
  const versions = await DocumentTemplate.find({ key }).sort({ version: -1 }).populate("createdBy", "fullName").lean();
  if (versions.length === 0) fail("TEMPLATE_NOT_FOUND", "That template does not exist.", 404);
  return versions.map((v) => ({ version: v.version, title: v.title, body: v.body, active: v.active, note: v.note, createdAt: v.createdAt, createdBy: v.createdBy?.fullName ?? "System" }));
}

export async function listEvents({ limit = 100 } = {}) {
  const events = await DocumentEvent.find().sort({ createdAt: -1 }).limit(Math.min(Number(limit) || 100, 300)).populate("actor", "fullName role").lean();
  return events.map((e) => ({ id: String(e._id), eventType: e.eventType, summary: e.summary, actor: e.actor ? { name: e.actor.fullName, role: e.actor.role } : { name: "System", role: "system" }, createdAt: e.createdAt }));
}

/* -------------------------------------------------------------------------------- templates */

async function writeTemplate(user, key, { title, body, note }) {
  checkTemplateText({ title, body });
  const latest = await DocumentTemplate.findOne({ key }).sort({ version: -1 }).lean();
  if (latest && latest.title === String(title).trim() && latest.body === String(body).trim()) fail("TEMPLATE_UNCHANGED", "Nothing changed in the template.", 409);

  // a template must stay valid for every document type that uses it
  const users = await DocumentType.find({ templateKey: key }).lean();
  for (const type of users) {
    const problems = templateProblems({ title, body }, type);
    if (problems.length) fail("TEMPLATE_NEEDS_CONFIGURATION", problems[0]);
  }

  if (latest) await DocumentTemplate.updateOne({ _id: latest._id, active: true }, { active: false });
  const created = await DocumentTemplate.create({ key, version: (latest?.version ?? 0) + 1, title, body, note, createdBy: user?._id, active: true });
  await log(user, latest ? "Template updated" : "Template created", `${latest ? `Version ${created.version} of` : "Created"} the template "${key}" (${created.title}).`, undefined, { key, version: created.version });
  return created;
}

export async function saveTemplate(user, key, body = {}) {
  const exists = await DocumentTemplate.exists({ key });
  if (!exists) fail("TEMPLATE_NOT_FOUND", "That template does not exist.", 404);
  const created = await writeTemplate(user, key, body);
  return { key, version: created.version };
}

/* ------------------------------------------------------------------------------------- types */

export async function createType(user, body = {}) {
  const clean = cleanType(body, null);
  const key = body.key ? String(body.key).trim().toLowerCase() : slug(clean.name);
  if (!/^[a-z0-9]+(-[a-z0-9]+)*$/.test(key)) fail("INVALID_KEY", "The key can only use lower case letters, numbers and dashes.");
  if (await DocumentType.exists({ key })) fail("DUPLICATE_TYPE", "A document type with this key already exists.", 409);

  const templateKey = String(body.templateKey ?? key).trim().toLowerCase();
  const draft = { ...clean, key, templateKey, eligibility: clean.eligibility ?? [], approvalFlow: clean.approvalFlow ?? [] };

  let template = await DocumentTemplate.findOne({ key: templateKey, active: true }).lean();
  if (!template) {
    if (!body.template) fail("TEMPLATE_REQUIRED", "Write the template for this document: its title and text.");
    checkTemplateText(body.template);
    template = { title: body.template.title, body: body.template.body };
  }
  const problems = templateProblems(template, draft);
  if (problems.length) fail("TEMPLATE_NEEDS_CONFIGURATION", problems[0]);

  const existingTemplate = await DocumentTemplate.exists({ key: templateKey });
  if (!existingTemplate) await writeTemplate(user, templateKey, body.template);

  const created = await DocumentType.create({ ...draft, createdBy: user._id, updatedBy: user._id });
  await log(user, "Document type created", `Created "${created.name}": fee ${created.fee} EGP, ${created.approvalFlow.length ? `approved by ${created.approvalFlow.join(" then ")}` : "issued automatically"}.`, created);
  return (await listTypes(user)).find((t) => t.id === idOf(created));
}

const CHANGE_LABELS = { name: "name", description: "description", fee: "fee", eligibility: "eligibility rules", approvalFlow: "approvals", languages: "languages", validityDays: "validity", requiresPurpose: "purpose requirement", disclosedFields: "public disclosure" };

export async function updateType(user, typeId, body = {}) {
  const type = await DocumentType.findById(typeId);
  if (!type) fail("TYPE_NOT_FOUND", "That document type does not exist.", 404);
  if (body.key !== undefined && body.key !== type.key) fail("KEY_LOCKED", "The key of a document type cannot be changed.");

  const clean = cleanType(body, type);
  const updated = { ...type.toObject(), ...clean };
  if (body.templateKey !== undefined && body.templateKey !== type.templateKey) {
    const target = await DocumentTemplate.findOne({ key: String(body.templateKey).toLowerCase(), active: true }).lean();
    if (!target) fail("TEMPLATE_NOT_FOUND", "That template does not exist.", 404);
    updated.templateKey = target.key;
  }

  // the template of this type must still be valid after the change
  const template = await DocumentTemplate.findOne({ key: updated.templateKey, active: true }).lean();
  const problems = template ? templateProblems(template, updated) : [];
  if (problems.length) fail("TEMPLATE_NEEDS_CONFIGURATION", problems[0]);

  const changed = [];
  for (const [field, value] of Object.entries({ ...clean, ...(updated.templateKey !== type.templateKey ? { templateKey: updated.templateKey } : {}) })) {
    if (JSON.stringify(type[field] ?? null) !== JSON.stringify(value ?? null)) changed.push(CHANGE_LABELS[field] ?? "template");
  }
  if (changed.length === 0) return (await listTypes(user)).find((t) => t.id === idOf(type));

  type.set({ ...clean, templateKey: updated.templateKey, updatedBy: user._id });
  await type.save();
  await log(user, "Document type updated", `Changed the ${changed.join(", ")} of "${type.name}".`, type, { changed });
  return (await listTypes(user)).find((t) => t.id === idOf(type));
}

export async function setTypeActive(user, typeId, active) {
  const type = await DocumentType.findById(typeId);
  if (!type) fail("TYPE_NOT_FOUND", "That document type does not exist.", 404);
  if (type.active === active) return (await listTypes(user)).find((t) => t.id === idOf(type));
  type.active = active;
  type.updatedBy = user._id;
  await type.save();
  await log(user, active ? "Document type activated" : "Document type hidden", `"${type.name}" is ${active ? "available to students again" : "hidden from students; documents already issued stay valid"}.`, type);
  return (await listTypes(user)).find((t) => t.id === idOf(type));
}
