import ExtraHoursFinancialRecord from "../models/ExtraHoursFinancialRecord.js";
import User from "../models/User.js";
import { buildExtraHoursPaymentDocument } from "./extraHoursPaymentDocument.js";

function searchText(value) {
  if (Array.isArray(value)) {
    return searchText(value[0]);
  }

  return typeof value === "string" ? value.trim() : "";
}

// The search text is a literal identifier, so ".", "*", and other
// regex characters must not widen the match.
function escapeRegex(value) {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function displayReference(record) {
  if (record.settlementOption === "deferred") {
    return {
      reference: record.deferredChargeReference,
      referenceKind: "deferredCharge",
    };
  }

  return {
    reference: record.transactionReference,
    referenceKind: "transaction",
  };
}

function serializeRecord(record) {
  const student = record.student;
  const reference = displayReference(record);

  return {
    id: String(record._id),
    student: {
      id: student?._id == null ? null : String(student._id),
      fullName: student?.fullName ?? null,
      studentId: student?.studentId ?? null,
    },
    requestReference: record.requestReference,
    amount: record.amount,
    settlementOption: record.settlementOption,
    reference: reference.reference,
    referenceKind: reference.referenceKind,
    transactionReference: record.transactionReference ?? null,
    deferredChargeReference: record.deferredChargeReference ?? null,
    date: new Date(record.occurredAt).toISOString(),
    status: record.status,
    origin: record.origin,
  };
}

function reversalActor(user) {
  if (!user) return null;

  if (typeof user === "string" || typeof user.toHexString === "function") {
    return { id: String(user), fullName: null, role: null };
  }

  if (user._id == null) return null;

  return {
    id: String(user._id),
    fullName: user.fullName ?? null,
    role: user.role ?? null,
  };
}

// Req 101 adds the installment name when the record has one. Req 102 adds
// the reversal audit to this details response only. demoKey stays in the
// database and is never copied into either response.
function serializeRecordDetails(record) {
  const details = serializeRecord(record);

  if (record.installmentLabel) {
    details.installmentLabel = record.installmentLabel;
  }

  details.reversedAt = record.reversedAt
    ? new Date(record.reversedAt).toISOString()
    : null;
  details.reversalNote = record.reversalNote ?? null;
  details.reversedBy = reversalActor(record.reversedBy);

  return details;
}

const newestFirst = { occurredAt: -1, _id: -1 };
const SETTLEMENT_OPTIONS = ["wallet", "gateway", "deferred"];
const STATUSES = ["paid", "deferred", "failed", "cancelled", "refunded"];
const CALENDAR_DATE = /^(\d{4})-(\d{2})-(\d{2})$/;

export class FinancialRecordQueryError extends Error {
  constructor(message) {
    super(message);
    this.name = "FinancialRecordQueryError";
    this.code = "VALIDATION_ERROR";
  }
}

export class FinancialRecordNotFoundError extends Error {
  constructor() {
    super("That extra-hours financial record was not found.");
    this.name = "FinancialRecordNotFoundError";
    this.code = "FINANCIAL_RECORD_NOT_FOUND";
  }
}

// A repeated query parameter arrives as an array. Ignoring the extra value
// would hide a filter the caller asked for, so it is rejected instead.
function oneFilterValue(value, name) {
  if (Array.isArray(value)) {
    throw new FinancialRecordQueryError(`${name} can only be provided once.`);
  }

  if (value == null) {
    return "";
  }

  if (typeof value !== "string") {
    throw new FinancialRecordQueryError(`${name} must be text.`);
  }

  return value.trim();
}

// UTC calendar day, matching the date shown in the financial records table.
function parseCalendarDate(value, name) {
  const text = oneFilterValue(value, name);

  if (!text) {
    return null;
  }

  const match = CALENDAR_DATE.exec(text);

  if (!match) {
    throw new FinancialRecordQueryError(
      `${name} must be a date in YYYY-MM-DD form.`
    );
  }

  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const parsed = new Date(Date.UTC(year, month - 1, day));

  if (
    parsed.getUTCFullYear() !== year ||
    parsed.getUTCMonth() !== month - 1 ||
    parsed.getUTCDate() !== day
  ) {
    throw new FinancialRecordQueryError(`${name} must be a real calendar date.`);
  }

  return parsed;
}

function nextUtcDay(date) {
  return new Date(
    Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate() + 1)
  );
}

