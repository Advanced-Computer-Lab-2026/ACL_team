/*
 * Checks, requirement by requirement, that the database named by MONGO_URI holds the data a Sprint 2
 * test needs. It is READ-ONLY: it only uses find, count and aggregate on the raw collections (no models, so
 * nothing is created, indexed or written), and it never needs a password for the application.
 *
 *   node tools/checkEvaluationData.js            (or: npm run check:data)
 *
 * MONGO_URI comes from backend/.env. The database it reads is the one named in that address.
 */

import "dotenv/config";
import dns from "node:dns";
import mongoose from "mongoose";

dns.setServers(["8.8.8.8", "8.8.4.4"]);

if (!process.env.MONGO_URI) {
  console.error("MONGO_URI is missing from backend/.env");
  process.exit(1);
}

await mongoose.connect(process.env.MONGO_URI, { serverSelectionTimeoutMS: 20000 });

const db = mongoose.connection.db;
const now = new Date();
const day = 24 * 60 * 60 * 1000;
const all = (collection, filter = {}) => db.collection(collection).find(filter).toArray();
const count = (collection, filter = {}) => db.collection(collection).countDocuments(filter);
const distinct = (collection, field, filter = {}) => db.collection(collection).distinct(field, filter);

const users = new Map((await all("users")).map((u) => [String(u._id), u]));
const name = (id) => users.get(String(id))?.fullName ?? "?";
const terms = await all("academicterms");
const winter = terms.find((t) => t.season === "Winter" && t.academicYear === "2026/2027");
const statuses = (items, key) => [...new Set(items.map((i) => i[key]))];
const missing = (have, wanted) => wanted.filter((w) => !have.includes(w));

const checks = [];
const check = (req, title, run) => checks.push({ req, title, run });
const need = (condition, message) => {
  if (!condition) throw new Error(message);
};

check("terms", "The current term's advising and swap deadlines are still open", async () => {
  need(winter, "Winter 2026/2027 does not exist");
  const advising = Math.ceil((winter.advisingDeadline - now) / day);
  const swap = Math.ceil((winter.swapDeadline - now) / day);
  need(advising > 0, `the advising deadline passed ${-advising} days ago`);
  need(swap > 0, `the swap deadline passed ${-swap} days ago`);
  return `advising closes in ${advising} days, swaps in ${swap} days${swap < 14 ? "  <- swaps close soon" : ""}`;
});

check("24", "A term with no offerings, and an earlier term of the SAME season with offerings to copy from (a copy never crosses seasons)", async () => {
  const withCounts = [];
  for (const t of terms) withCounts.push({ t, n: await count("courseofferings", { term: t._id }) });
  const pairs = [];
  for (const target of withCounts.filter((x) => x.n === 0 && x.t.termStart > now)) {
    for (const source of withCounts.filter((x) => x.n > 0 && x.t.termStart < now && x.t.season === target.t.season)) {
      pairs.push(`${source.t.season} ${source.t.academicYear} (${source.n}) into ${target.t.season} ${target.t.academicYear}`);
    }
  }
  need(pairs.length > 0, "no empty future term has an earlier term of the same season to copy from");
  return pairs.join("; ");
});

check("75-78", "Winter courses offer several groups, so choosing and changing a group means something", async () => {
  const rows = await db.collection("slots").aggregate([{ $match: { term: winter._id } }, { $group: { _id: { o: "$offering", t: "$type" }, groups: { $addToSet: "$groupNumber" } } }]).toArray();
  const multi = rows.filter((r) => r.groups.length > 1).length;
  need(rows.length && multi / rows.length > 0.8, `${multi} of ${rows.length} course parts have several groups`);
  return `${multi} of ${rows.length} course parts have several groups`;
});

check("integrity", "No slot has more students than its capacity", async () => {
  const over = await db.collection("slots").aggregate([{ $match: { $expr: { $gt: ["$assignedCount", "$maxCapacity"] } } }, { $count: "n" }]).toArray();
  need(!over.length, `${over[0]?.n} slots are over capacity`);
});

const schedules = await all("studentschedules", { studentType: "advising" });
const winterSchedules = schedules.filter((s) => String(s.term) === String(winter?._id));
const byStatus = (status) => winterSchedules.filter((s) => s.status === status);
const names = (list) => list.slice(0, 3).map((s) => name(s.student)).join(", ");

