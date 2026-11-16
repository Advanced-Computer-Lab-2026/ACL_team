# Sprint 2 test plan

How to use it: run the cases in order for one requirement group at a time. "Data" says which seeded account to use. If a case says **needs data**, the database does not have that yet (see section 2).

Read this first:
- It is written from the requirement sheet and the code. Cases for #24, #75-82, #59 and #123-126 were also checked in a browser. The others (written for teammates' features) were not run against the shared database, so confirm the expected result once before the evaluation and fix the plan if the app is right and the plan is wrong.
- Every account uses the shared development password, which the team keeps outside git.
- Test on the evaluation database, never on `scheduleDB`.

## 1. Accounts

| Role | Email |
|---|---|
| Coordinator | coordinator@guc.edu.eg |
| Administrator | admin@guc.edu.eg |
| Advisors | sara.ahmed, mohamed.hassan, nadia.ali, karim.adel, dina.samir (all @guc.edu.eg) |
| Students | firstname.lastname@student.guc.edu.eg |

Students in the baseline (from `backend/seed/unified/BASELINE.md`):

| Student | ID | State | Advisor |
|---|---|---|---|
| Youssef Samir | 64-12349 | Winter draft, missing CHEMt 102, wallet 5,000 EGP | Dina |
| Salma Adel | 64-12350 | Ready for Student Review, probation | Sara |
| Omar Mohamed | 64-12347 | Spring draft, mandatory selection, no slots | Nadia |
| Kareem Mostafa | 64-12351 | Spring draft, three failed mandatory courses | Mohamed |
| Mariam Hassan | 64-12346 | scheduling preferences only | Mohamed |
| Nour Ibrahim | 64-12348 | no schedule (34 h draft is rejected), probation | Karim |
| Ahmed Ali | 64-12345 | no schedule, failed courses | Sara |
| Laila Amr | 64-12354 | no schedule, probation | Karim |
| Adam Hany | 64-12353 | semester 9, **no advisor** | none |
| Farah Tarek | 64-12352 | inactive | Nadia |
| Hana Khaled, Omar Farouk, Kareem Zaki | 64-12355, 64-12357, 64-12361 | normal CS5, groups 1, 2, 3 | none |
| Selim Darwish | 64-12362 | normal DMET5, group 1 | none |
| Ziad Fathy, Mariam Nour | 64-12356, 64-12360 | normal, no schedule | none |

## 2. What the database needs so every case can run

The baseline has **no request documents** (no slot-change, swap, extra-hours, removal, exit-exam or plan records) and only a handful of advising students. Many cases (lists, search, filters, a second try) need more than one record.

| Requirement | What is missing | Add |
|---|---|---|
| #40-42 student slot change | only one Ready student (Salma, probation) | 2 more advising students at Ready for Student Review |
| #43-48 staff list, search, filter, approve | no slot-change requests | 6 requests: Pending, Approved, Rejected, Withdrawn, across 2 advisors, 3 courses and different dates. One replacement slot that is full and one that clashes. |
| #35-39 swaps | no requests, so nothing to complete or withdraw | one open request between two students; a completed one for the history list |
| #59-60 summary and bachelor project | no eligible student (Adam has no advisor) | give Adam an advisor, and a draft |
| #64-69 mandatory-course removal | no requests | 5 requests across 2 advisors and statuses |
| #75-82 slots, ready, process, reopen | one complete draft; one Ready; no Processed | a second complete draft, a Processed schedule, a spare Ready one |
| #83-97 extra hours and payment | no requests; one wallet | requests in Pending, Approved (awaiting payment choice), Deferred, Paid, Failed gateway, Cancelled |
| #98-102, 127 financial records | none | the 5 demo rows from `seedFinancialRecords.js` (safe to rerun) plus a refundable and a deferred one |
| #103-115 plans and exit exams | no near-graduation student with an advisor; no plans or exit-exam requests | 2 students close to graduation with an advisor; plans in Draft, Submitted, Accepted, Rejected; exit-exam requests Pending, Approved, Rejected; one student with exactly one remaining failed course |
| #117-121 notifications and emails | no probation history; nothing to remind | a probation student with two probation semesters; an open draft with the advising deadline close |
| #122 pending work | too few statuses | follows from the rows above |
| #123-126 history | no process or reopen entries | 6+ entries from different staff over several weeks (creating them live also works) |
| #24 copy offerings | fine: Winter 2025/2026 (6 offerings) and Spring 2026/2027 (23) as sources; Summer 2026/2027 and Winter 2027/2028 are empty targets | nothing |