function parseChoice(value, name, allowed, message) {
  const text = oneFilterValue(value, name);

  if (!text) {
    return "";
  }

  if (!allowed.includes(text)) {
    throw new FinancialRecordQueryError(message);
  }

  return text;
}

// Req 98 lists every record. Req 99 narrows that same list when q is present.
// Req 100 ANDs optional from, to, settlementOption and status onto that list.
// A missing, empty, or whitespace-only value leaves that part of the list unchanged.
// This read includes origin "demo" rows. Later money-changing actions must
// skip those rows; search and filters do not create, update, or delete anything.
export async function listExtraHoursFinancialRecords(options = {}) {
  const q = searchText(options.q);
  const from = parseCalendarDate(options.from, "from");
  const to = parseCalendarDate(options.to, "to");

  if (from && to && from.getTime() > to.getTime()) {
    throw new FinancialRecordQueryError("from must be on or before to.");
  }

  const settlementOption = parseChoice(
    options.settlementOption,
    "settlementOption",
    SETTLEMENT_OPTIONS,
    "settlementOption must be wallet, gateway, or deferred."
  );
  const status = parseChoice(
    options.status,
    "status",
    STATUSES,
    "status must be paid, deferred, failed, cancelled, or refunded."
  );
  const filter = {};

  if (q) {
    const pattern = new RegExp(escapeRegex(q), "i");
    const students = await User.find({ studentId: pattern }).select("_id").lean();

    filter.$or = [
      { student: { $in: students.map((student) => student._id) } },
      { requestReference: pattern },
      { transactionReference: pattern },
      { deferredChargeReference: pattern },
    ];
  }

  if (from || to) {
    filter.occurredAt = {};

    if (from) {
      filter.occurredAt.$gte = from;
    }

    if (to) {
      filter.occurredAt.$lt = nextUtcDay(to);
    }
  }

  if (settlementOption) {
    filter.settlementOption = settlementOption;
  }

  if (status) {
    filter.status = status;
  }

  const records = await ExtraHoursFinancialRecord.find(filter)
    .sort(newestFirst)
    .populate("student", "fullName studentId")
    .lean();

  return records.map(serializeRecord);
}

const OBJECT_ID = /^[a-fA-F0-9]{24}$/;

// Req 101 reads one record by its id. Search and filter query values are
// ignored here; they only belong to the list. This does not create, update,
// or delete the record, and it does not read or write wallet data.
export async function getExtraHoursFinancialRecord(id) {
  const recordId = typeof id === "string" ? id.trim() : "";

  if (!OBJECT_ID.test(recordId)) {
    throw new FinancialRecordNotFoundError();
  }

  const record = await ExtraHoursFinancialRecord.findById(recordId)
    .populate("student", "fullName studentId")
    .populate("reversedBy", "fullName role")
    .lean();

  if (!record) {
    throw new FinancialRecordNotFoundError();
  }

  return serializeRecordDetails(record);
}

const CSV_HEADERS = [
  "Student name",
  "Student ID",
  "Request",
  "Amount (EGP)",
  "Settlement option",
  "Reference",
  "Reference kind",
  "Date (UTC ISO 8601)",
  "Status",
  "Sample data",
];

const SETTLEMENT_LABELS = {
  wallet: "Wallet",
  gateway: "Payment gateway",
  deferred: "Next installment",
};

const STATUS_LABELS = {
  paid: "Paid",
  deferred: "Deferred",
  failed: "Failed",
  cancelled: "Cancelled",
  refunded: "Refunded",
};

const REFERENCE_LABELS = {
  transaction: "Transaction",
  deferredCharge: "Deferred charge",
};