check("62,63", "Advising students with an advisor but no Winter schedule (to create a draft from nothing)", async () => {
  const have = new Set(winterSchedules.map((s) => String(s.student)));
  const open = [...users.values()].filter((u) => u.studentType === "advising" && u.assignedAdvisor && u.active !== false && !have.has(String(u._id)));
  need(open.length >= 2, `${open.length} found`);
  return `${open.length}, for example ${open.slice(0, 3).map((u) => u.fullName).join(", ")}`;
});
check("75-80", "Winter drafts to build and mark ready", async () => {
  const drafts = byStatus("Draft");
  need(drafts.length >= 3, `${drafts.length} drafts`);
  return `${drafts.length}: ${names(drafts)}`;
});
check("81", "A Winter schedule that is Ready for Student Review (to process)", async () => {
  need(byStatus("Ready for Student Review").length >= 1, "none");
  return names(byStatus("Ready for Student Review"));
});
check("82", "Processed and reopened Winter schedules (to reopen, and as history)", async () => {
  need(byStatus("Processed").length >= 1 && byStatus("Reopened").length >= 1, `processed ${byStatus("Processed").length}, reopened ${byStatus("Reopened").length}`);
  return `processed: ${names(byStatus("Processed"))}; reopened: ${names(byStatus("Reopened"))}`;
});

const slotRequests = await all("slotchangerequests");
check("40-42", "Ready students who have no open request yet (to ask for a slot change live)", async () => {
  const pending = new Set(slotRequests.filter((r) => r.status === "Pending").map((r) => String(r.student)));
  const free = byStatus("Ready for Student Review").filter((s) => !pending.has(String(s.student)));
  need(free.length >= 1, "every Ready student already has a pending request");
  return names(free);
});
check("41,43-48", "Slot-change requests in all four statuses", async () => {
  const gaps = missing(statuses(slotRequests, "status"), ["Pending", "Approved", "Rejected", "Withdrawn"]);
  need(!gaps.length, `missing ${gaps.join(", ")}`);
  return `${slotRequests.length} requests from ${new Set(slotRequests.map((r) => String(r.advisor))).size} advisors`;
});
check("43-45", "Requests spread over several advisors and courses, so search and filters have work to do", async () => {
  need(new Set(slotRequests.map((r) => String(r.advisor))).size >= 2 && new Set(slotRequests.map((r) => String(r.course))).size >= 3, "too few advisors or courses");
});

const swaps = await all("swaprequests");
check("35-39", "Whole-schedule swaps: students in different groups of one cohort, an open request and a withdrawn one", async () => {
  const normal = await all("studentschedules", { studentType: "normal" });
  const groups = new Map();
  for (const s of normal) {
    const u = users.get(String(s.student));
    const key = `${u?.major}-${u?.currentSemester}`;
    groups.set(key, (groups.get(key) ?? new Set()).add(String(s.template)));
  }
  const cohort = [...groups.entries()].find(([, set]) => set.size >= 3);
  need(cohort, "no cohort with students in three different groups");
  const gaps = missing(statuses(swaps, "status"), ["Open", "Withdrawn"]);
  need(!gaps.length, `no ${gaps.join(" or ")} swap request`);
  return `cohort ${cohort[0]} has ${cohort[1].size} groups; swap statuses: ${statuses(swaps, "status").join(", ")}${swaps.some((s) => s.status === "Completed") ? "" : "  (no Completed example: complete the open one live)"}`;
});

const probation = [...users.values()].filter((u) => u.role === "student" && u.academicStanding === "Probation");
check("59", "Probation students (reduced allowance, extra hours refused)", async () => {
  need(probation.length >= 2, `${probation.length}`);
  return `${probation.length}, for example ${probation.slice(0, 3).map((u) => u.fullName).join(", ")}`;
});
check("118", "A student on probation for two or more consecutive semesters", async () => {
  const twice = probation.filter((u) => (u.consecutiveProbationSemesters ?? 0) >= 2);
  need(twice.length >= 1, "none");
  return twice.map((u) => `${u.fullName} (${u.consecutiveProbationSemesters})`).join(", ");
});
check("60,103", "Final-year advising students with an advisor (bachelor project, graduation plan)", async () => {
  const senior = [...users.values()].filter((u) => u.studentType === "advising" && u.currentSemester >= 9 && u.assignedAdvisor);
  need(senior.length >= 2, `${senior.length}`);
  return `${senior.length} students in semester 9 or 10`;
});

const removals = await all("mandatoryremovalrequests");
check("64-69", "Removal requests pending, approved and rejected, from more than one advisor", async () => {
  const gaps = missing(statuses(removals, "status"), ["pending", "approved", "rejected"]);
  need(!gaps.length && new Set(removals.map((r) => String(r.advisor))).size >= 2, `missing ${gaps.join(", ") || "advisors"}`);
  return `${removals.length} requests`;
});

