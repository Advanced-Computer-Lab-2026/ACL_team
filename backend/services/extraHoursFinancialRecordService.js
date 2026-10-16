import ExtraHoursFinancialRecord from "../models/ExtraHoursFinancialRecord.js";
import User from "../models/User.js";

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

// Req 101 adds the installment name when the record has one. demoKey stays
// in the database and is never copied into either response.
function serializeRecordDetails(record) {
  const details = serializeRecord(record);

  if (record.installmentLabel) {
    details.installmentLabel = record.installmentLabel;
  }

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
    .lean();

  if (!record) {
    throw new FinancialRecordNotFoundError();
  }

  return serializeRecordDetails(record);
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
