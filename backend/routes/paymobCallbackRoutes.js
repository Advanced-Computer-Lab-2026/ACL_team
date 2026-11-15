import express from "express";

import { handlePaymobCallback } from "../services/extraHoursGatewayPaymentService.js";

const router = express.Router();

/*
 * Paymob posts the transaction result here. There is no student session.
 * The HMAC is checked before any payment state changes.
 */
router.post("/callback", async (req, res) => {
  try {
    const result = await handlePaymobCallback({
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
