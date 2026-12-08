import mongoose from "mongoose";

import DocumentCounter from "../models/DocumentCounter.js";
import DocumentEvent from "../models/DocumentEvent.js";
import DocumentRequest from "../models/DocumentRequest.js";
import DocumentTemplate from "../models/DocumentTemplate.js";
import DocumentType from "../models/DocumentType.js";
import User from "../models/User.js";
import WalletTransaction from "../models/WalletTransaction.js";
import { DocumentError } from "./documentConfigService.js";
import { evaluateEligibility } from "./documentEligibilityService.js";
import { issueForRequest } from "./documentIssueService.js";
import { createNotification, notifyRole } from "./notificationService.js";
import { PaymobCallError, buildCheckoutUrl, createIntention, paymobRuntime, toPiastres, verifyTransactionHmac } from "./paymobAdapter.js";

/*
| Feature 4, step 3: a student asks for a document.
| In this order, and nothing is charged until every check has passed:
|   1. the document is offered and the student's choices are valid
|   2. the student meets every requirement, checked against the real records again
|   3. there is someone to approve it, if approval is needed, and no other request for it is already open
|   4. the fee is paid, from the wallet (one conditional update, so the balance can never go below zero) or by card
|   5. the request is routed: handed to the system, or sent to the first approver
|
| A card is paid on Paymob's own page, so card details never touch this server. The request waits in
| "AwaitingPayment" until Paymob's signed callback says the payment went through; the browser coming back from
| Paymob never marks anything paid. A payment that is not completed within 30 minutes is cancelled.
*/

const fail = (status, code, message) => {
  throw new DocumentError(status, code, message);
};

const ROLE_NAME = { advisor: "advisor", coordinator: "coordinator" };
const PAYMENT_WINDOW_MS = 30 * 60 * 1000;
const isDuplicateKey = (error) => error?.code === 11000 || error?.cause?.code === 11000;
const money = (n) => `${Number(n).toFixed(Number.isInteger(n) ? 0 : 2)} EGP`;
const link = "/documents?tab=requests";

async function nextRequestNumber(now = new Date()) {
  const counter = await DocumentCounter.findOneAndUpdate({ name: "documentRequest" }, { $inc: { seq: 1 } }, { upsert: true, new: true });
  return `REQ-${now.getFullYear()}-${String(counter.seq).padStart(6, "0")}`;
}

const event = (type, summary, request, actor) =>
  DocumentEvent.create({ documentType: request.documentType, request: request._id, eventType: type, actor, summary: `${request.requestId}: ${summary}` });

export const isCardAvailable = () => paymobRuntime().config != null;

/* ------------------------------------------------------------------------------------ submit */