Dates: the Winter term runs to 2027-02-28 (advising deadline) and swaps to 2027-01-31. If the evaluation falls after these, the advising and swap cases will say "closed", so check the dates first.

## 3. Test cases

Format: **ID.** case. Login. Steps. Expected.

### Offerings

**24.1** Copy offerings. Administrator. Offerings > Copy from term. Source Winter 2025/2026, target Winter 2027/2028. Run the preview, then the copy. Expected: 6 offerings would be copied; after copying they are unpublished drafts with empty seats; running again copies nothing.
**24.2** Wrong season. Administrator. Source Spring 2026/2027, target Winter 2027/2028. Expected: courses that do not fit are skipped with a reason.
**24.3** Target already started. Administrator. Target Winter 2026/2027. Expected: refused with a message. Source later than target is also refused.

### Swaps (#35-39), advising of normal students

**35.1** Submit a swap. Hana (group 1). Swap requests > pick group 2 > submit. Expected: current group and schedule are filled in and can't be edited; status Open.
**35.2** Not eligible. Selim (DMET). Expected: only DMET groups with the identical course set are offered; none for CS groups.
**36.1** See what I can complete. Omar Farouk (group 2). Expected: Hana's request is visible, without Hana's identity.
**36.2** Not visible to others. Kareem Zaki (group 3). Expected: not shown.
**37.1** Complete a swap. Omar Farouk. Complete Hana's request. Expected: both students' groups and slots are exchanged, seat counts unchanged, Hana's request becomes Completed.
**37.2** Cannot complete my own. Hana. Expected: no complete button.
**38.1** My requests. Hana. Expected: shows Open, Completed, Withdrawn statuses with groups. (Expired needs the deadline to pass, or time travel.)
**39.1** Withdraw. Hana with an Open request. Expected: becomes Withdrawn. A completed one has no withdraw button.
**35.3** After the deadline. Any. Expected: submitting is blocked with a message. (Needs a term whose swap deadline has passed.)

### Slot-change requests (#40-48)

