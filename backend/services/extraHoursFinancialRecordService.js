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

const newestFirst = { occurredAt: -1, _id: -1 };

// Req 98 lists every record. Req 99 narrows that same list when q is present.
// A missing, empty, or whitespace-only q leaves the list unchanged.
// This read includes origin "demo" rows. Later money-changing actions must
// skip those rows; search does not create, update, or delete anything.
export async function listExtraHoursFinancialRecords(options = {}) {
  const q = searchText(options.q);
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

  const records = await ExtraHoursFinancialRecord.find(filter)
    .sort(newestFirst)
    .populate("student", "fullName studentId")
    .lean();

  return records.map(serializeRecord);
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
