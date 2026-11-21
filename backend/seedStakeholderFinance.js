import bcrypt from "bcryptjs";
import mongoose from "mongoose";
import { pathToFileURL } from "node:url";

import AcademicTerm from "./models/AcademicTerm.js";
import Course from "./models/Course.js";
import ExtraHoursRequest from "./models/ExtraHoursRequest.js";
import StudentSchedule from "./models/StudentSchedule.js";
import User from "./models/User.js";
import WalletTransaction from "./models/WalletTransaction.js";

/*
| Fictional accounts for stakeholder testing of extra-hours payments.
| The seed creates the advisor, six students, six draft schedules, six
| approved requests, and two opening wallet credits. It does not create
| financial records, payment debits, or Paymob attempts.
|
| Running this file writes the database in MONGO_URI only when
| STAKEHOLDER_FINANCE_SEED=confirm. Calling seedStakeholderFinance() from
| a test uses the already open connection and still refuses a database
| named scheduleDB unless that same opt-in is set.
| This file is not invoked by npm run seed:demo.
*/

const PASSWORD = "Eval@12345";
const OPENING_CREDIT_DESCRIPTION = "Stakeholder finance test opening balance";
const COURSE_CODE = "CHEMp 102";
const HOURS = 2;
const PRICE_PER_HOUR = 800;
const TOTAL_COST = HOURS * PRICE_PER_HOUR;
const TERM = { season: "Winter", academicYear: "2026/2027" };
const OPT_IN_VALUE = "confirm";
const LEGACY_STUDENT_ID = /^64-/;

export const STAKEHOLDER_ADVISOR = {
  email: "fin-stakeholder-advisor@guc.edu.eg",
  fullName: "Finance Stakeholder Advisor",
};

export const STAKEHOLDER_SCENARIOS = [
  {
    key: "wallet",
    fullName: "Finance Wallet Student",
    email: "fin-stakeholder-wallet@student.guc.edu.eg",
    studentId: "FT-WALLET",
    openingBalance: 2000,
  },
  {
    key: "gateway",
    fullName: "Finance Gateway Student",
    email: "fin-stakeholder-gateway@student.guc.edu.eg",
    studentId: "FT-GATEWAY",
    openingBalance: 0,
  },
  {
    key: "installment",
    fullName: "Finance Installment Student",
    email: "fin-stakeholder-installment@student.guc.edu.eg",
    studentId: "FT-INSTALLMENT",
    openingBalance: 0,
  },
  {
    key: "retry",
    fullName: "Finance Retry Student",
    email: "fin-stakeholder-retry@student.guc.edu.eg",
    studentId: "FT-RETRY",
    openingBalance: 0,
  },
  {
    key: "refund",
    fullName: "Finance Refund Student",
    email: "fin-stakeholder-refund@student.guc.edu.eg",
    studentId: "FT-REFUND",
    openingBalance: 2000,
  },
  {
    key: "cancel",
    fullName: "Finance Cancel Student",
    email: "fin-stakeholder-cancel@student.guc.edu.eg",
    studentId: "FT-CANCEL",
    openingBalance: 0,
  },
];

export class StakeholderSeedError extends Error {
  constructor(message) {
    super(message);
    this.name = "StakeholderSeedError";
  }
}

export function stakeholderNote(key) {
  return `STAKEHOLDER-FIN:${key}`;
}

export function sharedDatabaseConfirmed(env = process.env) {
  return env.STAKEHOLDER_FINANCE_SEED === OPT_IN_VALUE;
}

export function assertSharedDatabaseOptIn(env = process.env) {
  if (!sharedDatabaseConfirmed(env)) {
    throw new StakeholderSeedError(
      "Refusing to write. Set STAKEHOLDER_FINANCE_SEED=confirm to run this seed against MONGO_URI."
    );
  }
}

export function assertDatabaseAllowed(databaseName, env = process.env) {
  if (databaseName === "scheduleDB" && !sharedDatabaseConfirmed(env)) {
    throw new StakeholderSeedError(
      "Refusing to write to scheduleDB without STAKEHOLDER_FINANCE_SEED=confirm."
    );
  }
}

