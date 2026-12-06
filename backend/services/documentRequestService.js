import mongoose from "mongoose";

import DocumentCounter from "../models/DocumentCounter.js";
import DocumentEvent from "../models/DocumentEvent.js";
import DocumentRequest, { OPEN_STATUSES } from "../models/DocumentRequest.js";
import DocumentTemplate from "../models/DocumentTemplate.js";
import DocumentType from "../models/DocumentType.js";
import User from "../models/User.js";
import WalletTransaction from "../models/WalletTransaction.js";
import { DocumentError } from "./documentConfigService.js";
import { cardProblem, chargeCard, voidCharge } from "./documentCardGateway.js";
import { evaluateEligibility } from "./documentEligibilityService.js";
import { createNotification, notifyRole } from "./notificationService.js";

/*
| Feature 4, step 3: a student asks for a document.
| In this order, and nothing is charged until every check has passed:
|   1. the document is offered and the student's choices are valid
|   2. the student meets every requirement, checked against the real records again
|   3. there is someone to approve it, if approval is needed, and no other request for it is already open
|   4. the fee is taken from the wallet in one conditional update, so the balance can never go below zero
|   5. the request is created with its own number and routed: issued by the system, or sent to the first approver
| If anything fails after the fee was taken, the fee is given back.
*/

const fail = (status, code, message) => {
  throw new DocumentError(status, code, message);
};

const ROLE_NAME = { advisor: "advisor", coordinator: "coordinator" };
const isDuplicateKey = (error) => error?.code === 11000 || error?.cause?.code === 11000;
const money = (n) => `${Number(n).toFixed(Number.isInteger(n) ? 0 : 2)} EGP`;

async function nextRequestNumber(now = new Date()) {
  const counter = await DocumentCounter.findOneAndUpdate({ name: "documentRequest" }, { $inc: { seq: 1 } }, { upsert: true, new: true });
  return `REQ-${now.getFullYear()}-${String(counter.seq).padStart(6, "0")}`;
}

const event = (type, summary, request, actor) =>
  DocumentEvent.create({ documentType: request.documentType, request: request._id, eventType: type, actor, summary: `${request.requestId}: ${summary}` });

