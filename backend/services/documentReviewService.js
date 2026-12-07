import mongoose from "mongoose";

import DocumentEvent from "../models/DocumentEvent.js";
import DocumentRequest from "../models/DocumentRequest.js";
import DocumentTemplate from "../models/DocumentTemplate.js";
import DocumentType from "../models/DocumentType.js";
import User from "../models/User.js";
import WalletTransaction from "../models/WalletTransaction.js";
import { DocumentError } from "./documentConfigService.js";
import { evaluateEligibility } from "./documentEligibilityService.js";
import { issueForRequest } from "./documentIssueService.js";
import { requestView, routeToApprover } from "./documentRequestService.js";
import { createNotification, notifyRole } from "./notificationService.js";
import { paymobRuntime, refundTransaction } from "./paymobAdapter.js";

/*
| Feature 4, step 4: advisors and the Coordinator decide on requests.
| A request waits for one role at a time. Approving passes it on (advisor, then coordinator) and the last approval
| issues the document. Rejecting gives the fee back to where it came from. Asking for more information pauses it
| until the student answers.
*/

const fail = (status, code, message) => {
  throw new DocumentError(status, code, message);
};
const ROLE_LABEL = { advisor: "advisor", coordinator: "Coordinator" };
const money = (n) => `${Number(n).toFixed(Number.isInteger(n) ? 0 : 2)} EGP`;
const link = "/documents?tab=requests";

const event = (type, summary, request, actor) =>
  DocumentEvent.create({ documentType: request.documentType, request: request._id, eventType: type, actor, summary: `${request.requestId}: ${summary}` });

/* ------------------------------------------------------------------------------------ the queue */

async function visibleFilter(user) {
  if (user.role === "coordinator") return {};
  // an advisor sees only the students they advise
  const students = await User.find({ assignedAdvisor: user._id }).select("_id").lean();
  return { student: { $in: students.map((s) => s._id) } };
}

function row(r, student) {
  return {
    id: String(r._id),
    requestId: r.requestId,
    typeKey: r.typeKey,
    typeName: r.typeName,
    purpose: r.purpose,
    status: r.status,
    awaiting: r.awaiting,
    studentName: student?.fullName ?? "Student",
    studentId: student?.studentId ?? "",
    submittedAt: r.submittedAt,
    decidedAt: [...(r.approvals ?? [])].reverse().find((a) => a.approver)?.decidedAt ?? null,
    myDecision: null,
  };
}

// scope "pending": needs this person; "accepted" / "rejected": what this person already decided
export async function listForReview(user, scope = "pending") {
  const students = new Map();
  const attach = async (requests) => {
    const users = await User.find({ _id: { $in: requests.map((r) => r.student) } }).select("fullName studentId").lean();
    users.forEach((u) => students.set(String(u._id), u));
  };
  if (scope === "accepted" || scope === "rejected") {
    const wanted = scope === "accepted" ? "approved" : "rejected";
    const requests = await DocumentRequest.find({ approvals: { $elemMatch: { approver: user._id, decision: wanted } } }).sort({ updatedAt: -1 }).limit(100).lean();
    await attach(requests);
    return requests.map((r) => ({ ...row(r, students.get(String(r.student))), myDecision: wanted }));
  }
  const requests = await DocumentRequest.find({ ...(await visibleFilter(user)), awaiting: user.role, status: { $in: ["Pending", "MoreInfoNeeded"] } }).sort({ submittedAt: 1 }).lean();
  await attach(requests);
  return requests.map((r) => row(r, students.get(String(r.student))));
}

async function loadForReviewer(user, id) {
  const request = mongoose.isValidObjectId(id) ? await DocumentRequest.findById(id) : null;
  if (!request) fail(404, "REQUEST_NOT_FOUND", "That request does not exist.");
  const student = await User.findById(request.student).lean();
  const mine = user.role === "coordinator" || String(student?.assignedAdvisor) === String(user._id);
  const touched = request.approvals.some((a) => String(a.approver) === String(user._id));
  if (!mine && !touched) fail(404, "REQUEST_NOT_FOUND", "That request does not exist.");
  return { request, student };
}

const canAct = (request, user) => request.awaiting === user.role && request.status === "Pending";