**40.1** Request a change. Ready student (Salma). Slot changes > choose one slot > add a note > submit. Expected: request Pending; schedule status becomes Change Request Pending.
**40.2** Not allowed. Youssef (Draft). Expected: page explains slot changes open only at Ready for Student Review.
**40.3** After the advising deadline. Ready student. Expected: closed message.
**41.1** My requests. Salma. Expected: statuses and the advisor's response, naming any replacement slot.
**42.1** Withdraw. Salma, a Pending request. Expected: Withdrawn; schedule returns to Ready for Student Review. A decided request has no withdraw option.
**43.1** Advisor list. Sara. Expected: only requests from her students. Coordinator sees all.
**44.1** Search by student ID, name, course code. Coordinator. Expected: matching rows only.
**45.1** Filter by status, advisor, course, date. Coordinator. Expected: combined filters work and clear.
**46.1** Open details. Any staff. Expected: request details with the student's current slot.
**47.1** Compare alternatives. Open a Pending request. Expected: alternatives list remaining seats; full ones marked; clashing ones flagged.
**48.1** Approve. Advisor. Pick a replacement with free seats and no clash. Expected: student's schedule updated, both slots' seat counts change, request Approved with the response note.
**48.2** Reject. Advisor. Expected: Rejected with optional note; schedule unchanged.
**48.3** Full or clashing replacement. Expected: approval refused. (Known risk: the clash check only counts overlaps between slots that "share students"; test a clash with the student's other lecture and report it if it is accepted.)

### Draft schedules (#59-74)

**59.1** Advising summary. Coordinator. Student directory > Ahmed Ali > Advising Summary. Expected: reason, hour allowance, schedule status, project eligibility. Probation student (Salma) shows the 25% reduction and no increase.
**60.1** Bachelor project. Advisor of an eligible student (Adam, after an advisor is assigned). Add project, choose Winter or Spring. Expected: allowed up to two core and two humanities courses with it; other combinations refused.
**61.1** Mandatory candidates. Advisor. Ahmed Ali. Expected: failed and unattended courses listed as mandatory.
**62.1** Create a draft. Sara, Ahmed Ali. Expected: open draft created; preferences shown if any (try Mariam Hassan).
**63.1** Select mandatory courses. Sara, Ahmed Ali. Expected: chosen first, consume allowed hours; if they use all hours no others can be added.
**64.1** Request removal. Advisor. Mandatory course > request removal > give a reason. Expected: request created Pending.
**65-68.1** Coordinator list, search (student ID, course, advisor), filter (advisor, status, date), open details. Expected: each works.
**69.1** Approve and reject. Coordinator. Expected: approve removes the course from the mandatory list and the unprocessed draft; reject leaves it mandatory; note saved.
**70.1** Eligible courses. Advisor. Expected: excludes completed courses, unmet prerequisites and courses not offered this season.
**71.1 / 72.1** Add and remove a non-mandatory course. Expected: add works if eligible; remove works for non-mandatory only.
**73.1** Hours. Expected: selected, allowed, extra and remaining hours shown and correct.
**74.1** Save and continue later. Close the draft, reopen. Expected: unchanged.

### Slots and schedule steps (#75-82)

**75.1** See groups and seats. Coordinator or advisor. Build schedule for a draft > choose a course. Expected: groups with remaining capacity.
**76.1** Assign a group. Expected: seat count goes down by one; a clashing group is blocked with the overlap named; a full group is blocked.
**76.2** Last seat. Two users assign the same last seat. Expected: exactly one succeeds.
**77.1** Change a group. Expected: seats move; clash rules apply.
**78.1** Remove a group. Expected: seat returned; the schedule shows the group as not set.
**79.1** Validation issues. Coordinator. Any incomplete draft. Expected: all issues listed (missing components, clashes, unpublished offering...).
**80.1** Mark ready. Complete valid draft. Expected: status Ready for Student Review; slots locked. An incomplete draft is refused with the list of issues.
**81.1** Process. Ready schedule with no pending request. Expected: status Processed. With a Pending slot-change request, process is blocked with a reason.
**82.1** Reopen. Processed schedule. Give a reason. Expected: status Draft, hidden from the student, version +1, entry in history. No reason is refused.

### Extra hours (#83-97)

**83.1** Request. Dina, Youssef (not on probation). Extra hours tab > select courses and hours > submit. Expected: request Pending; cost shown (EGP 800 new, 1,000 repeated per hour).
**83.2** Probation. Sara, Salma. Expected: "Probation students cannot receive extra hours".
**83.3** Over 34 total hours. Expected: refused.
**83.4** Wrong advisor. Another advisor, Youssef. Expected: only the assigned advisor can request.
**84-86.1** Coordinator: list, search by student ID, filter by advisor, decision, settlement. Expected: each works.
**87.1** Approve and reject with a note. Expected: approve makes it available to settle but does not activate the hours.
**88.1** Student view. Youssef. Expected: courses, hours, price per hour, subtotals, total.
**89.1** Wallet. Youssef. Expected: balance 5,000 and history.
**90.1** Choose pay now or add to next installment. Expected: stays Awaiting Payment Choice until one is confirmed.
**91.1** Pay by wallet. Expected: enough balance pays; insufficient is refused. Gateway: sandbox only.
**92.1** Add to next installment. Expected: a deferred charge created; hours and courses activate immediately.
**93.1** Retry. Failed or cancelled gateway payment. Expected: retry works.
**94.1** Receipt. Expected: paid receipt shows method and transaction reference; deferred shows installment and amount.
**95.1** Status history. Expected: decision history visible to student, advisor and coordinator.
**96.1** Withdraw. Advisor, Pending request. Expected: Withdrawn. An approved, paid or deferred one cannot be withdrawn.
**97.1** Payment history. Student. Expected: settlement option and status per record.

### Financial records (#98-102, 127)

**98-101.1** Coordinator or Administrator. List, search by student ID, request ID or reference, filter by date, settlement, status, open details. Expected: each works.
**102.1** Refund a paid charge for a cancelled request. Expected: money returns to the student's wallet; refunding twice is refused; an unpaid deferred charge is removed.
**127.1** Export. Expected: the CSV matches the filters on screen.

### Graduation plans and exit exams (#103-115)

**103.1** Create a plan. Advisor of a near-graduation student. Expected: every remaining course (and elective slots) assigned to the next Winter, Spring or Summer; prerequisites and seasons respected.
**104.1 / 105.1** Update and delete a Draft plan. Expected: works for the creator; refused once Submitted.
**106.1** Private draft. Another advisor and the coordinator. Expected: they cannot see it.
**107.1** Submit. Expected: allowed only when every course is placed (or the only failed course has an approved exit exam).
**108.1** Request an exit exam. Advisor of the student with exactly one remaining failed course. Expected: request Pending with the explanation. A student with two or more failed courses: refused.
**109.1** Decide. Coordinator. Approve or reject with a note.
**110-112.1** Lists, filters by status, advisor, date; search by student ID or advisor.
**113.1** Accept or reject a plan with a note. Expected: rejection returns it to the advisor as a draft.
**114.1** Student view. Expected: visible only after acceptance.
**115.1** Student sees exit-exam status and response.

### Account features (#116-121)

**116.1** Calendar. Student. Connect a calendar with OAuth > sync the processed schedule. Expected: no password is requested; events appear. (Needs the Google credentials in `.env`.)
**117.1** Student notifications. Expected: swap, schedule review, slot-change decision and processing events arrive only for that student.
**118.1** Probation warning. A student after the second consecutive probation semester. Expected: email to the GUC address. (Needs mail settings and the data.)
**119.1** Advisor notifications. Assigned student, slot-change request submitted or withdrawn. Expected: advisor notified.
**120.1** Coordinator notifications. Plan submitted; exit-exam, removal, extra-hours or reversal request received. Expected: notified.
**121.1** Reminders. Advisor or coordinator. Open schedule close to the advising deadline. Expected: reminder.

### Coordinator tools (#122-126)

**122.1** Pending work. Coordinator. Expected: every student's workflow status, blocking step, and requests waiting, grouped by student type and request type. Statuses cannot be edited by hand.
**123.1** History. Coordinator or administrator. History Schedules. Expected: each entry shows student ID, action, version, staff name, email, role, date and time, reason. A student's own history is on their details page.
**123.2** Automatic recording. Process a schedule, reopen it with a reason. Expected: two new entries appear without any action.
**124.1** Filter. Pick Processed, then a date range. Expected: only matching entries.
**125.1** Search. Student ID or staff name or email. Expected: matching entries.
**126.1** Export. Expected: the CSV equals what is shown with the filters.

## 4. Runbook: testing on Jana's database

### 4.1 Which database
- The baseline is `scheduleDB_v2`. Her runner only accepts approved database names. Besides `scheduleDB_v2` the approved list has one per feature: `scheduleDB_v2_wallet`, `_gateway`, `_installment`, `_swap`, `_slot`, `_plan`, `_account`, `_advisors`. **Use one of those for your own requirement**, so one person's test (a completed swap, a processed schedule) never uses up another person's data. Whoever has `--init` approval creates it once with `npm run seed:unified -- --init --database <name>`.
- To use a database: change only the database name at the end of `MONGO_URI` in your own `backend/.env`, then restart the backend. Do not commit `.env`. Do not run `--reset` or `seed:demo` on a shared database.
- Dates in the baseline: Winter 2026/2027 is in progress, the advising deadline is 2027-02-28 and the swap deadline 2027-01-31. Spring 2026/2027 starts 2027-03-06.

### 4.2 Putting students on schedules

**Normal students** (coordinator, sidebar "Assign group"):
- Ziad Fathy (64-12356): no schedule, meant for manual assignment. Mariam Nour (64-12360): no schedule, meant for the **Auto-assign** button. The other normal students are already assigned (Hana g1, Omar Farouk g2, Kareem Zaki g3, Selim DMET g1).
- Manual assignment is only open until the term starts. If the page says the assignment deadline has passed, use Auto-assign instead. (I saw the app refuse manual assignment for a term that had already started; I did not run it on her data.)
- Only CS semester 5, DMET semester 5 and CS semester 1 have standard groups, so only those students can be assigned a group.

**Advising students** (advisor or coordinator). There is no "assign to a schedule" button. A schedule is built in four steps:
1. Advising Students, open the student, then the academic page, then **Choose courses**. Create the draft.
2. Choose the mandatory courses (failed or unattended ones come first), then add other eligible courses.
3. Click **Next: assign slots and review**. This opens Build schedule. Pick one group per Lecture, Tutorial and Lab.
4. **Mark ready for student review**, then **Process**. **Reopen** sends it back to Draft with a reason.

Which student for which state (Winter term is for odd semesters, Spring for even):

| To test | Use | Note |
|---|---|---|
| Create a draft from nothing (#62, 63) | Ahmed Ali (Sara), Laila Amr (Karim), Mariam Hassan (Mohamed) | Ahmed has 3 failed courses, good for mandatory selection |
| Choose groups (#75-78) | Kareem Mostafa or Omar Mohamed (Spring drafts) | open Build schedule from the draft page, so the Spring term is used |
| Mark ready (#80) | Youssef Samir (Dina), missing CHEMt 102 | fix the missing group first; before that the issue list should name it |
| Process (#81) | Salma Adel (Ready) | one use only |
| Reopen (#82) | Salma, after processing her | one use only |
| Slot-change request (#40-48) | Salma while she is Ready | needs more Ready students: finish drafts for Reem-type students first |
| Extra hours (#83-97) | Youssef (not on probation, wallet 5,000) | Salma, Nour, Laila are on probation: use them for the refusal case |
| Bachelor project (#60), plans (#103-107) | Adam Hany (semester 9) | assign him an advisor first |

### 4.3 Order that avoids using things up
1. Read-only checks first: #59 summary, #61 candidates, lists and filters.
2. Create drafts for Ahmed, Laila and Mariam Hassan (#62-74).
3. Complete Youssef's draft, mark ready (#80), and use him for extra hours (#83-97).
4. Slot changes (#40-48) with Salma, **before** you process her.
5. Process Salma (#81), then reopen her (#82). That also creates history entries (#123-126).
6. Swaps (#35-39): Hana asks for group 2, Omar Farouk completes it. Do one pair only, then use Kareem Zaki and Selim for a second try.
7. Copy offerings (#24) last, because it adds offerings to a term.

### 4.4 What cannot be tested live
- A swap or request that **expires** (needs the deadline to pass) and anything after the advising deadline.
- Gateway payment (needs the Paymob sandbox keys), calendar sync (needs Google credentials), and emails such as the probation warning (needs mail settings).
- Cases that need several existing requests to search or filter (#44-45, #65-67, #84-86, #99-101, #110-112): create a few first, in different states, or the list is too short to test the filters.

## 5. The top-up (`npm run seed:topup`)

It adds 21 students and their records to `scheduleDB_v2`. It only adds. Run it once (a second run adds nothing). After it, `npm run seed:verify -- --base http://localhost:5000` checks 39 requirement cases through the API. All 39 passed on a clean copy of the baseline.

| Student | ID | Use |
|---|---|---|
| Tamer Hossam | 64-12370 | extra hours **pending**; exit exam **pending**; private plan draft |
| Mona Tarek | 64-12371 | bachelor project; **accepted** graduation plan; extra hours **approved**, awaiting payment choice; wallet 2,000 |
| Yara Essam | 64-12372 | schedule **reopened** (Draft v2, in history); extra hours **rejected**; exit exam **approved** |
| Reem Salah | 64-12379 | **Ready for Student Review**, no request: ask for a slot change live |
| Ibrahim Fawzy | 64-12380 | Ready with a **pending** slot-change request: answer it live |
| Dalia Yasser | 64-12381 | probation (refusals); slot change **rejected**; exit exam **rejected** |
| Nada Samy | 64-12375 | slot change **approved**, then processed (in history) |
| Hossam Magdy | 64-12376 | slot change **withdrawn** |
| Ali Hesham | 64-12382 | extra hours **paid with the wallet** (wallet 5,000 before) |
| Mai Tamer | 64-12383 | extra hours **added to the next installment** |
| Nour Sameh | 64-12384 | graduation plan **submitted**: accept or reject it live |
| Sherif Adel | 64-12373 | probation, two consecutive semesters; Spring draft; removal request **approved** |
| Rana Wael | 64-12374 | removal request **pending**; Spring draft |
| Layla Ashraf | 64-12377 | unattended course as mandatory; Spring draft |
| Karim Nabil | 64-12378 | more than two failed courses; removal request **rejected**; Spring draft |
| Tarek Younes | 64-12390 | **open** swap request: Salma Gamal completes it live |
| Salma Gamal | 64-12391 | completes Tarek's swap |
| Mostafa Reda, Jana Wael | 64-12394, 64-12395 | **completed** swap; Jana also has a **withdrawn** one |
| Farida Hegazy | 64-12392 | DMET semester 5 group |
| Omar Sherif | 64-12393 | CS semester 1 group |

**A limit of the baseline to know about:** only semester 5 courses have several groups. Semester 1 and 3 courses have one group, so there is nothing to move to. Use semester 5 students for choosing among groups (#75-78) and for the "alternatives" part of slot changes (#47-48): Youssef, Salma Adel, Reem, Ibrahim, Ali, Mai, Nada. The Spring drafts (Sherif, Rana, Layla, Karim Nabil) open from the draft page with the Spring term.