function assertScenarioIdentity(scenario) {
  if (!scenario.studentId.startsWith("FT-") || LEGACY_STUDENT_ID.test(scenario.studentId)) {
    throw new StakeholderSeedError(`Refusing student id ${scenario.studentId}.`);
  }
  if (!scenario.email.startsWith("fin-stakeholder-")) {
    throw new StakeholderSeedError(`Refusing email for ${scenario.studentId}.`);
  }
}

function courseFits(course) {
  if (!course || course.active === false || course.creditHours !== HOURS) return false;
  if (Array.isArray(course.curriculum) && course.curriculum.length > 0) {
    return course.curriculum.some((entry) => entry.major === "CS");
  }
  return course.major === "CS" || course.major === "both";
}

async function loadPrerequisites() {
  const coordinators = await User.find({ role: "coordinator", active: true }).select("_id");
  if (coordinators.length !== 1) {
    throw new StakeholderSeedError(
      "The stakeholder seed needs exactly one active coordinator and does not choose among several."
    );
  }

  const term = await AcademicTerm.findOne(TERM).select("_id");
  if (!term) {
    throw new StakeholderSeedError("Winter 2026/2027 was not found. The stakeholder seed does not create terms.");
  }

  const course = await Course.findOne({ code: COURSE_CODE }).select("name code creditHours major curriculum active");
  if (!courseFits(course)) {
    throw new StakeholderSeedError(
      `${COURSE_CODE} must be an active 2-credit CS course. The stakeholder seed does not change the catalog.`
    );
  }

  return { coordinator: coordinators[0], term, course };
}

async function findIdentity({ email, studentId }) {
  const byEmail = await User.findOne({ email }).select(
    "_id email role studentId studentType assignedAdvisor walletBalance"
  );
  const byStudentId = studentId
    ? await User.findOne({ studentId }).select("_id email role studentId studentType")
    : null;

  if (byEmail && byStudentId && String(byEmail._id) !== String(byStudentId._id)) {
    throw new StakeholderSeedError(`Email ${email} and student id ${studentId} belong to different accounts.`);
  }
  if (byStudentId && byStudentId.email !== email) {
    throw new StakeholderSeedError(`Student id ${studentId} already belongs to another account.`);
  }
  if (byEmail?.studentId && studentId && byEmail.studentId !== studentId) {
    throw new StakeholderSeedError(`Email ${email} already uses a different student id.`);
  }
  if (byEmail?.studentId && LEGACY_STUDENT_ID.test(byEmail.studentId)) {
    throw new StakeholderSeedError(`Refusing to change legacy student ${byEmail.studentId}.`);
  }
  if (byStudentId?.studentId && LEGACY_STUDENT_ID.test(byStudentId.studentId)) {
    throw new StakeholderSeedError(`Refusing to change legacy student ${byStudentId.studentId}.`);
  }

  return byEmail;
}

async function ensureAdvisor(passwordHash) {
  const existing = await findIdentity(STAKEHOLDER_ADVISOR);
  if (existing && existing.role !== "advisor") {
    throw new StakeholderSeedError(
      `${STAKEHOLDER_ADVISOR.email} already belongs to a ${existing.role}.`
    );
  }
  if (existing) return { user: existing, created: false };

  const user = await User.create({
    fullName: STAKEHOLDER_ADVISOR.fullName,
    email: STAKEHOLDER_ADVISOR.email,
    password: passwordHash,
    role: "advisor",
    active: true,
    inAdvisingSystem: true,
  });
  return { user, created: true };
}