export async function getForReview(user, id) {
  const { request, student } = await loadForReviewer(user, id);
  const [type, template, advisor, events] = await Promise.all([
    DocumentType.findById(request.documentType).lean(),
    DocumentTemplate.findOne({ key: request.templateKey, active: true }).select("body").lean(),
    student.assignedAdvisor ? User.findById(student.assignedAdvisor).select("fullName").lean() : null,
    DocumentEvent.find({ request: request._id }).sort({ createdAt: 1 }).lean(),
  ]);
  const checks = type ? await evaluateEligibility(student, type.eligibility) : [];
  const approvers = await User.find({ _id: { $in: request.approvals.map((a) => a.approver) } }).select("fullName").lean();
  const names = new Map(approvers.map((a) => [String(a._id), a.fullName]));
  return {
    request: {
      ...requestView(request),
      approvalFlow: request.approvalFlow,
      paidBy: request.paymentMethod,
      decisions: request.approvals.map((a) => ({ role: a.role, decision: a.decision, reason: a.reason, by: names.get(String(a.approver)) ?? "", at: a.decidedAt })),
      replies: request.studentReplies,
    },
    student: { name: student.fullName, studentId: student.studentId ?? "", faculty: student.faculty ?? "", major: student.major ?? "", semester: student.currentSemester ?? null, gpa: student.gpa ?? null, advisor: advisor?.fullName ?? "" },
    checks: checks.map((c) => ({ label: c.label, met: c.met, reason: c.reason })),
    needsRecommendation: user.role === "advisor" && Boolean(template?.body.includes("{{recommendationText}}")),
    canAct: canAct(request, user),
    waitingForStudent: request.status === "MoreInfoNeeded",
    history: events.map((e) => ({ type: e.eventType, summary: e.summary, at: e.createdAt })),
  };
}

/* -------------------------------------------------------------------------------------- refund */

// The fee goes back the way it came. Returns what happened so the student can be told.
async function refund(request) {
  if (request.paymentStatus !== "Paid" || request.fee <= 0) return "none";
  if (request.paymentMethod === "wallet") {
    const user = await User.findByIdAndUpdate(request.student, { $inc: { walletBalance: request.fee } }, { returnDocument: "after" }).select("walletBalance");
    await WalletTransaction.create({ student: request.student, type: "credit", amount: request.fee, description: `Refund: ${request.typeName} (${request.requestId})`, balanceAfter: user.walletBalance, relatedType: "documentRequest", relatedId: request._id });
    request.paymentStatus = "Refunded";
    return "wallet";
  }
  if (request.paymentMethod === "card") {
    const runtime = paymobRuntime();
    const ok = await refundTransaction({ config: runtime.config, fetchImpl: runtime.fetchImpl, transactionId: request.gateway?.transactionId, amountPiastres: request.gateway?.amountPiastres });
    if (ok) {
      request.paymentStatus = "Refunded";
      return "card";
    }
    await event("Refund needs attention", `The card refund of ${money(request.fee)} (Paymob transaction ${request.gateway?.transactionId}) could not be completed automatically.`, request);
    await notifyRole("administrator", { title: "Card refund needs attention", message: `Request ${request.requestId} was rejected but the card refund of ${money(request.fee)} failed (Paymob transaction ${request.gateway?.transactionId}). Refund it in the Paymob dashboard.`, type: "document", link: "/document-types" });
    return "pending";
  }
  return "none";
}

const refundSentence = { wallet: ` ${"The fee was returned to your wallet."}`, card: " The fee is being returned to your card.", pending: " Your card refund is being processed by the university.", none: "" };

/* ------------------------------------------------------------------------------------ deciding */

