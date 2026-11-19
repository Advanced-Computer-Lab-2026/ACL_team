# Sprint 2 – Manual Test Cases (run on the website)

Covers the 82 Sprint 2 requirements of the *Functional Requirements* sheet (Req 24, 35-48, 59-60, 62-127 as listed there).
Every case says **who logs in, which seeded record to use, what to click and what you must see**.

## 0. Before you start

**Run the site:** backend `npm run dev` (port 5000) and frontend `npm run dev` (http://localhost:5173). Database: `scheduleDB_courses`.
**Password for every account:** `Eval@12345`
**Today in the data:** 19 Nov 2026 → current term is **Winter 2026/2027** (advising deadline 20 Dec 2026, swap deadline 1 Dec 2026, both still open).

### Accounts

| Role | Email |
|---|---|
| Administrator | admin@guc.edu.eg |
| Coordinator | coordinator@guc.edu.eg |
| Advisors | sara.ahmed@ · mohamed.hassan@ · nadia.ali@ · karim.adel@ · dina.samir@ · rana.ezzat@ (no students) – all `@guc.edu.eg` |
| Students | `firstname.lastname@student.guc.edu.eg` (see the tables below) |

### Seeded students used below (Winter 2026/2027 unless noted)

**Normal students (CS, semester 5) – swaps:**

| Student | Email | Group / tutorial | State |
|---|---|---|---|
| 64-12358 Laila Hassan | laila.hassan | g1 · tutorial 2 | Schedule Assigned – **eligible to complete both open swaps** |
| 64-12355 Hana Khaled | hana.khaled | g1 · tutorial 1 | Has an **Open** swap (desired g1-t2, g1-t3, g1-t4) and a Withdrawn one |
| 64-12361 Kareem Zaki | kareem.zaki | g2 · tutorial 7 | Has an **Open** swap (desired g1-t2) and a Withdrawn one |
| 64-12359 Yassin Ali | yassin.ali | g3 · tutorial 10 | Not eligible for any open swap |
| 64-12356 Ziad Fathy | ziad.fathy | g3 · tutorial 11 | Not eligible |
| 64-12357 Omar Farouk | omar.farouk | g4 · tutorial 13 | Not eligible |
| 64-12360 Mariam Nour | mariam.nour | g5 · tutorial 18 | Not eligible |

**Advising students:**

| Student | Email prefix | Advisor | State / use |
|---|---|---|---|
| 64-20029 Nada Hatem | nada.hatem | dina.samir | **Ready for Student Review** (slot-change request, withdraw) |
| 64-20020 Hazem Selim | hazem.selim | sara.ahmed | **Ready for Student Review** |
| 64-20002 Mariam Fouad | mariam.fouad | mohamed.hassan | Change Request **Pending** (1 pending request) |
| 64-20011 Hana Osama | hana.osama | sara.ahmed | Change Request Pending (1 pending + 1 rejected) |
| 64-20007 Kareem Essam | kareem.essam | mohamed.hassan | Approved slot change (Spring schedule) |
| 64-20016 Mostafa Ehab | mostafa.ehab | sara.ahmed | Withdrawn slot change (Spring schedule) |
| 64-20001 Ahmed Nabil | ahmed.nabil | sara.ahmed | Draft – complete, valid draft; refunded extra-hours record |
| 64-20022 Bassem Raafat | bassem.raafat | nadia.ali | Draft – complete; withdrawn extra-hours request |
| 64-20023 Habiba Salah | habiba.salah | karim.adel | Draft; extra hours **paid by wallet** |
| 64-12350 Salma Adel | salma.adel | sara.ahmed | Draft; **probation (GPA 3.90)** |
| 64-20018 Seif Tarek | seif.tarek | nadia.ali | Draft (Spring); extra-hours request **rejected** |
| 64-20012 Ziad Maher | ziad.maher | mohamed.hassan | **Awaiting Payment Choice**, wallet 10 000 |
| 64-20005 Youssef Hamdy | youssef.hamdy | dina.samir | Awaiting Payment Choice – **gateway payment failed**, wallet 800 |
| 64-20015 Jana Magdy | jana.magdy | dina.samir | **Deferred to Next Installment** |
| 64-20033 Aya Mahran | aya.mahran | karim.adel | Gateway payment **paid**; **Accepted** graduation plan |
| 64-20008 Farah Wael | farah.wael | nadia.ali | Pending Approval (Spring), extra-hours request **pending** |
| 64-20024 / 64-20014 / 64-20021 / 64-20027 / 64-12349 | – | various | **Processed** schedules (history, reopen) |
| 64-20030 Fady Remon | fady.remon | sara.ahmed | **Reopened** (Draft v2) |
| 64-20032 Karim Sayed / 64-20036 Tamer Okasha | – | dina.samir / mohamed.hassan | Graduation plan **Submitted** |
| 64-20034 Hamza Adly / 64-20027 Malak Sobhy / 64-20031 Lina Waleed | – | sara.ahmed / nadia.ali / mohamed.hassan | Graduation plan **Draft** |
| 64-20031 Lina Waleed | lina.waleed | mohamed.hassan | Exit-exam request **Pending** |
| 64-20036 / 64-20037 | – | mohamed.hassan / karim.adel | Exit exam **Approved** / **Rejected** |
| 64-20026 Ibrahim Nasser | ibrahim.nasser | mohamed.hassan | Exactly 1 failed course (DMET 702) – use for a *new* exit-exam request |
| 64-20035 Salah Mourad / 64-20013 Rawan Yasser | – | nadia.ali | No schedule yet (**Not Started**) |

> Tip: keep two browsers (or a normal and a private window) so you can be a student and a staff member at the same time.
> Where a case says "advisor of the student", log in as the advisor in the table.

---

## 1. Course offerings (Administrator)

### TC-24 · Req 24 – Duplicate course offerings into another term
**Login:** admin@guc.edu.eg → **Course Offerings** → "Copy / duplicate offerings" (`/offerings/copy`).
Target with **no** offerings: **Summer 2026/2027**. Source: Winter 2026/2027.
1. Choose source year **2026/2027**, season **Winter**; target term **Summer 2026/2027**; run the copy.
2. Open Course Offerings, choose Summer 2026/2027.
**Expected:** 45 offerings appear, **all unpublished (draft)**; instructors, eligible major/semester groups, lecture/tutorial/lab groups, days, times, rooms and maximum capacities are copied; remaining capacity = maximum capacity; no students/schedules/requests were copied; any room/instructor conflict is flagged.
3. Run the same copy **again**. **Expected:** nothing is overwritten – the existing offerings are reported as skipped.
4. Copy into **Winter 2027/2028** (already has 45 unpublished offerings). **Expected:** all skipped.
5. Publish one copied offering manually. **Expected:** only an Administrator review/publish makes scheduling use it.

---

## 2. Normal students – whole-schedule swap (Req 35-39)

### TC-35 · Req 35 – Submit a swap request
**Login:** a normal student with **no** open request: **yassin.ali@student.guc.edu.eg** → **Swap requests** (and **Swap groups**).
1. Open the page. **Expected:** your current group (g3 · tutorial 10) and your complete current schedule are filled in and **cannot be edited**.
2. Select one or more eligible desired groups, submit. **Expected:** request saved with status **Open**.
3. Try to submit a second request. **Expected:** refused – only **one active** request is allowed.
4. Log in as **hana.khaled** (already has an Open request). **Expected:** cannot submit another.
5. (Deadline) The swap deadline is 1 Dec 2026; after it submission is refused – edit the term's swap deadline in **Academic Terms** (admin) to a past date to confirm, then restore it.

### TC-36 · Req 36 – View eligible open swap requests
**Login:** laila.hassan@student.guc.edu.eg (g1 · t2) → **Swap requests**.
**Expected:** you see **two** open requests (from Hana Khaled g1-t1 and Kareem Zaki g2-t7). Each shows the requester's current group, complete schedule and desired groups but **no name / student ID**.
Log in as **yassin.ali** (g3) → **Expected:** no open request is listed (his group is in nobody's desired list).

### TC-37 · Req 37 – Complete a swap
**Login:** laila.hassan → open Kareem Zaki's request (current g2 · t7) → **Complete**.
**Expected:** success message; Laila is now **g2 · tutorial 7** and Kareem **g1 · tutorial 2**; every lecture, tutorial and lab slot swapped; registered courses unchanged.
1. Log in as kareem.zaki → **Schedule**: shows the g1-t2 timetable.
2. Open the same request again / complete it from another account. **Expected:** refused (already completed – only the first valid completion succeeds).
3. As Hana Khaled the other open request now: Laila's group changed, so she is no longer in its desired list → it no longer appears for Laila.

### TC-38 · Req 38 – View my swap requests
**Login:** hana.khaled → **Swap requests → My requests**. **Expected:** one **Open** and one **Withdrawn** request with group details and statuses. Kareem Zaki sees Open + Withdrawn; after TC-37 his request shows **Completed**. Statuses used: Open, Completed, Withdrawn, Expired.

### TC-39 · Req 39 – Withdraw my open swap request
**Login:** hana.khaled → withdraw the **Open** request. **Expected:** status becomes **Withdrawn**.
Try to withdraw a Withdrawn/Completed request. **Expected:** no withdraw action / error "cannot be withdrawn".

---

## 3. Advising student – slot-change requests (Req 40-48)

### TC-40 · Req 40 – Request a slot change
**Login:** nada.hatem@student.guc.edu.eg (**Ready for Student Review**) → **Slot changes**.
1. Choose a course, the component (lecture / tutorial / lab) and the current slot, add an optional note like "prefer Tuesday". Submit.
**Expected:** request created with status **Pending**; the student cannot change the slot directly.
2. Log in as a student whose schedule is **not** Ready for Review (e.g. **seif.tarek**, Draft). **Expected:** the request action is unavailable.
3. Try again for the same slot while the first is Pending. **Expected:** refused (a second open request for the same slot).

### TC-41 · Req 41 – View my slot-change requests
**Login:** hana.osama → **Slot changes**. **Expected:** two requests (Pending and Rejected) with status and the advisor/coordinator response; kareem.essam shows an **Approved** one with the replacement slot named.

### TC-42 · Req 42 – Withdraw a pending request
**Login:** nada.hatem → withdraw the request from TC-40. **Expected:** status **Withdrawn**. A Rejected (hana.osama), Approved (kareem.essam) or Withdrawn (mostafa.ehab) request cannot be withdrawn again.

### TC-43 · Req 43 – List slot-change requests (staff)
**Login:** sara.ahmed → **Slot-change requests**. **Expected:** only requests of **her** assigned students (Hana Osama's). **Login:** coordinator → **Expected:** **all** advising students' requests (5+). Mohamed Hassan sees only Mariam Fouad's/Kareem Essam's.

### TC-44 · Req 44 – Search
Coordinator → search `64-20011`, then `Hana`, then a course code of one request. **Expected:** only matching requests listed; an unknown ID gives an empty result.

### TC-45 · Req 45 – Filter
Coordinator → filter by status = **Pending** (2 requests), then by Advisor = Sara Ahmed, by a course, by submission date range. **Expected:** the list narrows correctly; clear filters restores all.

### TC-46 · Req 46 – Open a request
Coordinator → click Mariam Fouad's pending request in the filtered list. **Expected:** detail page (`/slot-change-requests/:id`) with student, course, current slot, note and status.

### TC-47 · Req 47 – Compare alternatives
On the detail page **Expected:** the student's current slot and the available alternative slots of the same course/type, each with **remaining seats** and a **timetable-clash** indicator; full slots and clashing slots are marked.

### TC-48 · Req 48 – Approve / reject
1. Approve: choose an alternative with free seats and no clash, add an optional note. **Expected:** request **Approved**, student's schedule shows the new slot, old slot's seat is released and the new one taken; the schedule stays **Ready for Student Review** until every pending request is resolved.
2. Reject another request with a note. **Expected:** status **Rejected**, schedule unchanged.
3. Try to approve a full / clashing slot. **Expected:** refused.
4. Try to **Process** (Req 81) while one request is still Pending. **Expected:** blocked.

---

## 4. Advising details, bachelor project, drafts (Req 59-63)

### TC-59 · Req 59 – Advising details
**Login:** sara.ahmed (or coordinator / administrator) → **Advising Students** / **Student Directory** → open a student → advising page.
Check these students:
| Student | Reason | Allowance shown |
|---|---|---|
| 64-12350 Salma Adel (s5, GPA 3.90) | Probation | 30 × 75 % → **23** hours, "cannot receive an increase" |
| 64-20001 Ahmed Nabil (s3) | >2 failed courses | **34** |
| 64-20008 Farah Wael (s4) | Unattended | **34** |
| 64-20009 Adam Lotfy | Undeclared major | 34 |
| 64-20010 Laila Medhat / 64-20005 | Transfer | 34 |
| 64-20023 Habiba Salah (s7) | Transfer | **28** |
| 64-20025 Judy Kamal (s9) | Transfer | **24** |
**Expected for each:** advising reason, calculated credit-hour allowance, **schedule status** (calculated, not editable), and bachelor-project eligibility (eligible only with semesters 1-6 and all English courses incl. RPW complete; one or two failed courses allowed).

### TC-60 · Req 60 – Add the bachelor project
**Login:** advisor of a bachelor-eligible student with a Draft, e.g. **karim.adel** → 64-20023 Habiba Salah → Build schedule.
1. Add **Bachelor project**, choose **Winter** (then repeat choosing **Spring**). **Expected:** project recorded with the season; its courses count as **extra hours** (go through extra-hours approval/payment).
2. Try to add more than 2 core + 2 humanities courses (humanities = German, Seminar, Intro to Management, Project Management). **Expected:** refused ("at most two core and two humanities").
3. Try on a non-eligible student (e.g. 64-20001, sem 3). **Expected:** refused with the reasons.

### TC-62 · Req 62 – Create an open draft
**Login:** nadia.ali → student **64-20035 Salah Mourad** (Not Started) → Build schedule → **Create draft** (`/students/:id/draft`).
**Expected:** an open Draft exists; the student's **submitted preferences** (Preferences page) are displayed during creation when present (try 64-20034 Hamza Adly, who has preferences); when none exist (Salah) creation still works.
Create a draft again for a student who already has one → refused (already exists).

### TC-63 · Req 63 – Select mandatory courses first
**Login:** nadia.ali → 64-20035 (mandatory: CSEN 903 unattended) → open draft.
1. Before choosing mandatory courses try **Add course**. **Expected:** blocked ("select the mandatory courses first").
2. Select the mandatory course(s); **Expected:** hours used shown; other courses can then be added.
3. Student **64-12352** (mandatory CSEN 605 + MATH 501): if the mandatory hours use the whole allowance, adding another course is refused unless extra hours are approved.

---

## 5. Mandatory-course removal (Req 64-69)

### TC-64 · Req 64 – Advisor requests removal with a reason
Login as the advisor shown, open the student → mandatory courses → **Request removal**.

| Student (advisor) | Course | Reason | Expected |
|---|---|---|---|
| 64-20007 (mohamed.hassan) | CSEN 301 | Incorrect: first makeup | Accepted |
| 64-20007 | CSEN 301 | Deferral: restricted pair | Accepted (CS course) |
| 64-20007 | CSEN 301 | Over 157 hours | Rejected – only 93 hours |
| 64-20005 (dina.samir) | CSEN 202 | Incorrect: second makeup | Accepted (1 failed course, first makeup used) |
| 64-20005 | CSEN 202 | Incorrect: first makeup | Rejected – first makeup already used |
| 64-20016 (sara.ahmed) | CSEN 503 | Incorrect: second makeup | Rejected – 3 failed courses |
| 64-20031 (mohamed.hassan) | CSEN 901 | Over 157 hours | Accepted (217 h) |
| 64-20011 (sara.ahmed) | ELCT 401 | Restricted pair | Rejected – not CS/Math/Physics |
| 64-20013 (nadia.ali) | CSEN 403 (unattended) | First makeup | Rejected – only failed courses |
| 64-20015 (dina.samir) | MATH 301 | any | Rejected – request already pending |
| 64-20007 as **sara.ahmed** | CSEN 301 | any | Rejected – not the assigned advisor |
Leave the explanation empty → the form refuses. **Expected on success:** request saved as **Pending** with the reason.

### TC-65 · Req 65 – List
**Login:** coordinator → **Removal requests**. **Expected:** all 6+ requests with student, course, reason, advisor, status, date.

### TC-66 · Req 66 – Search
Search `64-20015`, then `MATH 301`, then `sara.ahmed@guc.edu.eg`, then `Sara Ahmed`. **Expected:** matching requests only.

### TC-67 · Req 67 – Filter
Filter by Advisor, status (Pending / Approved / Rejected), submission date. **Expected:** correct subsets (Pending = Jana Magdy MATH 301, Hamza Adly CSEN 901, plus the ones you create).

### TC-68 · Req 68 – Open details
Click a request in the filtered list. **Expected:** details page/panel with student, course, reason type, explanation, advisor, dates, status.

### TC-69 · Req 69 – Approve / reject
1. Approve **64-20015 MATH 301** with a note. **Expected:** status Approved; MATH 301 disappears from Jana's **mandatory list** and from any unprocessed draft schedule (check **Draft** of Jana).
2. Reject another pending request (e.g. Hamza Adly CSEN 901) with a note. **Expected:** status Rejected, the course **stays mandatory**.
3. A finished request cannot be decided again.

---

## 6. Building and processing the draft (Req 70-82)

Use **64-20001 Ahmed Nabil** (sara.ahmed) or **64-20022 Bassem Raafat** (nadia.ali): both already have a complete, valid draft. For build-from-scratch use **64-20035 Salah Mourad** after TC-62.

### TC-70 · Req 70 – Eligible courses
Advisor → student → **Eligible courses**. **Expected:** list excludes completed/in-progress courses, courses with unmet prerequisites, courses not offered in the term's season, mandatory courses; only published offerings; only courses at/before the student's semester.

### TC-71 · Req 71 – Add an eligible course
Add one eligible, non-mandatory course. **Expected:** it appears in the draft and the hours update. Adding a non-eligible or duplicate course is refused.

### TC-72 · Req 72 – Remove a non-mandatory course
Remove the course added in TC-71. **Expected:** removed with its slots; seat released. Removing a **mandatory** course is refused (use Req 64).

### TC-73 · Req 73 – Hours summary
**Expected while building:** selected, allowed, extra and remaining credit hours (e.g. Ahmed Nabil: allowed 34). Adding hours above the allowance shows **extra hours** that need approval; remaining never goes below 0.

### TC-74 · Req 74 – Save incomplete draft and continue
Remove a slot (TC-78) so the draft is incomplete, add a note, **Save draft**. Log out and back in as the advisor. **Expected:** the draft is still there with its notes and status Draft; you can keep editing.

### TC-75 · Req 75 – Slots of a chosen course
Click a course in the draft. **Expected:** available lecture, tutorial and lab slots with **remaining capacities**; full slots marked.

### TC-76 · Req 76 – Assign slots
Pick a lecture, tutorial and lab for a course that has none. **Expected:** saved; capacity decreases by 1. Pick a slot that overlaps another → refused. Pick a full slot → refused. **Two users:** open the same slot in two browsers, a slot with **1 seat** left; assign in both → only one succeeds.

### TC-77 · Req 77 – Change a slot
Change a tutorial to another group. **Expected:** old seat released, new seat taken; clash/full rules apply as in TC-76.

### TC-78 · Req 78 – Remove a slot
Remove an assigned lab slot. **Expected:** capacity restored; the course now shows "still needs a lab group".

### TC-79 · Req 79 – Validation issues
Open the validation panel of a draft that is incomplete (after TC-78). **Expected:** it lists every issue: missing mandatory course, **missing required slot**, unmet prerequisite, unpublished offering, **timetable clash**, full slot, **credit hours above allowed/approved**. A complete draft (Ahmed Nabil, Bassem Raafat) shows **no issues**.

### TC-80 · Req 80 – Mark Ready for Student Review
1. Incomplete draft → **Mark Ready for Review**. **Expected:** blocked with the issues.
2. Complete valid draft (Ahmed Nabil) → mark. **Expected:** status **Ready for Student Review**; log in as ahmed.nabil → **Schedule** shows it read-only; **Slot changes** is now available (TC-40).

### TC-81 · Req 81 – Process
1. Process a Ready schedule with **no** pending slot-change request. **Expected:** status **Processed**; student can view/download it; the student can no longer submit a slot-change request.
2. Try on **64-20002 Mariam Fouad** (Pending request) → **Expected:** blocked until it is resolved.
3. Try on **64-20012 Ziad Maher** (Awaiting Payment Choice) → blocked until payment/settlement choice is done.

### TC-82 · Req 82 – Reopen with a reason
Open a Processed schedule (**64-20021**, **64-20024**, **64-20014**) → **Reopen** with empty reason → refused; with a reason → **Expected:** status **Draft** (version +1), hidden from the student, visible again only after Ready for Review (TC-80). Entry appears in **History Schedules** (TC-123).

---

## 7. Extra credit hours (Req 83-102)

### TC-83 · Req 83 – Advisor requests extra hours
**Login:** nadia.ali → 64-20022 Bassem Raafat (draft) → **Extra hours** panel.
1. Request **3** hours for a repeated and a new course. **Expected:** cost itemised (**EGP 1 000** per repeated hour, **EGP 800** per new hour); request status Pending.
2. Request **4** hours for a non-graduating student. **Expected:** refused (max **3** above standard).
3. **Login sara.ahmed** → 64-12350 Salma Adel (probation). **Expected:** refused – probation students cannot get extra hours.
4. Request making total > 34. **Expected:** refused.
5. A student without a draft or with a non-editable schedule → refused.

### TC-84 · Req 84 – Coordinator views all requests
**Login:** coordinator → **Extra-hours requests**. **Expected:** 10+ requests each with student, requesting advisor, courses/hours, eligibility checks, itemised cost, decision, settlement status, submission date.

### TC-85 · Req 85 – Search by student ID
Search `64-20023`. **Expected:** only Habiba Salah's request.

### TC-86 · Req 86 – Filters
Filter by advisor (Karim Adel), decision (Pending/Approved/Rejected/Withdrawn), settlement option (Pay now / Next installment), settlement status (Paid, Refunded, Failed, Awaiting Payment Choice…). **Expected:** each filter returns the matching rows.

### TC-87 · Req 87 – Approve / reject
1. Approve the new request from TC-83 (or **Farah Wael**'s pending one) with a note. **Expected:** decision **Approved**, status **Awaiting Payment Choice**; the extra hours are **not yet active** in the schedule.
2. Reject another with a note. **Expected:** decision Rejected; student sees no payment.

### TC-88 · Req 88 – Student views an approved request
**Login:** ziad.maher → **Extra hours**. **Expected:** courses, credit hours, price per hour, subtotals, total (e.g. EGP 2 400 for 3 h).

### TC-90 · Req 90 – Choose pay now or next installment
Ziad Maher → open the request. **Expected:** two options (**Pay now / Add to next installment**); status stays **Awaiting Payment Choice** until one is confirmed.

### TC-91 · Req 91 – Pay by wallet or gateway
1. Ziad Maher (wallet 10 000) → Pay now → **Wallet**. **Expected:** wallet reduced, status **Paid**, courses/hours activated in the draft.
2. **youssef.hamdy** (wallet 800) → Wallet. **Expected:** refused – insufficient balance (no split payment).
3. Choose **Gateway** → sandbox page. **Expected:** you are **never asked to type a card number/CVV into the platform**; success returns to the site with status Paid, hours applied **only after** success.

### TC-92 · Req 92 – Add to next installment
Pick **Add to next installment** and confirm (use another student with an Awaiting Payment Choice, or Jana Magdy to inspect). **Expected:** status **Deferred to Next Installment**, a deferred charge created, hours/courses **activated immediately**, **no** wallet/gateway charge (wallet unchanged).

### TC-93 · Req 93 – Retry a failed gateway payment
**Login:** youssef.hamdy → request showing gateway **Failed** → **Retry**. **Expected:** a new sandbox attempt starts; on success status becomes Paid.

### TC-94 · Req 94 – Receipt / confirmation
1. **habiba.salah** (wallet paid) and **aya.mahran** (gateway paid) → open the request/record → download receipt. **Expected:** shows **payment method and transaction reference**.
2. **jana.magdy** (deferred) → download confirmation. **Expected:** shows installment, amount due, confirmation date and is **not labelled a paid receipt**.

### TC-95 · Req 95 – Status and decision history
Student (Habiba), Advisor (karim.adel) and Coordinator each open the request. **Expected:** decision + settlement states in order (Awaiting Payment Choice → Paid / Deferred / Failed / Cancelled / Refunded).

### TC-96 · Req 96 – Advisor withdraws before approval
**Login:** nadia.ali → a **Pending** request (new one from TC-83) → **Withdraw**. **Expected:** Withdrawn. Approved/Rejected/Paid/Deferred requests (e.g. Habiba's, Seif Tarek's) show no withdraw option → "Approved requests use the cancellation or refund flow".

### TC-97 · Req 97 – My payment & deferred history
**Login:** habiba.salah (or jana.magdy) → **My Financial History**. **Expected:** each record with settlement option (wallet / gateway / deferred) and status.

### TC-98 · Req 98 – Financial records list
**Login:** coordinator or admin → **Financial Records**. **Expected:** 6 records (student, request, amount, option, transaction/deferred reference, date, status): Omar Gamal deferred-cancelled, Habiba wallet-paid, Aya gateway-paid, Youssef gateway-failed, Jana deferred, Ahmed Nabil wallet-refunded.

### TC-99 · Req 99 – Search
Search by student ID `64-20033`, by request ID, by `txn_…`/`WAL-…` transaction reference, by `DEF-…` deferred reference. **Expected:** the matching record each time.

### TC-100 · Req 100 – Filters
Filter by date, settlement option (Wallet / Gateway / Deferred), status (Paid, Failed, Refunded, Cancelled, Deferred). **Expected:** correct subsets.

### TC-101 · Req 101 – Open a record
Click a record. **Expected:** details page (`/financial-records/:id`).

### TC-102 · Req 102 – Refund / cancel
1. Open **Habiba Salah's paid wallet** record → **Refund**. **Expected:** amount credited back to her wallet (check her **Wallet** page: 3 600 + 2 400), status **Refunded**, related extra hours/unapplied courses **revoked**, reversal history kept.
2. Refund again. **Expected:** refused (cannot be refunded twice). Ahmed Nabil's already-**Refunded** record shows no refund action.
3. For an **unpaid deferred** charge use **Cancel** (Jana Magdy): charge removed from the next installment and **wallet unchanged**. Omar Gamal's cancelled one cannot be cancelled again.
4. If a reversal is refused (schedule already processed, or a slot on the added course) the page shows the reason.

### TC-127 · Req 127 – Export financial records
Coordinator/Admin → filter (e.g. Status = Paid) → **Export**. **Expected:** a downloaded file containing **only the filtered rows** with the same columns.

---

## 8. Graduation plans and exit exams (Req 103-115)

### TC-103 · Req 103 – Create a graduation plan
**Login:** nadia.ali → **Graduation plans** → student **64-20035 Salah Mourad** (no plan).
Assign **every remaining course** to the next Winter / Spring / Summer. **Expected:** it respects each course's **offering season**, **prerequisite order** and the term's **credit-hour limit** (violations are rejected with a message). A plan cannot be submitted with an unassigned course.

### TC-104 · Req 104 – Update a draft plan
**Login:** sara.ahmed → plan of **64-20034 Hamza Adly** (Draft) → edit and save. **Expected:** changes kept. Open a **Submitted** plan (64-20032 as dina.samir) → editing is refused.

### TC-105 · Req 105 – Delete a draft plan
nadia.ali → 64-20027 Malak Sobhy draft → **Delete**. **Expected:** removed. Deleting a Submitted plan → refused.

### TC-106 · Req 106 – Private draft
Save an unfinished plan as draft (sara.ahmed, Hamza Adly). Log in as the **coordinator** and as **another advisor**. **Expected:** the draft is visible **only** to its creator.

### TC-107 · Req 107 – Submit
1. Submit a plan with unassigned courses → refused.
2. Complete the plan and submit. **Expected:** status **Submitted**, now **read-only**.
3. For **64-20031 Lina Waleed** (CSEN 901 exit-exam **Pending**): the plan cannot be submitted until the exit exam is approved, unless every course is assigned.

### TC-108 · Req 108 – Request an exit exam
**Login:** mohamed.hassan → 64-20026 Ibrahim Nasser (exactly one failed course) → **Exit-exam request** (DMET 702) with an explanation why it cannot be placed in a term. **Expected:** request **Pending**.
Try a student with 2+ failed courses (64-20027 Malak Sobhy). **Expected:** refused.

### TC-109 · Req 109 – Approve / reject exit exam
**Login:** coordinator → **Exit-exam requests** → 64-20031 CSEN 901 (Pending): approve with a note → the course may now be represented by an exit exam in the plan. Reject Ibrahim's with a note → the advisor must place the course in a term before submitting. A decided request can't be decided again.

### TC-110 · Req 110 – View submitted plans
Advisor (dina.samir) sees only plans **she** submitted (Karim Sayed); coordinator sees **all submitted** plans (Karim Sayed, Tamer Okasha); drafts appear only to their creators.

### TC-111 · Req 111 – Filter (coordinator)
**Graduation plans** → filter by status, advisor, submission date. **Expected:** no private drafts ever listed.

### TC-112 · Req 112 – Search (coordinator)
Search `64-20036`, then `mohamed.hassan@guc.edu.eg`, then `Mohamed Hassan`. **Expected:** Tamer Okasha's plan.

### TC-113 · Req 113 – Accept / reject plan
Coordinator → open Karim Sayed's plan → **Accept** with a note → status Accepted. Open Tamer Okasha's → **Reject** with a note → **Expected:** returns to its advisor (mohamed.hassan) as a **private draft** that can be corrected and resubmitted.

### TC-114 · Req 114 – Student views accepted plan
**Login:** aya.mahran → **My Graduation Plan**. **Expected:** the accepted plan is shown. Log in as **karim.sayed** (before acceptance) or a student with a Draft plan (lina.waleed): **Expected:** no plan visible. After you accept Karim's plan (TC-113) it becomes visible to him.

### TC-115 · Req 115 – Student views exit-exam status
**Login:** reham.fawzy → exit-exam section: **Rejected** with the coordinator's note; tamer.okasha: **Approved**; lina.waleed: **Pending**.

---

## 9. Calendar, notifications, probation, reminders (Req 116-121)

### TC-116 · Req 116 – Calendar sync (OAuth)
**Login:** a student with a **Processed** schedule (e.g. one from 64-20021/64-20024 etc.) → **Schedule**.
1. Press **Connect Google Calendar**. **Expected:** you are redirected to Google's consent page (you are **never asked for a calendar password in the platform**); after consent you return and see **Connected**.
2. Press **Sync**. **Expected:** message "Synced N weekly events"; in Google Calendar, recurring events for the **teaching period** (Cairo timezone) with course code & name, slot type, time, room, instructor.
3. A student without a processed schedule cannot sync. **Disconnect** removes the link.
> Needs the Google OAuth variables (client id/secret/redirect) in `backend/.env` and a Google test user; without them "Connect" shows a configuration error – set them first.

### TC-117 · Req 117 – Student notifications
Trigger each event and check **Notifications** of the affected student (only relevant ones should arrive; mark one as read):
| Event | Student |
|---|---|
| Swap request completed / open | normal students Laila / Kareem (TC-37) |
| Schedule Ready for Review, slot-change decision, processing, reopening | nada.hatem, ahmed.nabil… (TC-48, 80, 81, 82) |
| Extra-hours decision, payment, deferred charge, refund | habiba.salah, ziad.maher, jana.magdy (TC-87, 91, 92, 102) |
| Graduation-plan decision, exit-exam decision | karim.sayed, tamer.okasha (TC-109, 113) |
**Expected:** each student only receives events of **their** type and **their own** requests (a normal student never gets advising notifications).

### TC-118 · Req 118 – Probation warning email
There is no screen for this; it runs when a semester ends. Simulate with students who are on probation for **one** semester (64-20017 Dalia Hossam, 64-20007, 64-20030, 64-20031):
```bash
cd backend
node -e 'import("dotenv/config").then(async()=>{const m=(await import("mongoose")).default;const U=(await import("./models/User.js")).default;const {recordSemesterStanding}=await import("./services/probationService.js");await m.connect(process.env.MONGO_URI);const s=await U.findOne({studentId:"64-20017"});await recordSemesterStanding(s._id,"Probation");console.log("consecutive:",(await U.findById(s._id)).consecutiveProbationSemesters);await m.disconnect()})'
```
**Expected:** consecutive becomes **2**, one email "Academic probation warning" is sent to the student's GUC email (check the inbox of the configured SMTP account or the backend log) saying he/she may face termination if probation continues. Running it again (3rd) sends **no** second email. Students already at 2 (64-20026, 64-20011) or 3 (64-20014) do not get a new one; a student leaving probation resets the counter.

### TC-119 · Req 119 – Advisor notifications
1. **Assignment:** coordinator → **Advisors** → assign a student with no advisor (**64-20019 Reem Anwar** or 64-12353) to **rana.ezzat**. Log in as rana.ezzat → **Notifications**: "assigned an advising student".
2. **Slot change:** TC-40 as nada.hatem → dina.samir gets a notification of the **submitted** request; TC-42 (withdraw) → a **withdrawn** notification.

### TC-120 · Req 120 – Coordinator notifications
Coordinator → **Notifications** after: a plan is **submitted** (TC-107), an **exit-exam** request (TC-108), a **mandatory-removal** request (TC-64), an **extra-hours** request (TC-83), a **financial reversal** request. **Expected:** one notification per event naming the student.

### TC-121 · Req 121 – Advising-deadline reminders
Reminders run hourly in the backend (`advisingDeadlineReminderService`). To test: Administrator → **Academic Terms** → set the Winter 2026/2027 **advising deadline** to a date 1-2 days from now → restart the backend. **Expected:** advisors with assigned students whose schedule is still open (Draft, e.g. sara.ahmed for Ahmed Nabil / Salma Adel) and the coordinator receive a reminder notification; students with Processed schedules do not trigger one. Restore the deadline (20 Dec 2026).

---

## 10. Coordinator dashboard and history (Req 122-126)

### TC-122 · Req 122 – Pending-work dashboard
**Login:** coordinator → **Pending Work**. **Expected:** every student's workflow status, blocking step and requests awaiting action; grouped by **student type**, **request type** and **Advisor**; includes normal-student swaps (Open/Completed) and advising states: Draft, Ready for Review, Change Request Pending, Pending Approval, Awaiting Payment Choice, Deferred, Processed. Statuses are read-only (no way to edit them).
Verify a few: 64-20002 Change Request Pending, 64-20012 Awaiting Payment Choice, 64-20015 Deferred, 64-20029 Ready for Student Review.

### TC-123 · Req 123 – History of processing / reopening
**Login:** coordinator or admin → **History Schedules**. **Expected:** automatically recorded entries; each shows student ID, action (Processed/Reopened), schedule **version**, staff **full name, GUC email, role**, date/time and the **reason** for reopenings (64-20024 has Processed → Reopened → Processed; 64-20030 reopened).
From a student's advising page (Student Directory → 64-20024) the history shows only that student's entries. Process/reopen something (TC-81, 82) and confirm a new row appears with no manual action.

### TC-124 · Req 124 – Filter history
Filter by action = **Reopened**, then a date range. **Expected:** only matching rows; a range with no entries is empty.

### TC-125 · Req 125 – Search history
Search `64-20024`, then a staff name (`Dina Samir`), then a staff email. **Expected:** matching rows only.

### TC-126 · Req 126 – Export history
Apply a filter → **Export**. **Expected:** downloaded file contains exactly the **displayed** rows and columns.

---

## Quick coverage index

| Section | Requirements |
|---|---|
| Course offerings | 24 |
| Swaps | 35-39 |
| Slot-change requests | 40-48 |
| Advising details, bachelor, draft start, mandatory | 59, 60, 62, 63 |
| Removal requests | 64-69 |
| Draft building / processing | 70-82 |
| Extra hours + finance | 83-88, 90-102, 127 |
| Graduation plans, exit exams | 103-115 |
| Calendar, notifications, probation, reminders | 116-121 |
| Dashboard, history | 122-126 |

*Note:* Req numbers 89 (and others missing from Sprint 2 in the sheet) are not Sprint 2 in the workbook's Sprint column and are therefore not listed.