async function ensureStudent(scenario, advisor, coordinator, passwordHash) {
  const existing = await findIdentity(scenario);
  if (existing && (existing.role !== "student" || existing.studentType !== "advising")) {
    throw new StakeholderSeedError(
      `${scenario.studentId} already belongs to ${existing.role} ${existing.studentType ?? ""}.`.trim()
    );
  }
  if (
    existing?.assignedAdvisor &&
    String(existing.assignedAdvisor) !== String(advisor._id)
  ) {
    throw new StakeholderSeedError(`${scenario.studentId} is assigned to a different advisor.`);
  }
  if (existing) {
    if (!existing.assignedAdvisor) {
      const updated = await User.findOneAndUpdate(
        {
          _id: existing._id,
          email: scenario.email,
          studentId: scenario.studentId,
          role: "student",
        },
        { $set: { assignedAdvisor: advisor._id } },
        { returnDocument: "after" }
      );
      if (!updated) {
        throw new StakeholderSeedError(`Could not keep ${scenario.studentId} assigned to the stakeholder advisor.`);
      }
      return { user: updated, created: false };
    }
    return { user: existing, created: false };
  }

  const user = await User.create({
    fullName: scenario.fullName,
    email: scenario.email,
    password: passwordHash,
    role: "student",
    active: true,
    studentType: "advising",
    studentId: scenario.studentId,
    faculty: "MET",
    major: "CS",
    currentSemester: 5,
    studyGroup: "5th semester",
    gpa: 2,
    enrollmentStatus: "active",
    advisingReason: "failedCourses",
    academicStanding: "Good Academic Standing",
    assignedAdvisor: advisor._id,
    advisorHistory: [
      {
        advisor: advisor._id,
        assignedBy: coordinator._id,
        assignedAt: new Date("2026-11-11T00:00:00.000Z"),
      },
    ],
    walletBalance: 0,
  });
  return { user, created: true };
}

async function ensureOpeningBalance(scenario, student) {
  const rows = await WalletTransaction.find({ student: student._id }).select(
    "type amount description balanceAfter relatedType"
  );
  const foreign = rows.filter((row) => row.description !== OPENING_CREDIT_DESCRIPTION);
  if (foreign.length > 0) return "preserved";

  const opening = rows.filter((row) => row.description === OPENING_CREDIT_DESCRIPTION);
  if (opening.length > 1) {
    throw new StakeholderSeedError(`${scenario.studentId} has more than one opening credit.`);
  }

  if (scenario.openingBalance === 0) {
    if (opening.length > 0) {
      throw new StakeholderSeedError(`${scenario.studentId} should not have an opening credit.`);
    }
    if ((student.walletBalance ?? 0) !== 0) {
      throw new StakeholderSeedError(
        `${scenario.studentId} already has a wallet balance, so the seed left it unchanged.`
      );
    }
    return "preserved";
  }

  if (opening.length === 1) {
    const credit = opening[0];
    if (credit.type !== "credit" || credit.amount !== scenario.openingBalance || credit.relatedType) {
      throw new StakeholderSeedError(`${scenario.studentId} has an opening credit the seed does not recognize.`);
    }
    if ((student.walletBalance ?? 0) === 0) {
      const repaired = await User.findOneAndUpdate(
        {
          _id: student._id,
          email: scenario.email,
          studentId: scenario.studentId,
          walletBalance: 0,
        },
        { $set: { walletBalance: credit.balanceAfter } },
        { returnDocument: "after" }
      );
      if (!repaired) {
        throw new StakeholderSeedError(`${scenario.studentId} wallet changed before the opening balance could be kept.`);
      }
      return "repaired";
    }
    return "preserved";
  }

  if ((student.walletBalance ?? 0) !== 0) {
    throw new StakeholderSeedError(
      `${scenario.studentId} already has a wallet balance, so the seed left it unchanged.`
    );
  }

  await WalletTransaction.create({
    student: student._id,
    type: "credit",
    amount: scenario.openingBalance,
    description: OPENING_CREDIT_DESCRIPTION,
    balanceAfter: scenario.openingBalance,
  });
  const credited = await User.findOneAndUpdate(
    {
      _id: student._id,
      email: scenario.email,
      studentId: scenario.studentId,
      walletBalance: 0,
    },
    { $set: { walletBalance: scenario.openingBalance } },
    { returnDocument: "after" }
  );
  if (!credited) {
    throw new StakeholderSeedError(`${scenario.studentId} wallet changed before the opening credit could be stored.`);
  }
  return "created";
}

async function ensureSchedule(student, term) {
  const existing = await StudentSchedule.findOne({ student: student._id, term: term._id });
  if (existing) return "preserved";

  await StudentSchedule.create({
    student: student._id,
    term: term._id,
    studentType: "advising",
    status: "Draft",
    courses: [],
    slots: [],
  });
  return "created";
}

