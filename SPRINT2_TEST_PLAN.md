# Sprint 2 test plan, for `scheduleDB_courses`

Everything below comes from reading the database itself (read-only). Nothing relies on a seed script.

## 0. Before you start
1. **Back the database up** (an Atlas snapshot or export). Tests change data: processing a schedule, completing a swap and paying a request cannot be repeated on the same student.
2. **Check the data** with `npm run check:data` in `backend` (read-only, needs only `MONGO_URI`). On 2026-11-19 it reported 25 of 26 requirements ready (see section 4 for the one gap).
3. **Deadlines.** Winter 2026/2027: advising closes **2026-12-20**, swaps close **2026-12-01**. After a deadline those flows say "closed". The administrator can move a date in Academic Terms (that is also test #17).
4. **Never run any seed script on this database.**
5. **Passwords:** the one your team set for this database. Staff emails below; students are `firstname.lastname@student.guc.edu.eg`.

## 1. Who is who
| Role | Login | Their students |
|---|---|---|
| Coordinator | coordinator@guc.edu.eg | all |
| Administrator | admin@guc.edu.eg | all |
| Advisor | sara.ahmed@guc.edu.eg | 11 |
| Advisor | mohamed.hassan@guc.edu.eg | 10 |
| Advisor | karim.adel@guc.edu.eg | 9 |
| Advisor | nadia.ali@guc.edu.eg | 9 |
| Advisor | dina.samir@guc.edu.eg | 8 |
| Advisor | rana.ezzat@guc.edu.eg | none |

Advising students with no advisor: Reem Anwar (64-20019), Adam Hany (64-12353).

Winter 2026/2027 advising schedules:

| Status | Students (advisor) |
|---|---|
| Draft | Salma Adel 64-12350, Judy Kamal 64-20025, Ahmed Nabil 64-20001 (all Sara); Ibrahim Nasser 64-20026 (Mohamed); Habiba Salah 64-20023 (Karim); Bassem Raafat 64-20022 (Nadia); Adam Hany 64-12353 (none) |
| Ready for Student Review | Nada Hatem 64-20029 (Dina), Hazem Selim 64-20020 (Sara) |
| Processed | Youssef Samir 64-12349, Marwan Zaki 64-20024 (Dina); Tamer Ashraf 64-20014 (Karim); Yara Samy 64-20021 (Mohamed); Malak Sobhy 64-20027 (Nadia) |
| Reopened | Fady Remon 64-20030 (Sara) |
| Change Request Pending | Hana Osama 64-20011 (Sara), Mariam Fouad 64-20002 (Mohamed) |
| Awaiting Payment Choice | Ziad Maher 64-20012 (Mohamed), Youssef Hamdy 64-20005 (Dina) |
| Deferred to Next Installment | Jana Magdy 64-20015 (Dina) |

Spring 2026/2027 schedules: Ready: Lina Waleed, Kareem Essam, Hamza Adly, Mostafa Ehab. Draft: Seif Tarek, Aya Mahran. Processed: Salma Reda, Karim Sayed, Dalia Hossam. Pending Approval: Farah Wael.

Every course in Winter and Spring offers several groups (up to 9), so choosing and changing a group works for any drafted student.

## 2. Test cases

### Administrator
| # | Do | Expect |
|---|---|---|
| 24.1 | Offerings, Copy from term. Source Winter 2026/2027, target an empty term (Summer 2026/2027, or Winter 2029/2030 if it is selectable). Preview, then copy | The preview lists what is copied and skipped, and the clashes it would cause. Copies arrive unpublished with empty seats |
| 24.2 | Run the same copy again | Nothing is copied; everything is "already exists" |
| 24.3 | Target Winter 2026/2027 (already started) | Refused with a message |
| 24.4 | Tick and untick "Skip courses that would clash" | Ticked: clashing courses are skipped with a reason. Unticked: copied, clashes listed |
| 16/17 | Academic Terms: create a term, then edit a deadline | Saved; date rules enforced (swap before teaching, advising inside the term) |
| 98.1 | Financial records list | 6 records: paid (Habiba Salah wallet, Aya Mahran gateway), failed (Youssef Hamdy), deferred (Jana Magdy), cancelled (Omar Gamal), refunded (Ahmed Nabil) |
| 99-101 | Search by student ID or reference; filter by date, option, status; open one | Each narrows or opens correctly |
| 127 | Export | The CSV matches the filtered list |
| 102 | Open Omar Gamal's cancelled deferred charge | An unpaid deferred charge is removed; a paid charge is refunded to the wallet once, never twice |
| 123-126 | History Schedules | 11 entries by 6 staff. Filter by action, search `64-20024` (three entries), export |

### Coordinator
| # | Do | Expect |
|---|---|---|
| 122.1 | Pending work | All 94 students with workflow status, blocking step and open requests, grouped by student type and request type; status can't be edited by hand |
| 43.1 | Slot-change requests | 5 requests: Pending (Mariam Fouad, Hana Osama), Rejected (Hana Osama), Approved (Kareem Essam), Withdrawn (Mostafa Ehab) |
| 44-45 | Search by student ID, name, course (CSEN 501); filter by status, advisor, course, date | Each works and filters combine |
| 46-47 | Open Mariam Fouad's request | Current slot, alternatives with remaining seats, clashes shown |
| 48.1 | Approve with a free, clash-free replacement | Student's schedule and both seat counts update; response note saved |
| 48.2 | Reject Hana Osama's pending lecture request | Rejected; her schedule unchanged |
| 65-68 | Removal requests: 6 (Jana Magdy and Hamza Adly pending). Search, filter, open | Each works |
| 69 | Approve Jana Magdy's; reject Hamza Adly's | Approval removes the course from the mandatory list and the draft; rejection leaves it |
| 84-86 | Extra-hours requests: 10. Search by student ID; filter by advisor, decision, settlement | Each works |
| 87 | Approve Farah Wael's pending request with a note | Approved; hours stay inactive until payment |
| 109 | Exit exams: decide Lina Waleed's pending request (CSEN 901) | Approved or rejected with a note |
| 110-113 | Graduation plans: Karim Sayed and Tamer Okasha submitted, Aya Mahran accepted; drafts hidden. Reject Karim's with a note | Rejection returns it to Dina as a draft |
| 59 | Student directory, Tamer Ashraf, Advising Summary dropdown | Reason, allowance, status, project eligibility |

### Advisors (log in as the student's advisor)
| # | Do | Expect |
|---|---|---|
| 61 | Sara, Ahmed Nabil: mandatory candidates | Failed and unattended courses listed as mandatory |
| 62-63 | Create a draft for a student with no Winter schedule, e.g. Rawan Yasser. Choose mandatory courses first | Open draft; mandatory courses use the hours; preferences shown if any |
| 70-74 | Add and remove eligible courses; watch selected, allowed, extra and remaining hours; save and reopen | Hours add up; mandatory courses can't be removed as normal ones; draft kept |
| 64 | Request removal of a mandatory course with a reason | Pending |
| 75-76 | Sara, Salma Adel: Build schedule, choose a course | Groups with remaining seats; assign one: seats drop by one; a clashing or full group is blocked with the reason |
| 77-78 | Change one group; remove one | Seat returns; seat taken; schedule shows "not set" |
| 79-80 | Sara, Judy Kamal (6 of 9 groups): try Mark ready, then assign the 3 missing groups and try again | The first is refused and lists the 3 issues (the first is "CSEN 901 still needs a lecture group"); the second works. Spare students that are already complete: Ahmed Nabil, Salma Adel (Sara), Habiba Salah (Karim), Bassem Raafat (Nadia), Ibrahim Nasser (Mohamed) |
| 81 | Dina, Nada Hatem (or Sara, Hazem Selim): process | Processed; history entry |
| 81.2 | Sara, Hana Osama (Change Request Pending): look at Process | Disabled, because a slot-change request is still pending |
| 82 | Dina, Marwan Zaki: reopen with a reason; also try with none | Draft, version up, entry in history; no reason refused |
| 83 | Mohamed or Dina: extra hours for a non-probation student | Request Pending; cost EGP 800 per new hour, 1,000 per repeated hour |
| 83.2 | Sara, Hana Osama (probation) | Refused: probation students cannot receive extra hours |
| 96 | Withdraw a pending request (Nadia, Farah Wael's) | Withdrawn; an approved one can't be |
| 60 | A semester 9 or 10 CS student: add the bachelor project | Allowed up to two core and two humanities with it |
| 103-107 | Dina, Karim Sayed: edit his submitted plan | Refused: submitted plans can't be edited. Draft plans (Sara, Hamza Adly) can be edited and deleted by their advisor only |
| 108 | Mohamed, Lina Waleed's exit exam | Pending; a student with more than one failed course is refused |

### Students
| # | Do | Expect |
|---|---|---|
| 35-36 | Hana Khaled (g1.1): Eligible groups, then submit a swap to group 1.2 | Current group filled in and not editable; request Open |
| 37 | Laila Hassan (g1.2): Requests, complete Kareem Zaki's open request | Both groups and slots swap, seat counts unchanged; Kareem's becomes Completed; Laila's other open requests withdrawn |
| 38-39 | Kareem Zaki: his requests; withdraw an Open one | Open and Withdrawn listed with groups; completed and withdrawn can't be withdrawn |
| 40 | Nada Hatem or Hazem Selim: ask for a slot change with a note | Pending; schedule becomes Change Request Pending |
| 40.2 | Ibrahim Nasser (Draft) | Refused: only while Ready for Student Review |
| 41-42 | Hana Osama: her requests; withdraw the pending one | Statuses and the advisor's response; withdraw only while Pending |
| 88 | Ziad Maher: the approved request | Courses, hours, price per hour, subtotals, total (2,400 EGP) |
| 90-91 | Ziad: pay now with the wallet (10,000 EGP) | Paid; receipt with method and transaction reference |
| 92 | Farah Wael, after the coordinator approves her pending request (#87): choose the next installment. Her wallet (500 EGP) can't cover 2,400, so pay-now would need the gateway | Deferred charge; hours activate at once. If the page refuses to link her schedule, note it as a finding |
| 93 | Youssef Hamdy: retry the failed gateway payment (wallet 800 EGP is too little to pay with it) | Retry offered; wallet refused for insufficient balance |
| 94-95, 97 | Habiba Salah or Jana Magdy: receipt, status history, payment history | Paid receipt or deferred confirmation; decisions listed |
| 89 | Nada Hatem: wallet | Balance 20,000 EGP and history |
| 57 | Mostafa Ehab: edit his preferences | Saved before the deadline; advisor sees them while building the draft |
| 114 | Aya Mahran: my graduation plan | Visible; others' drafts and submitted plans are not |
| 115 | Tamer Okasha: exit exam | Approved with the response |
| 117 | Any student: notifications | Only their own events |

### Cross-cutting
| # | Do | Expect |
|---|---|---|
| 118 | Tamer Ashraf (3 probation semesters), Ibrahim Nasser (2), Hana Osama (2) | Warning email to the GUC address, if mail is configured |
| 119-120 | Advisor and coordinator notifications | Sara has 19 (7 unread), the coordinator 9 (8 unread) |
| 121 | Reminders before the advising deadline | Sent for open schedules once a deadline is near enough |

## 3. Order that avoids using things up
1. Read-only first: summaries, lists, filters, searches (#59, #122, #43-45, #84-86, #98-101).
2. Drafts and hours: #61-80 on the Draft students.
3. Slot changes: ask (Nada Hatem), answer (the coordinator) **before** processing her.
4. Process Nada Hatem, then reopen Marwan Zaki: that adds the history entries.
5. Extra hours and payments: Ziad Maher, Youssef Hamdy.
6. Swaps: Laila Hassan completes Kareem Zaki's request.
7. Copy offerings last, because it adds offerings.

## 4. Gaps and what cannot be tested here
- **#124, #126 date filter:** all 11 history entries are from 2026-11-17, so a date range can't separate them. Process or reopen a schedule on another day, and the filter will have two dates to work with.
- **No Completed swap, no Rejected plan:** create them live (steps above).
- **#102:** a paid charge on a cancelled request is not present, so only the unpaid-deferred and already-refunded cases can be checked.
- **#91 gateway, #116 calendar, #118 email, #121 reminders:** they need external keys, credentials, mail settings or time to pass.
- **Swap deadline 2026-12-01:** plan the swap tests before it, or have the administrator extend it.