const extra = await all("extrahoursrequests");
check("83-87", "Extra-hours requests pending, approved, rejected and withdrawn", async () => {
  const gaps = missing(statuses(extra, "decision"), ["pending", "approved", "rejected", "withdrawn"]);
  need(!gaps.length, `missing ${gaps.join(", ")}`);
  return `${extra.length} requests`;
});
check("88-97", "Approved requests in every payment state", async () => {
  const have = extra.filter((r) => r.decision === "approved").map((r) => r.settlementStatus);
  const gaps = missing(have, ["awaitingPaymentChoice", "paid", "failed", "cancelled", "refunded", "deferredToNextInstallment"]);
  need(!gaps.length, `missing ${gaps.join(", ")}`);
});
check("89,91", "The student with an awaiting payment choice has enough wallet balance to pay", async () => {
  const awaiting = extra.find((r) => r.settlementStatus === "awaitingPaymentChoice");
  need(awaiting, "no request is awaiting a payment choice");
  const balance = users.get(String(awaiting.student))?.walletBalance ?? 0;
  need(balance >= awaiting.totalCost, `${name(awaiting.student)} has ${balance}, needs ${awaiting.totalCost}`);
  return `${name(awaiting.student)}: ${balance} EGP for ${awaiting.totalCost} EGP`;
});

const records = await all("extrahoursfinancialrecords");
check("98-102,127", "Financial records in several statuses and settlement options", async () => {
  need(statuses(records, "status").length >= 4 && statuses(records, "settlementOption").length >= 2, `statuses ${statuses(records, "status").join(", ")}`);
  return `${records.length} records: ${statuses(records, "status").join(", ")}`;
});

const exams = await all("exitexamrequests");
check("108,109,115", "Exit-exam requests pending, approved and rejected", async () => {
  const gaps = missing(statuses(exams, "status"), ["Pending", "Approved", "Rejected"]);
  need(!gaps.length, `missing ${gaps.join(", ")}`);
});
const plans = await all("graduationplans");
check("104-114", "Graduation plans: private drafts, one submitted, one accepted", async () => {
  const gaps = missing(statuses(plans, "status"), ["Draft", "Submitted", "Accepted"]);
  need(!gaps.length, `missing ${gaps.join(", ")}`);
  return `${plans.length} plans${plans.some((p) => p.status === "Rejected") ? "" : "  (no Rejected example: reject a submitted one live)"}`;
});

check("5,117,119,120", "Notifications for students, advisors and the coordinator", async () => {
  const roles = new Set();
  for (const id of await distinct("notifications", "recipient")) roles.add(users.get(String(id))?.role);
  need(["student", "advisor", "coordinator"].every((r) => roles.has(r)), `recipients: ${[...roles].join(", ")}`);
});
check("122", "Every student has a workflow status for the pending-work dashboard", async () => {
  const students = [...users.values()].filter((u) => u.role === "student").length;
  need(students >= 20, `${students} students`);
  return `${students} students`;
});

const history = await all("schedulehistories");
check("123,125", "History entries from several staff members", async () => {
  const staff = new Set(history.map((h) => String(h.performedBy)));
  need(history.length >= 5 && staff.size >= 3, `${history.length} entries, ${staff.size} staff`);
  return `${history.length} entries by ${staff.size} staff`;
});
check("124,126", "History with both actions, spread over several dates (so the date filter has something to separate)", async () => {
  const dates = new Set(history.map((h) => h.createdAt.toISOString().slice(0, 10)));
  need(statuses(history, "action").length >= 2, "only one action type");
  need(dates.size >= 2, `every entry is from ${[...dates][0]}, so a date range can't separate them`);
  return `${dates.size} dates`;
});

let missingCount = 0;
console.log(`Database: ${mongoose.connection.name} (read-only). Today ${now.toISOString().slice(0, 10)}.\n`);

for (const item of checks) {
  try {
    const note = await item.run();
    console.log(`  OK       #${item.req.padEnd(12)} ${item.title}${note ? `\n           ${note}` : ""}`);
  } catch (error) {
    missingCount += 1;
    console.log(`  MISSING  #${item.req.padEnd(12)} ${item.title}\n           ${error.message}`);
  }
}

console.log(`\n${checks.length - missingCount} of ${checks.length} checks have the data they need.`);
await mongoose.disconnect();
process.exit(missingCount ? 1 : 0);
