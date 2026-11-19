/*
 * Checks, through the running API, that the data every Sprint 2 requirement needs is there and that the
 * requirement's page or endpoint answers with it. It READS only (plus one dry run of the offering copy,
 * which writes nothing), so it is safe to run against the shared database.
 *
 *   npm run seed:verify -- --base http://localhost:5000
 *
 * UNIFIED_SEED_PASSWORD must be set in the shell (the shared development password).
 * The backend must be running on the database that was topped up.
 */

const argv = process.argv.slice(2);
const base = `${(argv[argv.indexOf("--base") + 1] ?? "http://localhost:5000").replace(/\/$/, "")}/api`;
const password = process.env.UNIFIED_SEED_PASSWORD;

if (!password) {
  console.error("Set UNIFIED_SEED_PASSWORD in the shell (the shared development password).");
  process.exit(1);
}

const sessions = new Map();

async function login(email) {
  if (sessions.has(email)) return sessions.get(email);

  const response = await fetch(`${base}/auth/login`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ email, password }) });
  const body = await response.json().catch(() => ({}));

  if (!response.ok) throw new Error(`cannot log in as ${email} (${response.status})`);

  sessions.set(email, { token: body.token, user: body.user });
  return sessions.get(email);
}

async function call(email, path, options = {}) {
  const { token } = await login(email);
  const response = await fetch(`${base}${path}`, { ...options, headers: { authorization: `Bearer ${token}`, "content-type": "application/json", ...(options.headers ?? {}) } });
  const text = await response.text();
  let body = null;

  try {
    body = JSON.parse(text);
  } catch {
    body = text;
  }

  return { status: response.status, body, text, type: response.headers.get("content-type") ?? "" };
}

const has = (value, text) => JSON.stringify(value).includes(text);
const arr = (body, key) => (Array.isArray(body) ? body : Array.isArray(body?.[key]) ? body[key] : Object.values(body ?? {}).find(Array.isArray) ?? []);
const need = (condition, message) => {
  if (!condition) throw new Error(message);
};

const COORD = "coordinator@guc.edu.eg";
const ADMIN = "admin@guc.edu.eg";
const student = (first, last) => `${first}.${last}@student.guc.edu.eg`;
const advisor = (first) => `${first}@guc.edu.eg`;

const checks = [];
const check = (req, name, run) => checks.push({ req, name, run });

/* ---- offerings */
check("24", "Copy Winter 2025/2026 offerings to Winter 2027/2028 (dry run)", async () => {
  const terms = arr((await call(ADMIN, "/terms")).body, "terms");
  const find = (year, season) => terms.find((t) => t.academicYear === year && t.season === season)?._id;
  const source = find("2025/2026", "Winter");
  const target = find("2027/2028", "Winter");

  need(source && target, "the source or target term is missing");

  const result = await call(ADMIN, "/course-offerings/duplicate", { method: "POST", body: JSON.stringify({ sourceTerm: source, targetTerm: target, dryRun: true }) });

  need(result.status === 200, `answered ${result.status}`);
  need(/would be copied/.test(result.body.message), result.body.message);
  return result.body.message;
});

/* ---- swaps */
check("34", "A normal student sees eligible swap groups", async () => {
  const result = await call(student("hana", "khaled"), "/me/eligible-swap-groups");
  need(result.status === 200, `answered ${result.status}`);
  return `${arr(result.body, "groups").length} group(s)`;
});
check("35,38", "Tarek has an OPEN swap request in his list", async () => need(has((await call(student("tarek", "younes"), "/swap-requests/mine")).body, '"status":"Open"'), "no Open request"));
check("36", "Salma Gamal can see the open request to complete", async () => {
  const result = await call(student("salma", "gamal"), "/swap-requests/open");
  need(arr(result.body, "requests").length >= 1, "no completable request");
});
check("37,38", "Mostafa has a COMPLETED swap", async () => need(has((await call(student("mostafa", "reda"), "/swap-requests/mine")).body, '"status":"Completed"'), "no Completed request"));
check("38,39", "Jana has a WITHDRAWN swap", async () => need(has((await call(student("jana", "wael"), "/swap-requests/mine")).body, '"status":"Withdrawn"'), "no Withdrawn request"));