export async function submitRequest(user, body = {}) {
  const student = await User.findOne({ _id: user._id, role: "student" }).lean();
  if (!student) fail(403, "STUDENTS_ONLY", "Only students can request documents.");

  // 1. the document and the choices
  const type = await DocumentType.findOne({ key: String(body.typeKey ?? "").toLowerCase(), active: true }).lean();
  if (!type) fail(404, "TYPE_NOT_FOUND", "That document is not available.");
  if (!(await DocumentTemplate.exists({ key: type.templateKey, active: true }))) fail(404, "TYPE_NOT_FOUND", "That document is not available.");

  const purpose = String(body.purpose ?? "").trim();
  if (type.requiresPurpose && (purpose.length < 3 || purpose.length > 200)) fail(400, "PURPOSE_REQUIRED", "Say what the document is for, in 3 to 200 characters.");
  const language = body.language ? String(body.language) : type.languages[0];
  if (!type.languages.includes(language)) fail(400, "LANGUAGE_NOT_OFFERED", "This document is not offered in that language.");

  // card details are never accepted here: they are typed on Paymob's page
  if (body.card || body.cardNumber || body.cvc) fail(400, "PAYMENT_DETAILS_NOT_ACCEPTED", "Card details are entered on the payment page, not here.");

  // 2. requirements, against the real records
  const results = await evaluateEligibility(student, type.eligibility);
  const failed = results.filter((r) => !r.met);
  if (failed.length > 0) {
    const error = new DocumentError(422, "NOT_ELIGIBLE", failed[0].reason);
    error.reasons = failed.map((r) => r.reason);
    throw error;
  }

  // 3. someone to approve, and no duplicate (an unpaid card attempt that went stale is cleared first)
  await expireAbandoned(student._id);
  if (type.approvalFlow.includes("advisor") && !student.assignedAdvisor) fail(422, "NO_ADVISOR", "This document needs your advisor's approval, and no advisor is assigned to you yet.");
  if (await DocumentRequest.exists({ student: student._id, typeKey: type.key, open: true })) fail(409, "ALREADY_REQUESTED", "You already have an open request for this document.");

  const fee = type.fee;
  const method = fee === 0 ? "none" : body.paymentMethod === "card" ? "card" : "wallet";
  const runtime = method === "card" ? paymobRuntime() : null;
  if (method === "card" && !runtime.config) fail(503, "CARD_UNAVAILABLE", "Card payment is not set up yet. Pay from your wallet instead.");

  // 4. payment from the wallet: one conditional update, so two requests at once cannot overspend it
  let balanceAfter = student.walletBalance ?? 0;
  if (method === "wallet") {
    const paid = await User.findOneAndUpdate({ _id: student._id, walletBalance: { $gte: fee } }, { $inc: { walletBalance: -fee } }, { returnDocument: "after" }).select("walletBalance");
    if (!paid) fail(402, "INSUFFICIENT_FUNDS", `This document costs ${money(fee)} and your wallet has ${money(student.walletBalance ?? 0)}. Nothing was charged.`);
    balanceAfter = paid.walletBalance;
  }

  // 5. create
  const _id = new mongoose.Types.ObjectId();
  const paidNow = method !== "card";
  const autoIssue = type.approvalFlow.length === 0;
  let request;
  try {
    const requestId = await nextRequestNumber();
    request = await DocumentRequest.create({
      _id,
      requestId,
      student: student._id,
      documentType: type._id,
      typeKey: type.key,
      typeName: type.name,
      templateKey: type.templateKey,
      fee,
      approvalFlow: type.approvalFlow,
      validityDays: type.validityDays ?? null,
      disclosedFields: type.disclosedFields,
      purpose,
      language,
      status: paidNow ? (autoIssue ? "Approved" : "Pending") : "AwaitingPayment",
      awaiting: paidNow && !autoIssue ? type.approvalFlow[0] : null,
      paymentStatus: method === "none" ? "NotRequired" : method === "wallet" ? "Paid" : "Pending",
      amountPaid: method === "wallet" ? fee : 0,
      paymentMethod: method,
      ...(method === "card" ? { gateway: { reference: `DOC-${requestId}`, amountPiastres: toPiastres(fee) } } : {}),
    });
    if (method === "wallet") {
      const tx = await WalletTransaction.create({ student: student._id, type: "debit", amount: fee, description: `Official document: ${type.name} (${request.requestId})`, balanceAfter, relatedType: "documentRequest", relatedId: request._id });
      request.paymentTransaction = tx._id;
      await request.save();
    }
  } catch (error) {
    if (method === "wallet") await User.updateOne({ _id: student._id }, { $inc: { walletBalance: fee } });
    if (request) await DocumentRequest.deleteOne({ _id: request._id });
    if (isDuplicateKey(error)) fail(409, "ALREADY_REQUESTED", "You already have an open request for this document.");
    throw error;
  }

  await event("Request submitted", `${student.fullName} asked for "${type.name}"${purpose ? ` (${purpose})` : ""}.`, request, student._id);

  if (method === "card") return startCardPayment(request, student, runtime);

  if (method === "wallet") await event("Payment received", `${money(fee)} paid from the wallet.`, request, student._id);
  await afterPayment(request, student);
  return { request: requestView(request) };
}

