import crypto from "node:crypto";

import { AdvisingError } from "./advisingService.js";

/*
| Paymob Intention API and transaction HMAC.
| Secrets stay in the config object. This module does not log them,
| card data, or the checkout URL.
*/

const HMAC_FIELDS = [
  ["amount_cents"],
  ["created_at"],
  ["currency"],
  ["error_occured"],
  ["has_parent_transaction"],
  ["id"],
  ["integration_id"],
  ["is_3d_secure"],
  ["is_auth"],
  ["is_capture"],
  ["is_refunded"],
  ["is_standalone_payment"],
  ["is_voided"],
  ["order", "id"],
  ["owner"],
  ["pending"],
  ["source_data", "pan"],
  ["source_data", "sub_type"],
  ["source_data", "type"],
  ["success"],
];

const REQUIRED = [
  ["secretKey", "PAYMOB_SECRET_KEY"],
  ["publicKey", "PAYMOB_PUBLIC_KEY"],
  ["hmacSecret", "PAYMOB_HMAC_SECRET"],
  ["integrationId", "PAYMOB_CARD_INTEGRATION_ID"],
  ["notificationUrl", "PAYMOB_NOTIFICATION_URL"],
  ["redirectionUrl", "PAYMOB_REDIRECTION_URL"],
  ["billingPhone", "PAYMOB_BILLING_PHONE"],
];

let testState = { config: null, fetchImpl: null };

export function setPaymobTestOverrides({ config = null, fetchImpl = null } = {}) {
  if (process.env.NODE_ENV !== "test") return;
  testState = { config, fetchImpl };
}

export function resetPaymobTestOverrides() {
  testState = { config: null, fetchImpl: null };
}

function envValue(env, name) {
  return typeof env[name] === "string" ? env[name].trim() : "";
}

export function readPaymobConfig(env = process.env) {
  const values = {};
  for (const [key, name] of REQUIRED) {
    if (key === "integrationId") continue;
    const value = envValue(env, name);
    if (!value) return null;
    values[key] = value;
  }

  const integrationRaw =
    envValue(env, "PAYMOB_CARD_INTEGRATION_ID") || envValue(env, "PAYMOB_INTEGRATION_ID");
  const integrationId = Number(integrationRaw);
  if (!Number.isInteger(integrationId) || integrationId <= 0) return null;

  return {
    secretKey: values.secretKey,
    publicKey: values.publicKey,
    hmacSecret: values.hmacSecret,
    integrationId,
    notificationUrl: values.notificationUrl,
    redirectionUrl: values.redirectionUrl,
    billingPhone: values.billingPhone,
    baseUrl: (env.PAYMOB_BASE_URL || "https://accept.paymob.com").replace(/\/$/, ""),
    checkoutBase: env.PAYMOB_CHECKOUT_URL || "https://eg.checkout.paymob.com/",
  };
}

export function paymobRuntime() {
  if (process.env.NODE_ENV === "test") {
    return { config: testState.config, fetchImpl: testState.fetchImpl };
  }
  return { config: readPaymobConfig(), fetchImpl: globalThis.fetch };
}

export function isPaymobConfigured() {
  return paymobRuntime().config != null;
}

export function toPiastres(amount) {
  if (typeof amount !== "number" || !Number.isFinite(amount) || amount <= 0) {
    throw new AdvisingError(409, "COST_MISMATCH", "The approved amount cannot be charged.");
  }

  const text = amount.toFixed(2);
  const [whole, frac] = text.split(".");
  const piastres = Number(whole) * 100 + Number(frac);
  if (!Number.isSafeInteger(piastres) || piastres < 1) {
    throw new AdvisingError(409, "COST_MISMATCH", "The approved amount cannot be charged.");
  }
  if (Math.abs(amount - piastres / 100) > 0.001) {
    throw new AdvisingError(409, "COST_MISMATCH", "The approved amount cannot be charged.");
  }
  return piastres;
}