async function refund(studentId, amount) {
  await User.updateOne({ _id: studentId }, { $inc: { walletBalance: amount } });
}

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

  // 2. requirements, against the real records
  const results = await evaluateEligibility(student, type.eligibility);
  const failed = results.filter((r) => !r.met);
  if (failed.length > 0) {
    const error = new DocumentError(422, "NOT_ELIGIBLE", failed[0].reason);
    error.reasons = failed.map((r) => r.reason);
    throw error;
  }

  // 3. someone to approve, and no duplicate
  if (type.approvalFlow.includes("advisor") && !student.assignedAdvisor) fail(422, "NO_ADVISOR", "This document needs your advisor's approval, and no advisor is assigned to you yet.");
  if (await DocumentRequest.exists({ student: student._id, typeKey: type.key, open: true })) fail(409, "ALREADY_REQUESTED", "You already have an open request for this document.");

  // 4. payment, by wallet or by card. Nothing has been created yet, so a failure leaves no trace.
  const fee = type.fee;
  const method = fee === 0 ? "none" : body.paymentMethod === "card" ? "card" : "wallet";
  let balanceAfter = student.walletBalance ?? 0;
  let card = null;
  if (method === "wallet") {
    // one conditional update, so two requests at once cannot overspend the wallet
    const paid = await User.findOneAndUpdate({ _id: student._id, walletBalance: { $gte: fee } }, { $inc: { walletBalance: -fee } }, { new: true }).select("walletBalance");
    if (!paid) fail(402, "INSUFFICIENT_FUNDS", `This document costs ${money(fee)} and your wallet has ${money(student.walletBalance ?? 0)}. Nothing was charged.`);
    balanceAfter = paid.walletBalance;
  } else if (method === "card") {
    const problem = cardProblem(body.card);
    if (problem) fail(400, "CARD_INVALID", problem);
    const charge = await chargeCard({ card: body.card, amount: fee });
    if (!charge.approved) fail(402, "CARD_DECLINED", `${charge.reason} Nothing was charged.`);
    card = charge;
  }
  const giveBack = async () => {
    if (method === "wallet") await refund(student._id, fee);
    if (method === "card") await voidCharge(card?.reference);
  };

  // 5. create and route
  const autoIssue = type.approvalFlow.length === 0;
  const _id = new mongoose.Types.ObjectId();
  let request;
  try {
    request = await DocumentRequest.create({
      _id,
      requestId: await nextRequestNumber(),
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
      status: autoIssue ? "Approved" : "Pending",
      awaiting: autoIssue ? null : type.approvalFlow[0],
      paymentStatus: fee > 0 ? "Paid" : "NotRequired",
      amountPaid: fee,
      paymentMethod: method,
      ...(card ? { cardLast4: card.last4, cardBrand: card.brand, paymentReference: card.reference } : {}),
    });
    if (method === "wallet") {
      const tx = await WalletTransaction.create({ student: student._id, type: "debit", amount: fee, description: `Official document: ${type.name} (${request.requestId})`, balanceAfter, relatedType: "documentRequest", relatedId: request._id });
      request.paymentTransaction = tx._id;
      await request.save();
    }
  } catch (error) {
    await giveBack();
    if (request) await DocumentRequest.deleteOne({ _id: request._id });
    if (isDuplicateKey(error)) fail(409, "ALREADY_REQUESTED", "You already have an open request for this document.");
    throw error;
  }

  await event("Request submitted", `${student.fullName} asked for "${type.name}"${purpose ? ` (${purpose})` : ""}.`, request, student._id);
  if (method === "wallet") await event("Payment received", `${money(fee)} paid from the wallet.`, request, student._id);
  if (method === "card") await event("Payment received", `${money(fee)} paid by ${card.brand} card ending ${card.last4} (${card.reference}).`, request, student._id);

  if (autoIssue) {
    await event("Approved automatically", "No approval is needed for this document; it goes straight to issuing.", request);
    await createNotification({ recipient: student._id, title: "Document request received", message: `Your request ${request.requestId} for "${type.name}" was accepted. No approval is needed, so your document is being prepared.`, type: "document", link: "/documents?tab=requests" });
  } else {
    await routeToApprover(request, student);
    const path = type.approvalFlow.map((r) => ROLE_NAME[r]).join(", then the ");
    await createNotification({ recipient: student._id, title: "Document request received", message: `Your request ${request.requestId} for "${type.name}" was sent to the ${path} for review.`, type: "document", link: "/documents?tab=requests" });
  }
  return requestView(request);
}

// Tell whoever must act next. An advisor is the student's own; a coordinator is any coordinator.
export async function routeToApprover(request, student) {
  const link = "/documents/review";
  const title = "Document request to review";
  const message = `${student.fullName} (${student.studentId ?? "no ID"}) asked for "${request.typeName}": ${request.requestId}.`;
  if (request.awaiting === "advisor") {
    if (student.assignedAdvisor) await createNotification({ recipient: student.assignedAdvisor, title, message, type: "document", link });
  } else if (request.awaiting === "coordinator") {
    await notifyRole("coordinator", { title, message, type: "document", link });
  }
  await event("Sent for review", `Waiting for the ${request.awaiting}.`, request);
}

/* -------------------------------------------------------------------------------------- views */

const STATUS_LABEL = { Pending: "In review", MoreInfoNeeded: "More information needed", Approved: "Approved", Rejected: "Rejected", Issued: "Issued", Cancelled: "Cancelled" };

// The path a request follows, so the student can see where it is: approvals first, then the document
function stepsOf(request) {
  const steps = [{ label: "Submitted", state: "done" }];
  for (const role of request.approvalFlow) {
    const decision = request.approvals?.find((a) => a.role === role && a.decision === "approved");
    const current = request.awaiting === role && ["Pending", "MoreInfoNeeded"].includes(request.status);
    steps.push({ label: `${role === "advisor" ? "Advisor" : "Coordinator"} review`, state: decision ? "done" : current ? "current" : request.status === "Rejected" || request.status === "Cancelled" ? "stopped" : "todo" });
  }
  const issued = request.status === "Issued";
  steps.push({ label: "Document issued", state: issued ? "done" : request.status === "Approved" ? "current" : request.status === "Rejected" || request.status === "Cancelled" ? "stopped" : "todo" });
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
    steps: stepsOf(r),
    submittedAt: r.submittedAt,
  };
}

export async function listMyRequests(user) {
  const requests = await DocumentRequest.find({ student: user._id }).sort({ submittedAt: -1 }).lean();
  return requests.map(requestView);
}

export const OPEN = OPEN_STATUSES;