// Ask Paymob for a payment page. If it cannot, the request is removed and nothing was charged.
async function startCardPayment(request, student, runtime) {
  const parts = String(student.fullName || "").trim().split(/\s+/).filter(Boolean);
  const amount = request.gateway.amountPiastres;
  try {
    const intention = await createIntention({
      config: runtime.config,
      fetchImpl: runtime.fetchImpl,
      intention: {
        amount,
        currency: "EGP",
        payment_methods: [runtime.config.integrationId],
        items: [{ name: request.typeName.slice(0, 50), amount, description: `Official document ${request.requestId}`, quantity: 1 }],
        billing_data: {
          first_name: (parts[0] || "Student").slice(0, 50),
          last_name: (parts.slice(1).join(" ") || "Account").slice(0, 50),
          email: student.email,
          phone_number: runtime.config.billingPhone,
          apartment: "NA", floor: "NA", street: "NA", building: "NA", shipping_method: "NA", postal_code: "NA", city: "NA", country: "EGY", state: "NA",
        },
        special_reference: request.gateway.reference,
        notification_url: runtime.config.notificationUrl,
        redirection_url: `${(process.env.FRONTEND_URL || "http://localhost:5173").replace(/\/$/, "")}/documents/payment/${request._id}`,
      },
    });
    request.gateway.intentionId = intention.intentionId;
    request.gateway.orderId = intention.orderId;
    await request.save();
    await event("Payment started", `Waiting for the card payment of ${money(request.fee)} on Paymob.`, request, student._id);
    return { request: requestView(request), checkoutUrl: buildCheckoutUrl({ checkoutBase: runtime.config.checkoutBase, publicKey: runtime.config.publicKey, clientSecret: intention.clientSecret }) };
  } catch (error) {
    await DocumentRequest.deleteOne({ _id: request._id });
    await DocumentEvent.deleteMany({ request: request._id });
    if (error instanceof PaymobCallError) fail(502, "PAYMENT_PAGE_UNAVAILABLE", "The card payment page could not be opened. Nothing was charged. Try again, or pay from your wallet.");
    throw error;
  }
}

// The fee is settled (or there is none): hand the request to the system or to the first approver
async function afterPayment(request, student) {
  if (request.approvalFlow.length === 0) {
    await event("Approved automatically", "No approval is needed for this document; it goes straight to issuing.", request);
    try {
      await issueForRequest(request);
    } catch (error) {
      // the payment stands; the request stays Approved and the hourly sweep tries again
      console.error("Issuing a document failed:", error.message);
      await event("Issuing failed", `The document could not be made yet (${error.message}). It will be tried again.`, request);
    }
    return;
  }
  await routeToApprover(request, student);
  const path = request.approvalFlow.map((r) => ROLE_NAME[r]).join(", then the ");
  await createNotification({ recipient: student._id, title: "Document request received", message: `Your request ${request.requestId} for "${request.typeName}" was sent to the ${path} for review.`, type: "document", link });
}

// Tell whoever must act next. An advisor is the student's own; a coordinator is any coordinator.
export async function routeToApprover(request, student) {
  const reviewLink = "/documents/review";
  const title = "Document request to review";
  const message = `${student.fullName} (${student.studentId ?? "no ID"}) asked for "${request.typeName}": ${request.requestId}.`;
  if (request.awaiting === "advisor") {
    if (student.assignedAdvisor) await createNotification({ recipient: student.assignedAdvisor, title, message, type: "document", link: reviewLink });
  } else if (request.awaiting === "coordinator") {
    await notifyRole("coordinator", { title, message, type: "document", link: reviewLink });
  }
  await event("Sent for review", `Waiting for the ${request.awaiting}.`, request);
}

/* ------------------------------------------------------------------------- card payment result */

const result = (status, body) => ({ status, body });
const isCapture = (t) => t.success === true && t.pending === false && t.has_parent_transaction === false && t.is_refunded === false && t.is_voided === false;