async function ensureRequest(scenario, student, advisor, coordinator, course) {
  const note = stakeholderNote(scenario.key);
  const existing = await ExtraHoursRequest.find({ student: student._id, note });
  if (existing.length > 1) {
    throw new StakeholderSeedError(`${scenario.studentId} has more than one ${note} request.`);
  }
  if (existing.length === 1) return "preserved";

  await ExtraHoursRequest.create({
    student: student._id,
    advisor: advisor._id,
    items: [
      {
        courseCode: course.code,
        courseName: course.name,
        hours: HOURS,
        repeated: false,
        pricePerHour: PRICE_PER_HOUR,
        subtotal: TOTAL_COST,
      },
    ],
    requestedHours: HOURS,
    totalCost: TOTAL_COST,
    note,
    decision: "approved",
    decisionNote: "Approved for the stakeholder finance test.",
    decidedBy: coordinator._id,
    decidedAt: new Date("2026-11-11T00:00:00.000Z"),
    settlementStatus: "awaitingPaymentChoice",
    eligibility: {
      probation: false,
      graduatingWithinOneYear: true,
      standardAllowance: 30,
      maxExtraHours: 4,
      totalHoursAfter: 32,
    },
  });
  return "created";
}

export async function seedStakeholderFinance({ env = process.env } = {}) {
  if (mongoose.connection.readyState !== 1) {
    throw new StakeholderSeedError("Connect to the database before seeding stakeholder finance data.");
  }
  assertDatabaseAllowed(mongoose.connection.name, env);

  for (const scenario of STAKEHOLDER_SCENARIOS) {
    assertScenarioIdentity(scenario);
  }

  const { coordinator, term, course } = await loadPrerequisites();
  for (const scenario of STAKEHOLDER_SCENARIOS) {
    await findIdentity(scenario);
  }
  await findIdentity(STAKEHOLDER_ADVISOR);

  const passwordHash = await bcrypt.hash(PASSWORD, 10);
  const summary = {
    usersCreated: 0,
    schedulesCreated: 0,
    requestsCreated: 0,
    creditsCreated: 0,
    preserved: 0,
  };

  const advisor = await ensureAdvisor(passwordHash);
  if (advisor.created) summary.usersCreated += 1;
  else summary.preserved += 1;

  for (const scenario of STAKEHOLDER_SCENARIOS) {
    const student = await ensureStudent(scenario, advisor.user, coordinator, passwordHash);
    if (student.created) summary.usersCreated += 1;
    else summary.preserved += 1;

    const balance = await ensureOpeningBalance(scenario, student.user);
    if (balance === "created") summary.creditsCreated += 1;
    else summary.preserved += 1;

    const schedule = await ensureSchedule(student.user, term);
    if (schedule === "created") summary.schedulesCreated += 1;
    else summary.preserved += 1;

    const request = await ensureRequest(scenario, student.user, advisor.user, coordinator, course);
    if (request === "created") summary.requestsCreated += 1;
    else summary.preserved += 1;
  }

  return summary;
}

async function connectFromEnv() {
  const { default: dotenv } = await import("dotenv");
  dotenv.config();
  if (!process.env.MONGO_URI) {
    throw new StakeholderSeedError("MONGO_URI is missing.");
  }
  const dns = await import("node:dns");
  dns.setServers(["8.8.8.8", "8.8.4.4"]);
  await mongoose.connect(process.env.MONGO_URI);
}

export async function runStakeholderFinanceCli({ connect = connectFromEnv, env = process.env } = {}) {
  assertSharedDatabaseOptIn(env);
  await connect();
  try {
    return await seedStakeholderFinance({ env });
  } finally {
    if (mongoose.connection.readyState !== 0) {
      await mongoose.disconnect();
    }
  }
}

const ranAsScript = import.meta.main === true
  || (process.argv[1] != null && import.meta.url === pathToFileURL(process.argv[1]).href);

if (ranAsScript) {
  runStakeholderFinanceCli()
    .then((summary) => {
      console.log(
        `Stakeholder finance seed finished: ${summary.usersCreated} users created, ${summary.schedulesCreated} schedules created, ${summary.requestsCreated} requests created, ${summary.creditsCreated} opening credits created, ${summary.preserved} existing pieces left unchanged.`
      );
    })
    .catch((error) => {
      console.error(error instanceof StakeholderSeedError ? error.message : "Stakeholder finance seed failed.");
      process.exitCode = 1;
    });
}