const DEMO_SAMPLE_LABEL = "Demo — sample data, not a real payment";
const RECORDED_SAMPLE_LABEL = "Not sample data";
const ISO_UTC_DATE = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/;
const PLAIN_NUMBER = /^-?(?:0|[1-9]\d*)(?:\.\d+)?$/;
// Spreadsheet apps treat a leading =, +, -, or @ as a formula. Whitespace or
// control characters before those symbols do not make the cell safe.
const FORMULA_START = /^[\s\u0000-\u001F]*[=+\-@]/;

export function neutralizeSpreadsheetFormula(value) {
  const text = value == null ? "" : String(value);

  if (FORMULA_START.test(text)) {
    return `'${text}`;
  }

  return text;
}

function escapeCsvField(value) {
  const text = value == null ? "" : String(value);

  if (/[",\r\n]/.test(text)) {
    return `"${text.replace(/"/g, '""')}"`;
  }

  return text;
}

function csvText(value) {
  return escapeCsvField(neutralizeSpreadsheetFormula(value ?? ""));
}

// Amounts are written as plain decimals. A real number such as 800 or -15
// stays numeric; only non-numeric leftovers are treated as text.
function csvAmount(amount) {
  const number = Number(amount);

  if (!Number.isFinite(number)) {
    return "";
  }

  const text = Object.is(number, -0) ? "0" : number.toString();

  if (PLAIN_NUMBER.test(text)) {
    return text;
  }

  return csvText(text);
}

function csvDate(iso) {
  if (typeof iso === "string" && ISO_UTC_DATE.test(iso)) {
    return iso;
  }

  return csvText(iso ?? "");
}

function csvLabel(value, labels) {
  return csvText(labels[value] || value || "");
}

function financialRecordCsvRow(record) {
  const student = record.student ?? {};

  return [
    csvText(student.fullName ?? ""),
    csvText(student.studentId ?? ""),
    csvText(record.requestReference ?? ""),
    csvAmount(record.amount),
    csvLabel(record.settlementOption, SETTLEMENT_LABELS),
    csvText(record.reference ?? ""),
    csvLabel(record.referenceKind, REFERENCE_LABELS),
    csvDate(record.date),
    csvLabel(record.status, STATUS_LABELS),
    csvText(record.origin === "demo" ? DEMO_SAMPLE_LABEL : RECORDED_SAMPLE_LABEL),
  ];
}

// Req 127. Rows come from the list query, so search, filters, and order match
// the table. demoKey and database ids are not columns.
export function buildFinancialRecordsCsv(records) {
  const lines = [CSV_HEADERS.map(escapeCsvField).join(",")];

  for (const record of records) {
    lines.push(financialRecordCsvRow(record).join(","));
  }

  return `\uFEFF${lines.join("\r\n")}\r\n`;
}

export async function exportExtraHoursFinancialRecordsCsv(options = {}) {
  const records = await listExtraHoursFinancialRecords(options);
  return buildFinancialRecordsCsv(records);
}

// Req 97: only the signed-in student's rows. The caller passes req.user._id.
// A student id from the request URL or query string is never used here.
export async function listMyExtraHoursFinancialRecords(studentId) {
  const records = await ExtraHoursFinancialRecord.find({ student: studentId })
    .sort(newestFirst)
    .populate("student", "fullName studentId")
    .lean();

  return records.map(serializeRecord);
}

// Req 94. The owner id is the signed-in user. A missing id, an invalid id,
// and another student's record all look the same. The result is the payment
// document built from the stored row, and this read does not save anything.
export async function getMyExtraHoursPaymentDocument(studentId, id) {
  const recordId = typeof id === "string" ? id.trim() : "";
  const ownerId = studentId == null ? "" : String(studentId).trim();

  if (!OBJECT_ID.test(recordId) || !OBJECT_ID.test(ownerId)) {
    throw new FinancialRecordNotFoundError();
  }

  const record = await ExtraHoursFinancialRecord.findOne({
    _id: recordId,
    student: ownerId,
  }).lean();

  if (!record) {
    throw new FinancialRecordNotFoundError();
  }

  return buildExtraHoursPaymentDocument(record);
}
