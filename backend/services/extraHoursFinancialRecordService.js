import ExtraHoursFinancialRecord from "../models/ExtraHoursFinancialRecord.js";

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

// Every extra-hours financial record, newest relevant date first.
// Reading does not create, update, or delete anything.
export async function listExtraHoursFinancialRecords() {
  const records = await ExtraHoursFinancialRecord.find()
    .sort({ occurredAt: -1, _id: -1 })
    .populate("student", "fullName studentId")
    .lean();

  return records.map(serializeRecord);
}