export function buildCheckoutUrl({ checkoutBase, publicKey, clientSecret }) {
  const url = new URL(checkoutBase);
  url.searchParams.set("publicKey", publicKey);
  url.searchParams.set("clientSecret", clientSecret);
  return url.toString();
}

export function returnUrl(redirectionUrl, requestId) {
  return `${String(redirectionUrl).replace(/\/$/, "")}/${requestId}`;
}

function hmacPiece(value) {
  if (typeof value === "boolean") return value ? "true" : "false";
  if (typeof value === "number" && Number.isFinite(value)) return String(value);
  if (typeof value === "string") return value;
  return null;
}

function readPath(source, path) {
  let current = source;
  for (const key of path) {
    if (current == null || typeof current !== "object") return undefined;
    current = current[key];
  }
  return current;
}

export class PaymobCallError extends Error {
  constructor(kind) {
    super(
      kind === "rejected"
        ? "Paymob rejected the payment request."
        : "Paymob did not return a payment result."
    );
    this.name = "PaymobCallError";
    this.kind = kind;
  }
}

export function verifyTransactionHmac(transaction, provided, hmacSecret) {
  if (!transaction || typeof transaction !== "object" || typeof hmacSecret !== "string" || !hmacSecret) {
    return false;
  }
  if (typeof provided !== "string" || !/^[0-9a-fA-F]+$/.test(provided)) return false;

  const parts = [];
  for (const path of HMAC_FIELDS) {
    const piece = hmacPiece(readPath(transaction, path));
    if (piece == null) return false;
    parts.push(piece);
  }

  const digest = crypto.createHmac("sha512", hmacSecret).update(parts.join("")).digest("hex");
  const actual = Buffer.from(digest, "hex");
  const expected = Buffer.from(provided, "hex");
  if (actual.length !== expected.length) return false;
  return crypto.timingSafeEqual(actual, expected);
}

export async function createIntention({ config, fetchImpl, intention }) {
  if (!config || typeof fetchImpl !== "function") {
    throw new AdvisingError(503, "GATEWAY_NOT_CONFIGURED", "Card payment is not configured.");
  }

  let response;
  try {
    response = await fetchImpl(`${config.baseUrl}/v1/intention/`, {
      method: "POST",
      headers: {
        Authorization: `Token ${config.secretKey}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify(intention),
      signal: AbortSignal.timeout(15000),
    });
  } catch {
    throw new PaymobCallError("unknown");
  }

  if (!response?.ok) {
    throw new PaymobCallError(response.status >= 400 && response.status < 500 ? "rejected" : "unknown");
  }

  let payload;
  try {
    payload = await response.json();
  } catch {
    throw new PaymobCallError("unknown");
  }

  const clientSecret = payload?.client_secret;
  const intentionId = payload?.id;
  const orderId = payload?.intention_order_id ?? payload?.order?.id ?? null;
  if (typeof clientSecret !== "string" || !clientSecret || intentionId == null) {
    throw new PaymobCallError("unknown");
  }

  return {
    intentionId: String(intentionId),
    orderId: orderId == null ? null : String(orderId),
    clientSecret,
  };
}

// Give a card payment back. Returns true only when Paymob confirms it.
export async function refundTransaction({ config, fetchImpl, transactionId, amountPiastres }) {
  if (!config || typeof fetchImpl !== "function") return false;
  try {
    const response = await fetchImpl(`${config.baseUrl}/api/acceptance/void_refund/refund`, {
      method: "POST",
      headers: { Authorization: `Token ${config.secretKey}`, "Content-Type": "application/json" },
      body: JSON.stringify({ transaction_id: Number(transactionId), amount_cents: amountPiastres }),
      signal: AbortSignal.timeout(15000),
    });
    if (!response?.ok) return false;
    const payload = await response.json().catch(() => ({}));
    return payload?.success !== false;
  } catch {
    return false;
  }
}
