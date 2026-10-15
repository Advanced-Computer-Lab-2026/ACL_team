import "dotenv/config";
import dns from "node:dns";
import { pathToFileURL } from "node:url";

import mongoose from "mongoose";

import ExtraHoursFinancialRecord from "./models/ExtraHoursFinancialRecord.js";
import User from "./models/User.js";

/*
| Demo rows for Req 98, so every teammate can open the same financial-record
| list before extra-hours requests and payments exist.
|
| Safe to run more than once: each row has a demoKey, and a key that is
| already stored is left unchanged. This file does not delete collections,
| does not change wallet balances, does not write wallet transactions, and
| does not create extra-hours requests.
|
| The student IDs are advising students from the main seed. Run that seed
| first if those students are not in the database yet.
*/

export const DEMO_FINANCIAL_RECORDS = [
  {
    demoKey: "demo-req98-paid-wallet",
    studentId: "64-12345",
    requestReference: "DEMO-REQ-WALLET-PAID",
    amount: 800,
    settlementOption: "wallet",
    transactionReference: "DEMO-TXN-WALLET-001",
    occurredAt: new Date("2026-09-05T10:00:00.000Z"),
    status: "paid",
  },
  {
    demoKey: "demo-req98-paid-gateway",
    studentId: "64-12346",
    requestReference: "DEMO-REQ-GATEWAY-PAID",
    amount: 2400,
    settlementOption: "gateway",
    transactionReference: "DEMO-TXN-GATEWAY-001",
    occurredAt: new Date("2026-09-20T10:00:00.000Z"),
    status: "paid",
  },
  {
    demoKey: "demo-req98-deferred",
    studentId: "64-12347",
    requestReference: "DEMO-REQ-DEFERRED",
    amount: 1600,
    settlementOption: "deferred",
    deferredChargeReference: "DEMO-CHG-DEFERRED-001",
    occurredAt: new Date("2026-10-01T10:00:00.000Z"),
    status: "deferred",
    installmentLabel: "Next university installment",
  },
  {
    demoKey: "demo-req98-failed-gateway",
    studentId: "64-12349",
    requestReference: "DEMO-REQ-GATEWAY-FAILED",
    amount: 1000,
    settlementOption: "gateway",
    transactionReference: "DEMO-TXN-GATEWAY-FAILED",
    occurredAt: new Date("2026-10-08T10:00:00.000Z"),
    status: "failed",
  },
  {
    demoKey: "demo-req98-refunded",
    studentId: "64-12351",
    requestReference: "DEMO-REQ-REFUNDED",
    amount: 800,
    settlementOption: "wallet",
    transactionReference: "DEMO-TXN-REFUNDED-001",
    occurredAt: new Date("2026-10-12T10:00:00.000Z"),
    status: "refunded",
    reversalNote:
      "Demo record only. The wallet balance was not changed.",
  },
];

async function findAdvisingStudent(studentId) {
  return User.findOne({
    studentId,
    role: "student",
    studentType: "advising",
  }).select("_id studentId");
}

function recordFromFixture(fixture, student) {
  const record = {
    student: student._id,
    requestReference: fixture.requestReference,
    amount: fixture.amount,
    settlementOption: fixture.settlementOption,
    occurredAt: fixture.occurredAt,
    status: fixture.status,
    origin: "demo",
    demoKey: fixture.demoKey,
  };

  if (fixture.transactionReference) {
    record.transactionReference = fixture.transactionReference;
  }

  if (fixture.deferredChargeReference) {
    record.deferredChargeReference = fixture.deferredChargeReference;
  }

  if (fixture.installmentLabel) {
    record.installmentLabel = fixture.installmentLabel;
  }

  if (fixture.reversalNote) {
    record.reversalNote = fixture.reversalNote;
  }

  return record;
}

// Inserts any demo rows that are not already stored. Existing demo rows and
// every other collection are left as they are.
export async function seedDemoFinancialRecords() {
  let existing = 0;
  const pending = [];

  for (const fixture of DEMO_FINANCIAL_RECORDS) {
    const alreadyStored = await ExtraHoursFinancialRecord.exists({
      demoKey: fixture.demoKey,
    });

    if (alreadyStored) {
      existing += 1;
    } else {
      pending.push(fixture);
    }
  }

  const studentsById = new Map();

  for (const fixture of pending) {
    if (studentsById.has(fixture.studentId)) {
      continue;
    }

    const student = await findAdvisingStudent(fixture.studentId);

    if (!student) {
      throw new Error(
        `Cannot seed demo financial record "${fixture.demoKey}": no advising student with student ID ${fixture.studentId}. Run the main seed first.`
      );
    }

    studentsById.set(fixture.studentId, student);
  }

  let inserted = 0;

  for (const fixture of pending) {
    try {
      await ExtraHoursFinancialRecord.create(
        recordFromFixture(fixture, studentsById.get(fixture.studentId))
      );
      inserted += 1;
    } catch (error) {
      // Another run inserted this demoKey between the check and the create.
      if (error?.code === 11000) {
        existing += 1;
        continue;
      }

      throw error;
    }
  }

  return {
    total: DEMO_FINANCIAL_RECORDS.length,
    inserted,
    existing,
  };
}

async function runSeed() {
  dns.setServers(["8.8.8.8", "8.8.4.4"]);

  try {
    if (!process.env.MONGO_URI) {
      throw new Error("MONGO_URI is missing from your .env file");
    }

    await mongoose.connect(process.env.MONGO_URI);
    const { total, inserted, existing } = await seedDemoFinancialRecords();

    console.log(
      `Demo financial records processed: ${total} (${inserted} inserted, ${existing} already present)`
    );
  } catch (error) {
    console.error("Financial record seed failed");
    console.error(error);
    process.exitCode = 1;
  } finally {
    await mongoose.disconnect();
  }
}

const entry = process.argv[1];

if (entry && import.meta.url === pathToFileURL(entry).href) {
  runSeed();
}
