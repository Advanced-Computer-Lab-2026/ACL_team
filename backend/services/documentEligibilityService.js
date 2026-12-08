import AcademicRecord from "../models/AcademicRecord.js";
import AcademicTerm from "../models/AcademicTerm.js";
import DocumentType, { DISCLOSURE_FIELDS, ELIGIBILITY_RULES } from "../models/DocumentType.js";
import DocumentTemplate from "../models/DocumentTemplate.js";
import User from "../models/User.js";
import { paymobRuntime } from "./paymobAdapter.js";
import GraduationPlan from "../models/GraduationPlan.js";
import StudentSchedule from "../models/StudentSchedule.js";
import { hasTutored } from "./peerTutoringService.js";

/*
| Feature 4, step 2: what a student can ask for. The eligibility rules are checked against the real records, never
| against anything the student types, and a failed rule is explained in plain words. Nothing is charged here:
| the same check runs again before payment when a request is made (step 3).
*/

const PROBATION_GPA = 3.7; // GUC scale: 3.70 or above means probation

// Each rule returns { met, reason }. The reason is what a student is told when it does not hold.
const CHECKS = {
  async activeStudent({ student }) {
    const met = student.active !== false && student.enrollmentStatus !== "inactive";
    return { met, reason: "Your student account is not active at the moment." };
  },

  async registeredThisTerm({ student, term }) {
    if (!term) return { met: false, reason: "There is no current academic term." };
    const schedule = await StudentSchedule.findOne({ student: student._id, term: term._id }).select("courses slots").lean();
    const met = Boolean(schedule && (schedule.courses?.length || schedule.slots?.length));
    return { met, reason: "You are not registered in any course this term." };
  },

  async goodStanding({ student }) {
    const onProbation = student.academicStanding ? student.academicStanding === "Probation" : typeof student.gpa === "number" && student.gpa >= PROBATION_GPA;
    return { met: !onProbation, reason: "You are on academic probation. Ask your advisor or the Coordinator about this document." };
  },

  async hasGradedCourses({ student }) {
    const met = Boolean(await AcademicRecord.exists({ student: student._id, status: { $in: ["passed", "failed"] }, grade: { $exists: true } }));
    return { met, reason: "You do not have any graded course on your transcript yet." };
  },

  async acceptedGraduationPlan({ student }) {
    const met = Boolean(await GraduationPlan.exists({ student: student._id, status: "Accepted" }));
    return { met, reason: "You do not have a graduation plan accepted by the Coordinator yet." };
  },

  async hasAdvisor({ student }) {
    return { met: Boolean(student.assignedAdvisor), reason: "No advisor is assigned to you yet." };
  },

  async hasTutored({ student }) {
    const met = await hasTutored(student._id);
    return { met, reason: "You need to be an approved peer tutor with at least one completed tutoring session." };
  },
};

export async function currentTerm(now = new Date()) {
  return (await AcademicTerm.findOne({ termStart: { $lte: now }, termEnd: { $gte: now } }).sort({ termStart: -1 })) ?? (await AcademicTerm.findOne().sort({ termStart: -1 }));
}

// One entry per rule of the document type: whether this student meets it, and why not
export async function evaluateEligibility(student, rules, context = {}) {
  const ctx = { student, term: context.term ?? (await currentTerm()) };
  const results = [];
  for (const key of rules) {
    const check = CHECKS[key];
    const outcome = check ? await check(ctx) : { met: false, reason: "This requirement cannot be checked." };
    results.push({ key, label: ELIGIBILITY_RULES[key]?.label ?? key, description: ELIGIBILITY_RULES[key]?.description ?? "", met: outcome.met, reason: outcome.met ? null : outcome.reason });
  }
  return results;
}

// The catalogue a student sees: every active document, with what it costs, how it is issued and whether they qualify
export async function catalogueFor(user) {
  // the logged-in user object only carries what login needs, so the facts are read from the record itself
  const student = (await User.findById(user._id).lean()) ?? user;
  const [types, templates, term] = await Promise.all([
    DocumentType.find({ active: true }).sort({ name: 1 }).lean(),
    DocumentTemplate.find({ active: true }).select("key").lean(),
    currentTerm(),
  ]);
  const hasTemplate = new Set(templates.map((t) => t.key));

  const entries = [];
  for (const t of types) {
    // a document without wording cannot be issued, so it is not offered
    if (!hasTemplate.has(t.templateKey)) continue;
    const requirements = await evaluateEligibility(student, t.eligibility, { term });
    entries.push({
      id: String(t._id),
      key: t.key,
      name: t.name,
      description: t.description,
      fee: t.fee,
      free: t.fee === 0,
      autoIssue: t.approvalFlow.length === 0,
      approvalFlow: t.approvalFlow,
      validityDays: t.validityDays ?? null,
      requiresPurpose: t.requiresPurpose,
      languages: t.languages,
      verifierSees: t.disclosedFields.map((f) => DISCLOSURE_FIELDS[f]).filter(Boolean),
      requirements,
      eligible: requirements.every((r) => r.met),
    });
  }
  return entries;
}

// One document with this student's eligibility and wallet, for the request form
export async function catalogueEntryFor(user, key) {
  const entry = (await catalogueFor(user)).find((d) => d.key === String(key).toLowerCase());
  if (!entry) return null;
  const student = await User.findById(user._id).select("walletBalance").lean();
  return { ...entry, walletBalance: student?.walletBalance ?? 0, cardAvailable: paymobRuntime().config != null };
}
