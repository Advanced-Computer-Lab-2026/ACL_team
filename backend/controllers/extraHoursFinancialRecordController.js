import { listExtraHoursFinancialRecords } from "../services/extraHoursFinancialRecordService.js";

export async function getFinancialRecords(req, res) {
  try {
    const records = await listExtraHoursFinancialRecords();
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