/* ---- slot changes */
check("40", "A Ready student may request a slot change", async () => need((await call(student("reem", "salah"), "/slot-change-requests/options")).body.eligible === true, "not eligible"));
check("40", "A Draft student may NOT (refusal explains why)", async () => {
  const body = (await call(student("youssef", "samir"), "/slot-change-requests/options")).body;
  need(body.eligible === false && body.reason, "should be refused with a reason");
  return body.reason;
});
for (const [first, last, status] of [["ibrahim", "fawzy", "Pending"], ["dalia", "yasser", "Rejected"], ["hossam", "magdy", "Withdrawn"], ["nada", "samy", "Approved"]]) {
  check("41", `${first} sees a ${status} request`, async () => need(has((await call(student(first, last), "/slot-change-requests/mine")).body, `"status":"${status}"`), `no ${status} request`));
}
check("43", "Coordinator sees every slot-change request", async () => {
  const body = (await call(COORD, "/slot-change-requests/staff")).body;
  need(body.counts.All >= 4, `only ${body.counts.All}`);
  return JSON.stringify(body.counts);
});
check("43", "An advisor sees only their own students' requests", async () => {
  const mine = (await call(advisor("sara.ahmed"), "/slot-change-requests/staff")).body;
  const all = (await call(COORD, "/slot-change-requests/staff")).body;
  need(mine.counts.All >= 1 && mine.counts.All < all.counts.All, `${mine.counts.All} of ${all.counts.All}`);
  return `${mine.counts.All} of ${all.counts.All}`;
});
check("45", "Filter by status Pending", async () => {
  const requests = (await call(COORD, "/slot-change-requests/staff?status=Pending")).body.requests;
  need(requests.length >= 1 && requests.every((r) => r.status === "Pending"), "the filter did not narrow the list");
});
check("46,47", "Open a request's details", async () => {
  const list = (await call(COORD, "/slot-change-requests/staff?status=Pending")).body.requests;
  const detail = await call(COORD, `/slot-change-requests/staff/${list[0].id}`);
  need(detail.status === 200, `answered ${detail.status}`);
  return `fields: ${Object.keys(detail.body).slice(0, 6).join(", ")}`;
});

/* ---- advising summary, drafts, steps */
check("59", "Probation student: advising reason and a reduced allowance", async () => {
  const { user } = await login(student("dalia", "yasser"));
  const body = (await call(advisor("sara.ahmed"), `/advising/students/${user._id}/overview`)).body;
  need(/probation/i.test(body.advisingReason?.label ?? ""), "advising reason is not probation");
  need(body.creditHourAllowance?.onProbation === true, "allowance is not reduced");
  return `${body.creditHourAllowance.allowedHours} hours`;
});
check("60", "A final-year student is eligible for the bachelor project", async () => {
  const { user } = await login(student("mona", "tarek"));
  const body = (await call(advisor("mohamed.hassan"), `/advising/students/${user._id}/overview`)).body;
  need(body.bachelorProject?.eligible === true, `not eligible: ${(body.bachelorProject?.reasons ?? []).join("; ").slice(0, 120)}`);
});
check("75,76", "A complete draft: every group is assigned", async () => {
  const body = (await call(COORD, "/advising-schedules/students/64-12379")).body;
  need(body.progress.required > 0 && body.progress.assigned === body.progress.required, JSON.stringify(body.progress));
  return `${body.progress.assigned} of ${body.progress.required} groups`;
});
check("75", "A Spring draft opens when the draft page passes its term", async () => {
  const terms = arr((await call(ADMIN, "/terms")).body, "terms");
  const spring = terms.find((t) => t.academicYear === "2026/2027" && t.season === "Spring")?._id;
  const body = await call(advisor("karim.adel"), `/advising-schedules/students/64-12373?termId=${spring}`);
  need(body.status === 200 && body.body.courses.length >= 1, `answered ${body.status}`);
  return `${body.body.courses.length} courses`;
});
check("80", "A complete draft can be marked ready", async () => {
  const body = (await call(COORD, "/advising-schedules/students/64-12382/workflow")).body;
  need(body.actions.markReady.allowed === true, `${body.actions.markReady.reason} ${(body.issues ?? []).map((i) => i.message).join("; ").slice(0, 160)}`);
});
check("81", "A Ready schedule can be processed", async () => need((await call(COORD, "/advising-schedules/students/64-12350/workflow")).body.actions.process.allowed === true, "not allowed"));
check("82", "A reopened schedule is a Draft with the reopening in its history", async () => {
  const body = (await call(COORD, "/advising-schedules/students/64-12372/workflow")).body;
  need(body.status === "Draft" && has(body.history, "Reopened"), `${body.status}`);
});

