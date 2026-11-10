import { PaymentDocumentError } from "../services/extraHoursPaymentDocument.js";
import {
  exportExtraHoursFinancialRecordsCsv,
  FinancialRecordNotFoundError,
  FinancialRecordQueryError,
  getExtraHoursFinancialRecord,
  getMyExtraHoursPaymentDocument,
  listExtraHoursFinancialRecords,
  listMyExtraHoursFinancialRecords,
} from "../services/extraHoursFinancialRecordService.js";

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
