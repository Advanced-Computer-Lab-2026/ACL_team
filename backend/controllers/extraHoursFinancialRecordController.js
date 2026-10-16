import {
  listExtraHoursFinancialRecords,
  listMyExtraHoursFinancialRecords,
} from "../services/extraHoursFinancialRecordService.js";

export async function getFinancialRecords(req, res) {
  try {
    const records = await listExtraHoursFinancialRecords({ q: req.query.q });
    return res.status(200).json({ records });
  } catch (error) {
    console.error(error);
    return res.status(500).json({
      error: {
        code: "FINANCIAL_RECORDS_FAILED",
        message: "Extra-hours financial records could not be loaded.",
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