export async function decide(user, id, body = {}) {
  const { request } = await loadForReviewer(user, id);
  if (!canAct(request, user)) fail(409, "NOT_YOUR_TURN", request.status === "MoreInfoNeeded" ? "This request is waiting for the student to answer." : "This request is not waiting for you.");
  const decision = { approve: "approved", reject: "rejected", moreInfo: "moreInfo" }[body.decision];
  if (!decision) fail(400, "INVALID_DECISION", "Choose approve, reject or ask for more information.");
  const reason = String(body.reason ?? "").trim();
  if (decision !== "approved" && (reason.length < 5 || reason.length > 500)) fail(400, "REASON_REQUIRED", decision === "rejected" ? "Tell the student why it is rejected, in 5 to 500 characters." : "Write what you need from the student, in 5 to 500 characters.");

  const entry = { role: user.role, approver: user._id, decision, reason: decision === "approved" ? reason : reason, decidedAt: new Date() };

  if (decision === "approved") {
    const template = await DocumentTemplate.findOne({ key: request.templateKey, active: true }).select("body").lean();
    if (user.role === "advisor" && template?.body.includes("{{recommendationText}}")) {
      const text = String(body.recommendationText ?? "").trim();
      if (text.length < 40 || text.length > 1500) fail(400, "RECOMMENDATION_REQUIRED", "Write the recommendation, between 40 and 1500 characters. It is printed on the letter.");
      entry.recommendationText = text;
    }
    const flow = request.approvalFlow;
    const next = flow[flow.indexOf(user.role) + 1] ?? null;
    const updated = await DocumentRequest.findOneAndUpdate(
      { _id: request._id, status: "Pending", awaiting: user.role },
      { $push: { approvals: entry }, $set: next ? { awaiting: next } : { status: "Approved", awaiting: null } },
      { returnDocument: "after" },
    );
    if (!updated) fail(409, "NOT_YOUR_TURN", "Someone else already decided on this request.");
    const student = await User.findById(updated.student).lean();
    await event(`Approved by the ${ROLE_LABEL[user.role]}`, `${user.fullName} approved it.`, updated, user._id);
    if (next) {
      await routeToApprover(updated, student);
      await createNotification({ recipient: student._id, title: `Request approved by the ${ROLE_LABEL[user.role]}`, message: `Your request ${updated.requestId} for "${updated.typeName}" was approved and is now with the ${ROLE_LABEL[next]}.`, type: "document", link });
    } else {
      await issueForRequest(updated);
    }
    return { request: requestView(await DocumentRequest.findById(updated._id)) };
  }

  if (decision === "moreInfo") {
    const updated = await DocumentRequest.findOneAndUpdate({ _id: request._id, status: "Pending", awaiting: user.role }, { $push: { approvals: entry }, $set: { status: "MoreInfoNeeded" } }, { returnDocument: "after" });
    if (!updated) fail(409, "NOT_YOUR_TURN", "Someone else already decided on this request.");
    await event("More information asked", `${user.fullName} asked: ${reason}`, updated, user._id);
    await createNotification({ recipient: updated.student, title: "More information needed", message: `About your request ${updated.requestId} ("${updated.typeName}"): ${reason}`, type: "document", link });
    return { request: requestView(updated) };
  }

  // rejected: close the request first, then give the money back
  const updated = await DocumentRequest.findOneAndUpdate({ _id: request._id, status: "Pending", awaiting: user.role }, { $push: { approvals: entry }, $set: { status: "Rejected", awaiting: null, open: false } }, { returnDocument: "after" });
  if (!updated) fail(409, "NOT_YOUR_TURN", "Someone else already decided on this request.");
  const refunded = await refund(updated);
  await updated.save();
  await event("Rejected", `${user.fullName} rejected it: ${reason}.${refunded === "none" ? "" : ` Refund: ${refunded}.`}`, updated, user._id);
  await createNotification({ recipient: updated.student, title: "Request rejected", message: `Your request ${updated.requestId} for "${updated.typeName}" was rejected by the ${ROLE_LABEL[user.role]}. Reason: ${reason}.${refundSentence[refunded]}`, type: "document", link });
  return { request: requestView(updated) };
}

/* ------------------------------------------------------------------------------ student answers */

export async function respondToQuestion(user, id, message) {
  const text = String(message ?? "").trim();
  if (text.length < 2 || text.length > 1000) fail(400, "MESSAGE_REQUIRED", "Write your answer, up to 1000 characters.");
  const request = mongoose.isValidObjectId(id) ? await DocumentRequest.findOne({ _id: id, student: user._id }) : null;
  if (!request) fail(404, "REQUEST_NOT_FOUND", "That request does not exist.");
  const updated = await DocumentRequest.findOneAndUpdate({ _id: request._id, status: "MoreInfoNeeded" }, { $push: { studentReplies: { message: text } }, $set: { status: "Pending" } }, { returnDocument: "after" });
  if (!updated) fail(409, "NOT_WAITING", "This request is not waiting for an answer.");
  await event("Student answered", `The student answered: ${text}`, updated, user._id);
  const student = await User.findById(updated.student).lean();
  await routeToApprover(updated, student);
  return { request: requestView(updated) };
}
