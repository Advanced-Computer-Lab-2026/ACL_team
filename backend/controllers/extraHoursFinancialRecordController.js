import { PaymentDocumentError } from "../services/extraHoursPaymentDocument.js";
import { AdvisingError } from "../services/advisingService.js";
import {
  exportExtraHoursFinancialRecordsCsv,
  FinancialRecordNotFoundError,
  FinancialRecordQueryError,
  getExtraHoursFinancialRecord,
  getMyExtraHoursPaymentDocument,
  listExtraHoursFinancialRecords,
  listMyExtraHoursFinancialRecords,
} from "../services/extraHoursFinancialRecordService.js";
import { loadExtraHoursReversalEligibility } from "../services/extraHoursReversalEligibility.js";
import { reverseExtraHoursCharge } from "../services/extraHoursReversalService.js";
import ExtraHoursFinancialRecord from "../models/ExtraHoursFinancialRecord.js";
import ExtraHoursRequest from "../models/ExtraHoursRequest.js";
import mongoose from "mongoose";

export async function getFinancialRecords(req, res) {
  try {
    const records = await listExtraHoursFinancialRecords({
      q: req.query.q,
      from: req.query.from,
      to: req.query.to,
      settlementOption: req.query.settlementOption,
      status: req.query.status,
    });
    return res.status(200).json({ records });
  } catch (error) {
    if (error instanceof FinancialRecordQueryError) {
      return res.status(400).json({
        error: {
          code: error.code,
          message: error.message,
        },
      });
    }

    console.error(error);
    return res.status(500).json({
      error: {
        code: "FINANCIAL_RECORDS_FAILED",
        message: "Extra-hours financial records could not be loaded.",
      },
    });
  }
}

const EXPORT_FILENAME = "extra-hours-financial-records.csv";

export async function exportFinancialRecords(req, res) {
  try {
    const csv = await exportExtraHoursFinancialRecordsCsv({
      q: req.query.q,
      from: req.query.from,
      to: req.query.to,
      settlementOption: req.query.settlementOption,
      status: req.query.status,
    });

    res.set("Content-Type", "text/csv; charset=utf-8");
    res.set(
      "Content-Disposition",
      `attachment; filename="${EXPORT_FILENAME}"`
    );
    return res.status(200).send(Buffer.from(csv, "utf8"));
  } catch (error) {
    if (error instanceof FinancialRecordQueryError) {
      return res.status(400).json({
        error: {
          code: error.code,
          message: error.message,
        },
      });
    }

    console.error(error);
    return res.status(500).json({
      error: {
        code: "FINANCIAL_RECORDS_EXPORT_FAILED",
        message: "Extra-hours financial records could not be exported.",
      },
    });
  }
}

export async function getFinancialRecord(req, res) {
  try {
    const record = await getExtraHoursFinancialRecord(req.params.id);
    return res.status(200).json({ record });
  } catch (error) {
    if (error instanceof FinancialRecordNotFoundError) {
      return res.status(404).json({
        error: {
          code: error.code,
          message: error.message,
        },
      });
    }

    console.error(error);
    return res.status(500).json({
      error: {
        code: "FINANCIAL_RECORD_FAILED",
        message: "That extra-hours financial record could not be loaded.",
      },
    });
  }
}

export async function getMyPaymentDocument(req, res) {
  try {
    const document = await getMyExtraHoursPaymentDocument(
      req.user._id,
      req.params.id
    );
    return res.status(200).json({ document });
  } catch (error) {
    if (error instanceof FinancialRecordNotFoundError) {
      return res.status(404).json({
        error: {
          code: error.code,
          message: error.message,
        },
      });
    }

    if (error instanceof PaymentDocumentError) {
      return res.status(409).json({
        error: {
          code: error.code,
          message: error.message,
        },
      });
    }

    console.error(error);
    return res.status(500).json({
      error: {
        code: "PAYMENT_DOCUMENT_FAILED",
        message: "That payment document could not be loaded.",
      },
    });
  }
}

function courseCodeById(courses) {
  const codes = new Map();

  for (const course of courses ?? []) {
    const id = course?.course == null ? "" : String(course.course).toLowerCase();
    if (id) codes.set(id, course.courseCode ?? null);
  }

  return codes;
}