// Paymob posts every transaction result here. The signature is checked before anything changes.
export async function handleDocumentPaymobCallback({ body, hmac }) {
  const runtime = paymobRuntime();
  if (!runtime.config) return result(503, { error: { code: "GATEWAY_NOT_CONFIGURED", message: "Card payment is not configured." } });

  const transaction = body?.obj;
  if (!transaction || typeof transaction !== "object" || Array.isArray(transaction)) return result(400, { error: { code: "INVALID_CALLBACK", message: "The payment callback is missing a transaction." } });
  if (!verifyTransactionHmac(transaction, Array.isArray(hmac) ? "" : hmac, runtime.config.hmacSecret)) return result(401, { error: { code: "INVALID_SIGNATURE", message: "The payment callback signature is invalid." } });

  const request = await DocumentRequest.findOne({ "gateway.reference": transaction.order?.merchant_order_id });
  const g = request?.gateway;
  const matches = g && transaction.currency === "EGP" && Number(transaction.amount_cents) === Number(g.amountPiastres) && String(transaction.integration_id) === String(runtime.config.integrationId) && transaction.id != null && (!g.orderId || String(transaction.order?.id) === String(g.orderId));
  if (!matches) return result(422, { error: { code: "UNCORRELATED_CALLBACK", message: "The payment callback does not match a stored payment." } });

  if (transaction.pending !== false) return result(200, { received: true });
  const student = await User.findById(request.student).lean();

  if (transaction.success === false) {
    const failed = await DocumentRequest.findOneAndUpdate({ _id: request._id, status: "AwaitingPayment" }, { $set: { status: "Cancelled", open: false, paymentStatus: "Failed" } }, { returnDocument: "after" });
    if (failed) {
      await event("Payment failed", "The card payment did not go through. Nothing was charged.", failed);
      await createNotification({ recipient: failed.student, title: "Card payment failed", message: `Your card payment for "${failed.typeName}" (${failed.requestId}) did not go through and nothing was charged. You can request the document again.`, type: "document", link });
    }
    return result(200, { received: true, status: "failed" });
  }

  if (!isCapture(transaction)) return result(200, { received: true });

  const autoIssue = request.approvalFlow.length === 0;
  const pan = String(transaction.source_data?.pan ?? "").replace(/\D/g, "");
  const paid = await DocumentRequest.findOneAndUpdate(
    { _id: request._id, status: "AwaitingPayment" },
    { $set: { paymentStatus: "Paid", amountPaid: request.fee, status: autoIssue ? "Approved" : "Pending", awaiting: autoIssue ? null : request.approvalFlow[0], "gateway.transactionId": String(transaction.id), ...(pan ? { cardLast4: pan.slice(-4) } : {}), ...(transaction.source_data?.sub_type ? { cardBrand: String(transaction.source_data.sub_type) } : {}) } },
    { returnDocument: "after" },
  );

  if (paid) {
    await event("Payment received", `${money(paid.fee)} paid by card${paid.cardLast4 ? ` ending ${paid.cardLast4}` : ""} (Paymob transaction ${paid.gateway.transactionId}).`, paid);
    await afterPayment(paid, student);
    return result(200, { received: true, status: "paid" });
  }

  // already processed, or the request was cancelled before the payment landed
  if (String(request.gateway.transactionId) === String(transaction.id)) return result(200, { received: true, status: "paid" });
  await DocumentEvent.create({ documentType: request.documentType, request: request._id, eventType: "Payment needs attention", summary: `${request.requestId}: a card payment of ${money(request.fee)} arrived (Paymob transaction ${transaction.id}) but the request was ${request.status}. It must be refunded.` });
  await notifyRole("administrator", { title: "Card payment needs a refund", message: `Request ${request.requestId} was ${request.status} when a card payment of ${money(request.fee)} arrived (Paymob transaction ${transaction.id}).`, type: "document", link: "/document-types" });
  return result(200, { received: true, status: "needsRefund" });
}

/* ----------------------------------------------------------------------- abandoned payments */

// A card payment that was never finished does not block the student for ever
export async function expireAbandoned(studentId) {
  const cutoff = new Date(Date.now() - PAYMENT_WINDOW_MS);
  const stale = await DocumentRequest.find({ student: studentId, status: "AwaitingPayment", submittedAt: { $lt: cutoff } });
  for (const r of stale) {
    const done = await DocumentRequest.findOneAndUpdate({ _id: r._id, status: "AwaitingPayment" }, { $set: { status: "Cancelled", open: false, paymentStatus: "Failed" } }, { returnDocument: "after" });
    if (done) await event("Payment not completed", "The card payment was not completed in time, so the request was cancelled. Nothing was charged.", done);
  }
}