/* ---- extra hours, removals, wallet */
check("83-87", "Extra-hours requests in pending, approved and rejected states", async () => {
  const list = arr((await call(COORD, "/advising/extra-hours-requests")).body, "requests");
  for (const decision of ["pending", "approved", "rejected"]) need(list.some((r) => r.decision === decision), `no ${decision} request`);
  return `${list.length} requests`;
});
check("88,90", "An approved request that still awaits the student's payment choice", async () => {
  const list = arr((await call(COORD, "/advising/extra-hours-requests")).body, "requests");
  need(list.some((r) => r.settlementStatus === "awaitingPaymentChoice"), "none awaiting a payment choice");
});
check("89,91", "Wallet payment reduced the student's balance", async () => {
  const body = (await call(student("ali", "hesham"), "/me/wallet")).body;
  need(body.balance < 5000 && has(body.transactions, "debit"), `balance ${body.balance}`);
  return `balance ${body.balance}`;
});
check("92,97", "A deferred (next installment) request exists", async () => {
  const list = arr((await call(COORD, "/advising/extra-hours-requests")).body, "requests");
  need(list.some((r) => r.settlementStatus === "deferredToNextInstallment"), "none deferred");
});
check("98-101", "Financial records include a paid and a deferred one", async () => {
  const records = arr((await call(COORD, "/extra-hours/financial-records")).body, "records");
  need(records.some((r) => r.status === "paid") && records.some((r) => r.status === "deferred"), `${records.length} records`);
  return `${records.length} records`;
});
check("65-69", "Removal requests in pending, approved and rejected states", async () => {
  const body = (await call(COORD, "/advising/coordinator/mandatory-removals")).body;
  for (const status of ["pending", "approved", "rejected"]) need(has(body, `"status":"${status}"`), `no ${status} request`);
});

/* ---- plans and exit exams */
check("108,109", "Exit-exam requests in pending, approved and rejected states", async () => {
  const requests = (await call(COORD, "/exit-exams/coordinator")).body.requests;
  for (const status of ["Pending", "Approved", "Rejected"]) need(requests.some((r) => r.status === status), `no ${status} request`);
});
check("115", "The student sees the approved exit exam", async () => need(has((await call(student("yara", "essam"), "/exit-exams/my")).body, "Approved"), "not Approved"));
check("110-112", "Submitted and accepted plans (drafts stay private)", async () => {
  const body = (await call(COORD, "/graduation-plans/coordinator")).body;
  need(has(body, "Submitted") && has(body, "Accepted"), "missing a status");
  need(!has(body, '"status":"Draft"'), "a private draft is visible to the coordinator");
});
check("114", "The student sees their accepted plan", async () => need((await call(student("mona", "tarek"), "/graduation-plans/my")).status === 200, "no accepted plan"));

/* ---- dashboards and history */
check("122", "Pending-work dashboard covers every student", async () => {
  const totals = (await call(COORD, "/pending-work")).body.totals;
  need(totals.students >= 41, `only ${totals.students}`);
  return `${totals.students} students, ${totals.awaitingAction} awaiting action`;
});
check("123", "Global history has entries with every field", async () => {
  const entries = (await call(COORD, "/schedule-history")).body.entries;
  need(entries.length >= 3, `${entries.length} entries`);
  for (const key of ["studentId", "action", "scheduleVersion", "staffName", "staffEmail", "staffRole", "createdAt"]) need(key in entries[0], `missing ${key}`);
  return `${entries.length} entries`;
});
check("124", "Filter history by action", async () => {
  const entries = (await call(COORD, "/schedule-history?action=Reopened")).body.entries;
  need(entries.length >= 1 && entries.every((e) => e.action === "Reopened"), "filter wrong");
});
check("125", "Search history by student ID", async () => {
  const entries = (await call(COORD, "/schedule-history?q=64-12372")).body.entries;
  need(entries.length >= 1 && entries.every((e) => e.studentId === "64-12372"), "search wrong");
});
check("126", "Export the history as CSV", async () => {
  const result = await call(COORD, "/schedule-history/export");
  need(result.status === 200 && /csv/i.test(result.type), `${result.status} ${result.type}`);
});
check("5,117,119", "Students and staff have notifications", async () => {
  const notes = (await call(student("dalia", "yasser"), "/notifications")).body;
  need(arr(notes, "notifications").length >= 1, "no notification for Dalia");
});

/* ---- run */
let failed = 0;

for (const item of checks) {
  try {
    const note = await item.run();
    console.log(`  PASS  #${item.req.padEnd(8)} ${item.name}${note ? `  [${note}]` : ""}`);
  } catch (error) {
    failed += 1;
    console.log(`  FAIL  #${item.req.padEnd(8)} ${item.name}  [${String(error.message).slice(0, 200)}]`);
  }
}

console.log(`\n${checks.length - failed} of ${checks.length} checks passed.`);
process.exit(failed ? 1 : 0);