function namedCourses(ids, codes) {
  return (ids ?? []).map((courseId) => ({
    courseId,
    courseCode: codes.get(String(courseId).toLowerCase()) ?? null,
  }));
}

async function reversalEligibilityView(recordId) {
  const eligibility = await loadExtraHoursReversalEligibility(recordId);

  if (eligibility.code === "FINANCIAL_RECORD_NOT_FOUND") {
    return null;
  }

  const record = mongoose.isValidObjectId(String(recordId ?? ""))
    ? await ExtraHoursFinancialRecord.findById(recordId)
      .select("amount status requestReference")
      .lean()
    : null;
  const request = eligibility.allowed && record?.requestReference
    ? await ExtraHoursRequest.findById(record.requestReference)
      .select("activation.addedCourses")
      .lean()
    : null;
  const codes = courseCodeById(request?.activation?.addedCourses);
  const operation = record?.status === "paid"
    ? "refund"
    : record?.status === "deferred"
      ? "cancel"
      : null;
  const amount = Number.isFinite(Number(record?.amount)) ? Number(record.amount) : null;

  return {
    allowed: eligibility.allowed,
    code: eligibility.allowed ? null : eligibility.code,
    message: eligibility.allowed ? null : eligibility.message,
    operation,
    amount,
    removableCourses: eligibility.allowed
      ? namedCourses(eligibility.removableCourseIds, codes)
      : [],
    preservedCourses: eligibility.allowed
      ? (eligibility.preservedByOtherActivation ?? []).map((course) => ({
        courseId: course.courseId,
        courseCode: course.courseCode,
      }))
      : [],
  };
}

export async function getReversalEligibility(req, res) {
  try {
    const eligibility = await reversalEligibilityView(req.params.id);

    if (!eligibility) {
      return res.status(404).json({
        error: {
          code: "FINANCIAL_RECORD_NOT_FOUND",
          message: "That extra-hours financial record was not found.",
        },
      });
    }

    return res.status(200).json({ eligibility });
  } catch (error) {
    console.error(error);
    return res.status(500).json({
      error: {
        code: "REVERSAL_ELIGIBILITY_FAILED",
        message: "Reversal eligibility could not be loaded.",
      },
    });
  }
}

function reversalBodyHasFields(body) {
  if (body == null) return false;
  if (typeof body !== "object" || Array.isArray(body)) return true;
  return Object.keys(body).length > 0;
}

function reversalResponse(result) {
  return {
    reversal: {
      id: result.record.id,
      status: result.record.status,
      reversedAt: result.record.reversedAt,
      reversedBy: result.record.reversedBy,
      reversalNote: result.record.reversalNote,
      creditAmount: result.credit ? result.credit.amount : null,
      removedCourseIds: result.removedCourseIds,
    },
  };
}

// Req 102. The path supplies the record. The signed-in staff member is the
// actor. Amount, student, payment, and reversedBy never come from the client.
export async function reverseFinancialRecord(req, res) {
  try {
    if (reversalBodyHasFields(req.body)) {
      return res.status(400).json({
        error: {
          code: "VALIDATION_ERROR",
          message: "This reversal does not accept extra fields.",
        },
      });
    }

    const result = await reverseExtraHoursCharge({
      actor: req.user,
      recordId: req.params.id,
    });
    return res.status(200).json(reversalResponse(result));
  } catch (error) {
    if (error instanceof AdvisingError) {
      return res.status(error.status).json({
        error: {
          code: error.code,
          message: error.message,
        },
      });
    }

    console.error(error);
    return res.status(500).json({
      error: {
        code: "FINANCIAL_RECORD_REVERSAL_FAILED",
        message: "That extra-hours charge could not be reversed.",
      },
    });
  }
}

export async function getMyFinancialRecords(req, res) {
  try {
    const records = await listMyExtraHoursFinancialRecords(req.user._id);
    return res.status(200).json({ records });
  } catch (error) {
    console.error(error);
    return res.status(500).json({
      error: {
        code: "FINANCIAL_HISTORY_FAILED",
        message: "Your extra-hours history could not be loaded.",
      },
    });
  }
}