// The student gives up on a card payment that has not been completed
export async function cancelUnpaid(user, id) {
  if (!mongoose.isValidObjectId(id)) fail(404, "REQUEST_NOT_FOUND", "That request does not exist.");
  const done = await DocumentRequest.findOneAndUpdate({ _id: id, student: user._id, status: "AwaitingPayment" }, { $set: { status: "Cancelled", open: false, paymentStatus: "Failed" } }, { returnDocument: "after" });
  if (!done) fail(409, "NOT_CANCELLABLE", "Only a request that is waiting for its card payment can be cancelled here.");
  await event("Request cancelled", "The student cancelled before paying.", done, user._id);
  return requestView(done);
}

/* -------------------------------------------------------------------------------------- views */

export const STATUS_LABEL = { AwaitingPayment: "Waiting for payment", Pending: "In review", MoreInfoNeeded: "More information needed", Approved: "Approved", Rejected: "Rejected", Issued: "Issued", Cancelled: "Cancelled" };

// The path a request follows, so the student can see where it is: payment, approvals, then the document
function stepsOf(request) {
  const stopped = request.status === "Rejected" || request.status === "Cancelled";
  const steps = [{ label: "Submitted", state: "done" }];
  if (request.paymentMethod === "card") steps.push({ label: "Card payment", state: request.paymentStatus === "Paid" ? "done" : request.status === "AwaitingPayment" ? "current" : "stopped" });
  for (const role of request.approvalFlow) {
    const decision = request.approvals?.find((a) => a.role === role && a.decision === "approved");
    const current = request.awaiting === role && ["Pending", "MoreInfoNeeded"].includes(request.status);
    steps.push({ label: `${role === "advisor" ? "Advisor" : "Coordinator"} review`, state: decision ? "done" : current ? "current" : stopped ? "stopped" : "todo" });
  }
  steps.push({ label: "Document issued", state: request.status === "Issued" ? "done" : request.status === "Approved" ? "current" : stopped ? "stopped" : "todo" });
  return steps;
}

export function requestView(r) {
  return {
    id: String(r._id),
    requestId: r.requestId,
    typeKey: r.typeKey,
    typeName: r.typeName,
    purpose: r.purpose,
    language: r.language,
    fee: r.fee,
    paymentStatus: r.paymentStatus,
    paymentMethod: r.paymentMethod ?? "none",
    cardLast4: r.cardLast4 ?? null,
    cardBrand: r.cardBrand ?? null,
    status: r.status,
    statusLabel: STATUS_LABEL[r.status] ?? r.status,
    awaiting: r.awaiting ?? null,
    // the latest word from a reviewer, so the student knows why it was rejected or what is being asked
    lastDecision: (() => {
      const d = [...(r.approvals ?? [])].reverse().find((a) => a.decision !== "approved");
      return d && ["Rejected", "MoreInfoNeeded"].includes(r.status) ? { role: d.role, decision: d.decision, reason: d.reason } : null;
    })(),
    refunded: r.paymentStatus === "Refunded",
    documentRef: r.issuedDocument ? String(r.issuedDocument) : null,
    steps: stepsOf(r),
    submittedAt: r.submittedAt,
  };
}

export async function listMyRequests(user) {
  await expireAbandoned(user._id);
  const requests = await DocumentRequest.find({ student: user._id }).sort({ submittedAt: -1 }).lean();
  return requests.map(requestView);
}

// One request of the student's, for the page they land on after paying
export async function getMyRequest(user, id) {
  await expireAbandoned(user._id);
  const request = mongoose.isValidObjectId(id) ? await DocumentRequest.findOne({ _id: id, student: user._id }).lean() : null;
  if (!request) fail(404, "REQUEST_NOT_FOUND", "That request does not exist.");
  return requestView(request);
}
