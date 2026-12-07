import express from "express";

import { handlePaymobCallback } from "../services/extraHoursGatewayPaymentService.js";
import { handleDocumentPaymobCallback } from "../services/documentRequestService.js";

const router = express.Router();

/*
 * Paymob posts the transaction result here. There is no student session.
 * The HMAC is checked before any payment state changes.
 */
router.post("/callback", async (req, res) => {
  try {
    // Payments for official documents carry a DOC- reference; everything else is an extra-hours payment
    const reference = req.body?.obj?.order?.merchant_order_id;
    const handler = typeof reference === "string" && reference.startsWith("DOC-") ? handleDocumentPaymobCallback : handlePaymobCallback;
    const result = await handler({
      body: req.body,
      hmac: req.query.hmac,
    });
    return res.status(result.status).json(result.body);
  } catch {
    return res.status(500).json({
      error: {
        code: "CALLBACK_FAILED",
        message: "The payment callback could not be recorded.",
      },
    });
  }
});

export default router;
